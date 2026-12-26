//! Split of legacy per-account `SQLite` databases into one database per system.

use std::{
    error::Error,
    path::{Path, PathBuf},
    str::FromStr as _,
};

use pvlog_domain::{AccountId, SystemId};
use pvlog_storage::{
    DatabaseTarget, SqliteSystemPoolConfig, SqliteSystemPoolRouter, apply_migrations,
    ensure_schema_compatible, split_legacy_databases, split_legacy_databases_assuming_free_space,
};
use sqlx::{
    Connection as _, Row as _, SqliteConnection, migrate::Migrator, sqlite::SqliteConnectOptions,
};
use tempfile::TempDir;

/// Readings stored for each legacy system.
const READINGS: i64 = 5;

#[tokio::test]
async fn account_with_two_systems_is_split_into_two_verified_databases()
-> Result<(), Box<dyn Error>> {
    let legacy = LegacyInstallation::new().await?;
    assert!(ensure_schema_compatible(&legacy.target).await.is_err());
    // Earlier releases built account files here; an empty one is removed.
    let provisioning = legacy.legacy_dir.join(".provisioning");
    std::fs::create_dir_all(&provisioning)?;

    let report = split_legacy_databases(&legacy.target, &legacy.legacy_dir).await?;
    assert_eq!(report.accounts_split, vec![legacy.account_id.to_string()]);
    assert_eq!(
        report.systems_split,
        vec![legacy.systems[0].to_string(), legacy.systems[1].to_string()]
    );
    assert_eq!(report.failures, Vec::<String>::new());

    legacy.assert_split().await?;
    ensure_schema_compatible(&legacy.target).await?;
    assert!(!provisioning.exists());

    // A second run finds nothing left to split.
    let again = split_legacy_databases(&legacy.target, &legacy.legacy_dir).await?;
    assert!(again.accounts_split.is_empty() && again.failures.is_empty());
    legacy.assert_account_rows_copied_once().await?;
    Ok(())
}

#[tokio::test]
async fn interrupted_split_keeps_the_legacy_database_and_completes_on_the_next_run()
-> Result<(), Box<dyn Error>> {
    let legacy = LegacyInstallation::new().await?;
    // A directory where the second system's copy goes makes its split fail
    // after the first system is already active.
    let blocker = legacy
        .systems_dir
        .join(".provisioning")
        .join(format!("{}.split", legacy.systems[1]));
    std::fs::create_dir_all(&blocker)?;

    let interrupted = split_legacy_databases(&legacy.target, &legacy.legacy_dir).await?;
    assert_eq!(interrupted.accounts_split, Vec::<String>::new());
    assert_eq!(interrupted.failures.len(), 1);
    assert!(legacy.legacy_path().is_file());
    assert_eq!(legacy.legacy_lifecycle().await?, "active");
    assert!(ensure_schema_compatible(&legacy.target).await.is_err());
    let router = legacy.router()?;
    assert!(router.route(legacy.systems[0]).await.is_ok());
    assert!(router.route(legacy.systems[1]).await.is_err());

    std::fs::remove_dir(&blocker)?;
    let completed = split_legacy_databases(&legacy.target, &legacy.legacy_dir).await?;
    assert_eq!(
        completed.accounts_split,
        vec![legacy.account_id.to_string()]
    );
    assert_eq!(completed.systems_split, vec![legacy.systems[1].to_string()]);
    legacy.assert_split().await?;
    legacy.assert_account_rows_copied_once().await?;
    Ok(())
}

#[tokio::test]
async fn split_is_refused_without_enough_free_space() -> Result<(), Box<dyn Error>> {
    let legacy = LegacyInstallation::new().await?;
    let report =
        split_legacy_databases_assuming_free_space(&legacy.target, &legacy.legacy_dir, Some(1))
            .await?;
    assert_eq!(report.accounts_split, Vec::<String>::new());
    assert_eq!(report.failures.len(), 1);
    assert!(report.failures[0].contains("bytes free"), "{report:?}");

    // Nothing was written: no system file, no copied rows, legacy route kept.
    assert!(legacy.legacy_path().is_file());
    assert_eq!(legacy.legacy_lifecycle().await?, "active");
    let mut management = connect(&legacy.management_path()).await?;
    let copied: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM account_jobs")
        .fetch_one(&mut management)
        .await?;
    let registered: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM system_database_registry")
        .fetch_one(&mut management)
        .await?;
    management.close().await?;
    assert_eq!((copied, registered), (0, 0));
    let files = std::fs::read_dir(&legacy.systems_dir)?
        .filter_map(Result::ok)
        .filter(|entry| entry.path().is_file())
        .count();
    assert_eq!(files, 0);
    Ok(())
}

/// A management database routing one account to a legacy database that holds
/// two systems, readings, account-wide rows and projection events.
struct LegacyInstallation {
    _directory: TempDir,
    root: PathBuf,
    target: DatabaseTarget,
    systems_dir: PathBuf,
    legacy_dir: PathBuf,
    account_id: AccountId,
    systems: [SystemId; 2],
}

impl LegacyInstallation {
    async fn new() -> Result<Self, Box<dyn Error>> {
        let directory = TempDir::new()?;
        let root = directory.path().to_path_buf();
        let systems_dir = root.join("systems");
        let legacy_dir = root.join("accounts");
        std::fs::create_dir_all(&legacy_dir)?;
        let target = DatabaseTarget::Sqlite {
            management_path: root.join("management.sqlite3"),
            systems_dir: systems_dir.clone(),
        };
        apply_migrations(&target).await?;
        let account_id = AccountId::new();
        let systems = [SystemId::new(), SystemId::new()];
        let legacy = Self {
            _directory: directory,
            root,
            target,
            systems_dir,
            legacy_dir,
            account_id,
            systems,
        };
        legacy.register_account().await?;
        legacy.create_legacy_file().await?;
        Ok(legacy)
    }

    fn management_path(&self) -> PathBuf {
        self.root.join("management.sqlite3")
    }

    fn legacy_path(&self) -> PathBuf {
        self.legacy_dir.join("legacy-account.sqlite3")
    }

    fn router(&self) -> Result<SqliteSystemPoolRouter, Box<dyn Error>> {
        Ok(SqliteSystemPoolRouter::new(
            self.management_path(),
            self.systems_dir.clone(),
            SqliteSystemPoolConfig::default(),
        )?)
    }

    async fn register_account(&self) -> Result<(), Box<dyn Error>> {
        let mut management = connect(&self.management_path()).await?;
        sqlx::query(
            "INSERT INTO accounts (id, slug, display_name, status, created_at, updated_at) \
             VALUES (?, 'legacy', 'Legacy', 'active', 1, 1)",
        )
        .bind(self.account())
        .execute(&mut management)
        .await?;
        sqlx::query(
            "INSERT INTO account_database_registry \
             (account_id, opaque_locator, lifecycle_state, schema_version, migration_state, \
              created_at, updated_at) \
             VALUES (?, 'legacy-account.sqlite3', 'active', 28, 'ready', 1, 1)",
        )
        .bind(self.account())
        .execute(&mut management)
        .await?;
        management.close().await?;
        Ok(())
    }

    /// Builds the legacy file at the last version of the per-account layout.
    async fn create_legacy_file(&self) -> Result<(), Box<dyn Error>> {
        let migrations = Path::new(env!("CARGO_MANIFEST_DIR")).join("migrations/sqlite-system");
        let migrator = Migrator::new(migrations.as_path()).await?;
        let mut legacy = connect(&self.legacy_path()).await?;
        migrator.run_to(27, &mut legacy).await?;
        sqlx::query(
            "INSERT INTO pvlog_account_identity (singleton, account_id, bound_at) VALUES (1, ?, 1)",
        )
        .bind(self.account())
        .execute(&mut legacy)
        .await?;
        let mut sequence = 0;
        for (index, system) in self.systems.iter().enumerate() {
            let system = system.as_uuid().as_bytes().to_vec();
            sqlx::query(
                "INSERT INTO systems \
                 (id, name, timezone, visibility, status_interval_seconds, \
                  power_calculation_mode, net_calculation_mode, created_at, updated_at) \
                 VALUES (?, ?, 'Europe/Berlin', 'public', 300, 'reported', 'separate_flows', 1, 1)",
            )
            .bind(&system)
            .bind(format!("PV {index}"))
            .execute(&mut legacy)
            .await?;
            for reading in 0..READINGS {
                let measured_at = 1_000_000 + reading * 300_000;
                sqlx::query(
                    "INSERT INTO telemetry_hot \
                     (observation_id, system_id, measured_at, received_at, source_kind, \
                      source_identity, generation_power_watts, canonical_hash) \
                     VALUES (?, ?, ?, ?, 'modern_api', 'logger', ?, ?)",
                )
                .bind(uuid::Uuid::now_v7().as_bytes().to_vec())
                .bind(&system)
                .bind(measured_at)
                .bind(measured_at + 1)
                .bind(i64::try_from(index)? * 1_000 + reading)
                .bind(
                    blake3::hash(format!("{index}-{reading}").as_bytes())
                        .as_bytes()
                        .to_vec(),
                )
                .execute(&mut legacy)
                .await?;
            }
        }
        // Projection events of both systems interleave in the account file.
        for _ in 0..2 {
            for system in &self.systems {
                sequence += 1;
                sqlx::query(
                    "INSERT INTO projection_outbox_events \
                     (source_sequence, event_id, event_kind, system_id, payload_json, \
                      privacy_reducing, created_at) VALUES (?, ?, 'invalidate', ?, '{}', 0, 1)",
                )
                .bind(sequence)
                .bind(uuid::Uuid::now_v7().as_bytes().to_vec())
                .bind(system.as_uuid().as_bytes().to_vec())
                .execute(&mut legacy)
                .await?;
                sqlx::query(
                    "INSERT INTO projection_outbox_deliveries (source_sequence, last_attempt_at) \
                     VALUES (?, 1)",
                )
                .bind(sequence)
                .execute(&mut legacy)
                .await?;
            }
        }
        sqlx::query("UPDATE projection_outbox_state SET current_sequence = ?")
            .bind(sequence)
            .execute(&mut legacy)
            .await?;
        insert_account_rows(&mut legacy).await?;
        legacy.close().await?;
        Ok(())
    }

    /// Checks the result of a completed split.
    async fn assert_split(&self) -> Result<(), Box<dyn Error>> {
        let router = self.router()?;
        for (index, system) in self.systems.iter().enumerate() {
            let database = router.route(*system).await?;
            assert_eq!(database.account_id(), self.account_id);
            let mut connection = database.acquire().await?;
            let systems: Vec<Vec<u8>> = sqlx::query_scalar("SELECT id FROM systems")
                .fetch_all(&mut *connection)
                .await?;
            assert_eq!(systems, vec![system.as_uuid().as_bytes().to_vec()]);
            let readings = sqlx::query(
                "SELECT COUNT(*) AS count, MIN(generation_power_watts) AS first \
                 FROM telemetry_hot WHERE system_id = ?",
            )
            .bind(system.as_uuid().as_bytes().as_slice())
            .fetch_one(&mut *connection)
            .await?;
            assert_eq!(readings.get::<i64, _>("count"), READINGS);
            assert_eq!(
                readings.get::<i64, _>("first"),
                i64::try_from(index)? * 1_000
            );
            let all: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM telemetry_hot")
                .fetch_one(&mut *connection)
                .await?;
            assert_eq!(all, READINGS);
            // The system's two events are numbered without the other's.
            let sequences: Vec<i64> = sqlx::query_scalar(
                "SELECT source_sequence FROM projection_outbox_events ORDER BY source_sequence",
            )
            .fetch_all(&mut *connection)
            .await?;
            assert_eq!(sequences, vec![1, 2]);
            let current: i64 =
                sqlx::query_scalar("SELECT current_sequence FROM projection_outbox_state")
                    .fetch_one(&mut *connection)
                    .await?;
            assert_eq!(current, 2);
            let account_tables: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM sqlite_master WHERE name IN \
                 ('webhook_subscriptions', 'account_jobs', 'pvlog_account_identity')",
            )
            .fetch_one(&mut *connection)
            .await?;
            assert_eq!(account_tables, 0);
        }

        assert!(!self.legacy_path().exists());
        let quarantined = self
            .legacy_dir
            .join(".quarantine")
            .join(format!("legacy-{}.sqlite3", self.account_id));
        let mut legacy = connect(&quarantined).await?;
        // The legacy file stopped at the last per-account version.
        let version: i64 = sqlx::query_scalar("SELECT MAX(version) FROM _sqlx_migrations")
            .fetch_one(&mut legacy)
            .await?;
        assert_eq!(version, 28);
        legacy.close().await?;
        assert_eq!(self.legacy_lifecycle().await?, "quarantined");
        Ok(())
    }

    async fn assert_account_rows_copied_once(&self) -> Result<(), Box<dyn Error>> {
        let mut management = connect(&self.management_path()).await?;
        for table in [
            "account_webhook_subscriptions",
            "account_jobs",
            "account_audit_events",
        ] {
            let count: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT COUNT(*) FROM {table} WHERE account_id = ?"
            )))
            .bind(self.account())
            .fetch_one(&mut management)
            .await?;
            assert_eq!(count, 1, "{table}");
        }
        management.close().await?;
        Ok(())
    }

    async fn legacy_lifecycle(&self) -> Result<String, Box<dyn Error>> {
        let mut management = connect(&self.management_path()).await?;
        let lifecycle = sqlx::query_scalar(
            "SELECT lifecycle_state FROM account_database_registry WHERE account_id = ?",
        )
        .bind(self.account())
        .fetch_one(&mut management)
        .await?;
        management.close().await?;
        Ok(lifecycle)
    }

    fn account(&self) -> Vec<u8> {
        self.account_id.as_uuid().as_bytes().to_vec()
    }
}

/// Adds a webhook, a job and an audit event, the account-wide rows of the
/// per-account layout.
async fn insert_account_rows(legacy: &mut SqliteConnection) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO webhook_subscriptions \
         (id, name, endpoint_url, state, event_types_json, encryption_key_id, \
          encrypted_signing_secret, created_at, updated_at) \
         VALUES (?, 'operations', 'https://hooks.example.test/pv', 'active', \
                 '[\"alert.triggered\"]', 'key-1', ?, 1, 1)",
    )
    .bind(uuid::Uuid::now_v7().as_bytes().to_vec())
    .bind(vec![4_u8; 48])
    .execute(&mut *legacy)
    .await?;
    sqlx::query(
        "INSERT INTO account_jobs \
         (id, job_kind, state, payload_json, max_attempts, available_at, created_at, \
          updated_at) VALUES (?, 'yield.rebuild', 'pending', '{}', 3, 1, 1, 1)",
    )
    .bind(uuid::Uuid::now_v7().as_bytes().to_vec())
    .execute(&mut *legacy)
    .await?;
    sqlx::query(
        "INSERT INTO account_audit_events \
         (id, occurred_at, actor_type, action, target_type, outcome, event_hash) \
         VALUES (?, 1, 'worker', 'system.created', 'system', 'succeeded', ?)",
    )
    .bind(uuid::Uuid::now_v7().as_bytes().to_vec())
    .bind(vec![9_u8; 32])
    .execute(&mut *legacy)
    .await?;
    Ok(())
}

async fn connect(path: &Path) -> Result<SqliteConnection, sqlx::Error> {
    let options = SqliteConnectOptions::from_str(path.to_string_lossy().as_ref())?
        .create_if_missing(true)
        .foreign_keys(true);
    SqliteConnection::connect_with(&options).await
}
