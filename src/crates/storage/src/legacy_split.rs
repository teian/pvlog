//! Split of the legacy `SQLite` layout, one database per account, into one
//! database per system.
//!
//! Each legacy account file is migrated up to the last version that still
//! holds the account-wide tables. Their rows are copied into management, and
//! every system gets a copy of the file that keeps only its own data. A copy
//! is verified against the legacy file before it is activated. The legacy
//! file moves to quarantine once all of its systems are active.
//!
//! Every step can be repeated: copied rows are ignored the second time,
//! active systems are skipped, and a copy that was not finished is redone.

use std::path::{Path, PathBuf};

use pvlog_domain::{AccountId, SystemId};
use serde::Serialize;
use sqlx::{
    AssertSqlSafe, Connection as _, Row as _, SqliteConnection,
    sqlite::{SqliteConnectOptions, SqliteJournalMode},
};
use uuid::Uuid;

use crate::{
    SqliteSystemProvisioner,
    migrations::{MigrationError, SQLITE_SYSTEM_MIGRATOR, apply_sqlite_database_to, open_sqlite},
};

/// Last system schema version that still holds the account-wide tables.
pub(crate) const LEGACY_ACCOUNT_SCHEMA_VERSION: i64 = 28;

/// Rows read per page while the readings of a system are hashed.
const HASH_PAGE: i64 = 50_000;

/// Account-wide legacy tables and the management tables that take their rows,
/// parents before children.
const ACCOUNT_TABLES: [(&str, &str); 8] = [
    ("account_audit_events", "account_audit_events"),
    ("account_jobs", "account_jobs"),
    ("import_jobs", "account_import_jobs"),
    ("idempotency_records", "account_idempotency_records"),
    ("provider_configurations", "account_provider_configurations"),
    ("webhook_subscriptions", "account_webhook_subscriptions"),
    ("webhook_deliveries", "account_webhook_deliveries"),
    (
        "webhook_delivery_attempts",
        "account_webhook_delivery_attempts",
    ),
];

/// Tables without a `system_id` of their own, counted through their parent:
/// table, its key to the parent, the parent and the parent's key.
const CHILD_TABLES: [(&str, &str, &str, &str); 3] = [
    ("pv_strings", "inverter_id", "inverters", "id"),
    (
        "telemetry_hot_extended_values",
        "observation_id",
        "telemetry_hot",
        "observation_id",
    ),
    ("weather_data_points", "run_id", "weather_data_runs", "id"),
];

/// Outcome of splitting the legacy account databases.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacySplitReport {
    /// Legacy account databases split and moved to quarantine.
    pub accounts_split: Vec<String>,
    /// Systems that received their own database in this run.
    pub systems_split: Vec<String>,
    /// Accounts that kept their legacy database, with the reason.
    pub failures: Vec<String>,
}

/// Splits every registered legacy account database below `legacy_dir`.
///
/// An account whose split fails keeps its legacy database and route; the
/// others continue.
///
/// # Errors
///
/// Returns an error when management cannot be read. Failures of single
/// accounts are listed in the report instead.
pub async fn split_legacy_accounts(
    management_path: &Path,
    systems_dir: &Path,
    legacy_dir: &Path,
    free_space: Option<u64>,
) -> Result<LegacySplitReport, MigrationError> {
    let mut report = LegacySplitReport::default();
    let accounts = {
        let mut management = open_sqlite(management_path, false).await?;
        let rows = sqlx::query(
            "SELECT account_id, opaque_locator FROM account_database_registry \
             WHERE lifecycle_state = 'active' ORDER BY account_id",
        )
        .fetch_all(&mut management)
        .await?;
        management.close().await?;
        rows.iter()
            .map(|row| {
                let account = uuid(&row.get::<Vec<u8>, _>("account_id"))
                    .and_then(|id| AccountId::from_uuid(id).ok());
                (account, row.get::<String, _>("opaque_locator"))
            })
            .collect::<Vec<_>>()
    };
    if accounts.is_empty() {
        remove_empty_provisioning_dir(legacy_dir).await;
        return Ok(report);
    }
    let provisioner =
        SqliteSystemProvisioner::new(management_path.to_path_buf(), systems_dir.to_path_buf());
    for (account_id, locator) in accounts {
        let Some(account_id) = account_id else {
            report
                .failures
                .push(format!("{locator}: invalid account identifier"));
            continue;
        };
        let split = LegacyAccount {
            management_path,
            systems_dir,
            legacy_dir,
            provisioner: &provisioner,
            account_id,
            locator: &locator,
            free_space,
        };
        match split.split().await {
            Ok(systems) => {
                report.accounts_split.push(account_id.to_string());
                report.systems_split.extend(systems);
            }
            Err(error) => report.failures.push(format!("{account_id}: {error}")),
        }
    }
    if report.failures.is_empty() {
        remove_empty_provisioning_dir(legacy_dir).await;
    }
    Ok(report)
}

/// Removes the build directory earlier releases kept beside the account files
/// once nothing is left to split. A directory that still holds a file stays.
async fn remove_empty_provisioning_dir(legacy_dir: &Path) {
    let _kept_when_not_empty = tokio::fs::remove_dir(legacy_dir.join(".provisioning")).await;
}

/// Tells whether management still routes an account to a legacy database.
///
/// # Errors
///
/// Returns an error when management cannot be read.
pub(crate) async fn legacy_accounts_pending(
    management_path: &Path,
) -> Result<bool, MigrationError> {
    if !management_path.is_file() {
        return Ok(false);
    }
    let mut management = open_sqlite(management_path, false).await?;
    let table: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'account_database_registry'",
    )
    .fetch_optional(&mut management)
    .await?;
    let pending = if table.is_some() {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM account_database_registry WHERE lifecycle_state = 'active'",
        )
        .fetch_one(&mut management)
        .await?
            > 0
    } else {
        false
    };
    management.close().await?;
    Ok(pending)
}

/// One legacy account database being split.
struct LegacyAccount<'a> {
    management_path: &'a Path,
    systems_dir: &'a Path,
    legacy_dir: &'a Path,
    provisioner: &'a SqliteSystemProvisioner,
    account_id: AccountId,
    locator: &'a str,
    /// Free space to assume instead of asking the file system.
    free_space: Option<u64>,
}

impl LegacyAccount<'_> {
    async fn split(&self) -> Result<Vec<String>, MigrationError> {
        if self.locator.contains(['/', '\\']) || matches!(self.locator, "" | "." | "..") {
            return Err(split_error("unsafe legacy locator"));
        }
        let path = self.legacy_dir.join(self.locator);
        let quarantine = self.quarantine_path();
        if !path.is_file() {
            // Moved to quarantine by an earlier run that stopped before
            // management recorded it.
            if quarantine.is_file() {
                self.finish().await?;
                return Ok(Vec::new());
            }
            return Err(split_error("legacy database file is missing"));
        }

        apply_sqlite_database_to(
            &path,
            &format!("sqlite-legacy:{}", self.locator),
            &SQLITE_SYSTEM_MIGRATOR,
            Some(LEGACY_ACCOUNT_SCHEMA_VERSION),
        )
        .await?;
        let systems = self.legacy_systems(&path).await?;
        let mut pending = Vec::new();
        for system_id in systems {
            if !self.is_active(system_id).await? {
                pending.push(system_id);
            }
        }
        if !pending.is_empty() {
            ensure_free_space(&path, self.systems_dir, self.free_space).await?;
        }
        self.copy_account_rows(&path).await?;

        let mut split = Vec::new();
        for system_id in pending {
            self.split_system(&path, system_id).await?;
            split.push(system_id.to_string());
        }

        checkpoint(&path).await?;
        if let Some(parent) = quarantine.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        if quarantine.exists() {
            return Err(split_error("quarantine path already exists"));
        }
        for suffix in ["-wal", "-shm"] {
            let side = sidecar(&path, suffix);
            if side.exists() {
                tokio::fs::rename(&side, sidecar(&quarantine, suffix)).await?;
            }
        }
        tokio::fs::rename(&path, &quarantine).await?;
        self.finish().await?;
        Ok(split)
    }

    fn quarantine_path(&self) -> PathBuf {
        self.legacy_dir
            .join(".quarantine")
            .join(format!("legacy-{}.sqlite3", self.account_id))
    }

    /// Reads the systems of the legacy file after checking whose file it is.
    async fn legacy_systems(&self, path: &Path) -> Result<Vec<SystemId>, MigrationError> {
        let mut legacy = open_sqlite(path, false).await?;
        let bound: Option<Vec<u8>> =
            sqlx::query_scalar("SELECT account_id FROM pvlog_account_identity WHERE singleton = 1")
                .fetch_optional(&mut legacy)
                .await?;
        if bound.as_deref() != Some(self.account_id.as_uuid().as_bytes().as_slice()) {
            return Err(split_error("legacy database is bound to another account"));
        }
        let ids: Vec<Vec<u8>> = sqlx::query_scalar("SELECT id FROM systems ORDER BY id")
            .fetch_all(&mut legacy)
            .await?;
        legacy.close().await?;
        ids.iter()
            .map(|id| {
                uuid(id)
                    .and_then(|id| SystemId::from_uuid(id).ok())
                    .ok_or_else(|| split_error("legacy system identifier is invalid"))
            })
            .collect()
    }

    async fn is_active(&self, system_id: SystemId) -> Result<bool, MigrationError> {
        let mut management = open_sqlite(self.management_path, false).await?;
        let lifecycle: Option<String> = sqlx::query_scalar(
            "SELECT lifecycle_state FROM system_database_registry WHERE system_id = ?",
        )
        .bind(system_id.as_uuid().as_bytes().as_slice())
        .fetch_optional(&mut management)
        .await?;
        management.close().await?;
        Ok(lifecycle.as_deref() == Some("active"))
    }

    /// Copies the account-wide rows into management in one transaction. Rows
    /// already copied are kept as they are.
    async fn copy_account_rows(&self, path: &Path) -> Result<(), MigrationError> {
        let mut management = open_sqlite(self.management_path, false).await?;
        sqlx::query("ATTACH DATABASE ? AS legacy")
            .bind(path.to_string_lossy().into_owned())
            .execute(&mut management)
            .await?;
        let copied = async {
            let mut transaction = management.begin().await?;
            for (source, target) in ACCOUNT_TABLES {
                let source_columns = columns(&mut transaction, "legacy", source).await?;
                let target_columns = columns(&mut transaction, "main", target).await?;
                let shared = source_columns
                    .into_iter()
                    .filter(|column| column != "account_id" && target_columns.contains(column))
                    .collect::<Vec<_>>();
                if shared.is_empty() {
                    continue;
                }
                let list = shared
                    .iter()
                    .map(|c| quote(c))
                    .collect::<Vec<_>>()
                    .join(", ");
                let account_column = if target_columns.iter().any(|c| c == "account_id") {
                    "account_id, "
                } else {
                    ""
                };
                let account_value = if account_column.is_empty() { "" } else { "?, " };
                let statement = format!(
                    "INSERT OR IGNORE INTO main.{} ({account_column}{list}) \
                     SELECT {account_value}{list} FROM legacy.{}",
                    quote(target),
                    quote(source),
                );
                let mut query = sqlx::query(AssertSqlSafe(statement));
                if !account_column.is_empty() {
                    query = query.bind(self.account_id.as_uuid().as_bytes().to_vec());
                }
                query.execute(&mut *transaction).await?;
            }
            transaction.commit().await?;
            Ok::<_, MigrationError>(())
        }
        .await;
        let detached = sqlx::query("DETACH DATABASE legacy")
            .execute(&mut management)
            .await;
        copied?;
        detached?;
        management.close().await?;
        Ok(())
    }

    /// Builds, verifies and activates the database of one system.
    async fn split_system(&self, path: &Path, system_id: SystemId) -> Result<(), MigrationError> {
        let target = self.provisioner.temporary_path(system_id);
        if !target.is_file() {
            let staging = target.with_extension("split");
            if let Some(parent) = staging.parent() {
                tokio::fs::create_dir_all(parent).await?;
            }
            // A copy left by an interrupted run is redone from the start.
            for stale in [staging.clone(), sidecar(&staging, "-journal")] {
                if stale.exists() {
                    tokio::fs::remove_file(stale).await?;
                }
            }
            copy_legacy(path, &staging).await?;
            keep_only(&staging, system_id).await?;
            verify_copy(path, &staging, system_id).await?;
            tokio::fs::rename(&staging, &target).await?;
        }
        self.provisioner
            .provision(system_id, self.account_id)
            .await
            .map_err(|error| split_error(error.to_string()))?;
        // The copy numbers its projection events anew, so the projection
        // of the system accepts them from the start again.
        let mut management = open_sqlite(self.management_path, false).await?;
        sqlx::query(
            "UPDATE system_discovery_projections SET source_sequence = 0 \
             WHERE system_id = ? AND account_id = ?",
        )
        .bind(system_id.as_uuid().as_bytes().as_slice())
        .bind(self.account_id.as_uuid().as_bytes().as_slice())
        .execute(&mut management)
        .await?;
        management.close().await?;
        Ok(())
    }

    /// Records in management that the account is served by its systems.
    async fn finish(&self) -> Result<(), MigrationError> {
        let mut management = open_sqlite(self.management_path, false).await?;
        let mut transaction = management.begin().await?;
        let now = epoch_millis()?;
        let changed = sqlx::query(
            "UPDATE account_database_registry SET lifecycle_state = 'quarantined', \
             updated_at = ? WHERE account_id = ? AND lifecycle_state = 'active'",
        )
        .bind(now)
        .bind(self.account_id.as_uuid().as_bytes().as_slice())
        .execute(&mut *transaction)
        .await?
        .rows_affected();
        if changed == 1 {
            let attempt: i64 = sqlx::query_scalar(
                "SELECT COALESCE(MAX(attempt), 0) + 1 FROM account_provisioning_log \
                 WHERE account_id = ?",
            )
            .bind(self.account_id.as_uuid().as_bytes().as_slice())
            .fetch_one(&mut *transaction)
            .await?;
            sqlx::query(
                "INSERT INTO account_provisioning_log \
                 (id, account_id, transition_from, transition_to, attempt, safe_detail_json, \
                  occurred_at) VALUES (?, ?, 'active', 'quarantined', ?, ?, ?)",
            )
            .bind(Uuid::now_v7().as_bytes().as_slice())
            .bind(self.account_id.as_uuid().as_bytes().as_slice())
            .bind(attempt)
            .bind(r#"{"reason":"split_into_system_databases"}"#)
            .bind(now)
            .execute(&mut *transaction)
            .await?;
        }
        transaction.commit().await?;
        management.close().await?;
        Ok(())
    }
}

/// Refuses the split when the managed path cannot hold two copies of the
/// legacy file: the full copy of a system and its compacted result.
async fn ensure_free_space(
    path: &Path,
    systems_dir: &Path,
    free_space: Option<u64>,
) -> Result<(), MigrationError> {
    let mut size = tokio::fs::metadata(path).await?.len();
    let wal = sidecar(path, "-wal");
    if wal.is_file() {
        size += tokio::fs::metadata(&wal).await?.len();
    }
    tokio::fs::create_dir_all(systems_dir).await?;
    let needed = size.saturating_mul(2);
    let available = match free_space {
        Some(assumed) => Some(assumed),
        None => available_space(systems_dir)?,
    };
    if let Some(available) = available
        && available < needed
    {
        return Err(MigrationError::InsufficientSpace {
            path: systems_dir.display().to_string(),
            needed,
            available,
        });
    }
    Ok(())
}

#[cfg(unix)]
fn available_space(path: &Path) -> Result<Option<u64>, MigrationError> {
    let stats = rustix::fs::statvfs(path).map_err(std::io::Error::from)?;
    Ok(Some(stats.f_bavail.saturating_mul(stats.f_frsize)))
}

#[cfg(not(unix))]
fn available_space(_path: &Path) -> Result<Option<u64>, MigrationError> {
    Ok(None)
}

/// Writes a consistent copy of the legacy file without stopping its readers.
async fn copy_legacy(path: &Path, staging: &Path) -> Result<(), MigrationError> {
    let mut legacy = open_sqlite(path, false).await?;
    sqlx::query("VACUUM INTO ?")
        .bind(staging.to_string_lossy().into_owned())
        .execute(&mut legacy)
        .await?;
    legacy.close().await?;
    Ok(())
}

/// Opens a copy with foreign keys off, so rows can be removed in any order.
async fn open_copy(path: &Path) -> Result<SqliteConnection, MigrationError> {
    let options = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(false)
        .foreign_keys(false)
        .journal_mode(SqliteJournalMode::Delete)
        .busy_timeout(std::time::Duration::from_secs(5));
    Ok(SqliteConnection::connect_with(&options).await?)
}

/// Removes every other system from the copy and numbers its projection
/// events without gaps.
async fn keep_only(staging: &Path, system_id: SystemId) -> Result<(), MigrationError> {
    let system = system_id.as_uuid().as_bytes().to_vec();
    let mut copy = open_copy(staging).await?;
    let mut transaction = copy.begin().await?;

    // Append-only and guard triggers would refuse the cleanup; they are put
    // back unchanged afterwards.
    let triggers = sqlx::query(
        "SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND sql IS NOT NULL",
    )
    .fetch_all(&mut *transaction)
    .await?;
    for trigger in &triggers {
        let name: String = trigger.get("name");
        sqlx::query(AssertSqlSafe(format!("DROP TRIGGER {}", quote(&name))))
            .execute(&mut *transaction)
            .await?;
    }

    for table in tables_with_system(&mut transaction).await? {
        sqlx::query(AssertSqlSafe(format!(
            "DELETE FROM {} WHERE system_id <> ?",
            quote(&table)
        )))
        .bind(system.clone())
        .execute(&mut *transaction)
        .await?;
    }
    sqlx::query("DELETE FROM systems WHERE id <> ?")
        .bind(system.clone())
        .execute(&mut *transaction)
        .await?;
    remove_orphans(&mut transaction).await?;
    renumber_outbox(&mut transaction).await?;

    for trigger in &triggers {
        let sql: String = trigger.get("sql");
        sqlx::query(AssertSqlSafe(sql))
            .execute(&mut *transaction)
            .await?;
    }
    let violations = sqlx::query("PRAGMA foreign_key_check")
        .fetch_all(&mut *transaction)
        .await?;
    if !violations.is_empty() {
        return Err(split_error("copy of a system has dangling references"));
    }
    transaction.commit().await?;
    // Returns the pages of the removed systems.
    sqlx::query("VACUUM").execute(&mut copy).await?;
    copy.close().await?;
    Ok(())
}

/// Deletes rows whose parent row went with another system, until none is left.
async fn remove_orphans(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
) -> Result<(), MigrationError> {
    let references = sqlx::query(
        "SELECT m.name AS child, p.\"from\" AS child_column, p.\"table\" AS parent, \
                p.\"to\" AS parent_column \
         FROM sqlite_master m, pragma_foreign_key_list(m.name) p \
         WHERE m.type = 'table' AND p.\"to\" IS NOT NULL \
           AND p.\"table\" IN (SELECT name FROM sqlite_master WHERE type = 'table')",
    )
    .fetch_all(&mut **transaction)
    .await?;
    for _ in 0..16 {
        let mut removed = 0;
        for reference in &references {
            let child: String = reference.get("child");
            let child_column: String = reference.get("child_column");
            let parent: String = reference.get("parent");
            let parent_column: String = reference.get("parent_column");
            removed += sqlx::query(AssertSqlSafe(format!(
                "DELETE FROM {child} WHERE {column} IS NOT NULL \
                 AND {column} NOT IN (SELECT {parent_column} FROM {parent})",
                child = quote(&child),
                column = quote(&child_column),
                parent = quote(&parent),
                parent_column = quote(&parent_column),
            )))
            .execute(&mut **transaction)
            .await?
            .rows_affected();
        }
        if removed == 0 {
            return Ok(());
        }
    }
    Err(split_error("references of a copied system do not settle"))
}

/// Numbers the remaining projection events 1, 2, … in their order, so the
/// reconciliation finds no gap where another system's events were.
async fn renumber_outbox(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
) -> Result<(), MigrationError> {
    let offset: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(source_sequence), 0) FROM projection_outbox_events",
    )
    .fetch_one(&mut **transaction)
    .await?;
    sqlx::query(
        "CREATE TEMP TABLE split_sequence_map AS \
         SELECT source_sequence AS old_sequence, \
                ROW_NUMBER() OVER (ORDER BY source_sequence) AS new_sequence \
         FROM projection_outbox_events",
    )
    .execute(&mut **transaction)
    .await?;
    for table in ["projection_outbox_deliveries", "projection_outbox_events"] {
        // Moving every number above the old maximum first keeps each step free
        // of collisions with numbers not yet moved.
        sqlx::query(AssertSqlSafe(format!(
            "UPDATE {table} SET source_sequence = source_sequence + ?"
        )))
        .bind(offset)
        .execute(&mut **transaction)
        .await?;
        sqlx::query(AssertSqlSafe(format!(
            "UPDATE {table} SET source_sequence = (SELECT new_sequence FROM split_sequence_map \
             WHERE old_sequence = {table}.source_sequence - ?)"
        )))
        .bind(offset)
        .execute(&mut **transaction)
        .await?;
    }
    sqlx::query(
        "UPDATE projection_outbox_state \
         SET current_sequence = (SELECT COUNT(*) FROM projection_outbox_events)",
    )
    .execute(&mut **transaction)
    .await?;
    sqlx::query("DROP TABLE split_sequence_map")
        .execute(&mut **transaction)
        .await?;
    Ok(())
}

/// Compares the copy with the legacy file: the row count of every table of
/// the system and the hash over its readings in order.
async fn verify_copy(
    legacy_path: &Path,
    staging: &Path,
    system_id: SystemId,
) -> Result<(), MigrationError> {
    let system = system_id.as_uuid().as_bytes().to_vec();
    let mut legacy = open_sqlite(legacy_path, false).await?;
    let mut copy = open_copy(staging).await?;
    let integrity: String = sqlx::query_scalar("PRAGMA integrity_check")
        .fetch_one(&mut copy)
        .await?;
    if integrity != "ok" {
        return Err(split_error(format!(
            "copy failed its integrity check: {integrity}"
        )));
    }
    let mut checks = Vec::new();
    {
        let mut transaction = legacy.begin().await?;
        for table in tables_with_system(&mut transaction).await? {
            checks.push((
                format!("SELECT COUNT(*) FROM {} WHERE system_id = ?", quote(&table)),
                format!("SELECT COUNT(*) FROM {}", quote(&table)),
            ));
        }
        transaction.rollback().await?;
    }
    checks.push((
        "SELECT COUNT(*) FROM systems WHERE id = ?".to_owned(),
        "SELECT COUNT(*) FROM systems".to_owned(),
    ));
    for (child, key, parent, parent_key) in CHILD_TABLES {
        let joined = format!(
            "SELECT COUNT(*) FROM {child} c JOIN {parent} p ON p.{parent_key} = c.{key} \
             WHERE p.system_id = ?"
        );
        checks.push((joined, format!("SELECT COUNT(*) FROM {child}")));
    }
    for (legacy_count, copy_count) in &checks {
        let expected: i64 = sqlx::query_scalar(AssertSqlSafe(legacy_count.clone()))
            .bind(system.clone())
            .fetch_one(&mut legacy)
            .await?;
        // The copy holds this system alone, so its whole table is compared.
        let actual: i64 = sqlx::query_scalar(AssertSqlSafe(copy_count.clone()))
            .fetch_one(&mut copy)
            .await?;
        if expected != actual {
            return Err(split_error(format!(
                "copy of system {system_id} differs: `{copy_count}` gives {actual}, \
                 the legacy file {expected}"
            )));
        }
    }
    if readings_hash(&mut legacy, Some(&system)).await? != readings_hash(&mut copy, None).await? {
        return Err(split_error(format!(
            "readings of system {system_id} differ from the legacy file"
        )));
    }
    legacy.close().await?;
    copy.close().await?;
    Ok(())
}

/// Hashes the canonical hashes of the readings in their stored order.
async fn readings_hash(
    connection: &mut SqliteConnection,
    system: Option<&[u8]>,
) -> Result<[u8; 32], MigrationError> {
    let mut hasher = blake3::Hasher::new();
    let mut after: Option<(i64, Vec<u8>)> = None;
    loop {
        let rows = sqlx::query(
            "SELECT measured_at, observation_id, canonical_hash FROM telemetry_hot \
             WHERE (?1 IS NULL OR system_id = ?1) \
               AND (?2 IS NULL OR (measured_at, observation_id) > (?2, ?3)) \
             ORDER BY measured_at, observation_id LIMIT ?4",
        )
        .bind(system)
        .bind(after.as_ref().map(|(at, _)| *at))
        .bind(after.as_ref().map(|(_, id)| id.clone()))
        .bind(HASH_PAGE)
        .fetch_all(&mut *connection)
        .await?;
        let Some(last) = rows.last() else {
            return Ok(*hasher.finalize().as_bytes());
        };
        after = Some((last.get("measured_at"), last.get("observation_id")));
        for row in &rows {
            hasher.update(&row.get::<Vec<u8>, _>("canonical_hash"));
        }
    }
}

/// Lists the tables that carry a `system_id` column.
async fn tables_with_system(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
) -> Result<Vec<String>, MigrationError> {
    Ok(sqlx::query_scalar(
        "SELECT m.name FROM sqlite_master m \
         WHERE m.type = 'table' AND m.name <> 'systems' AND m.name NOT LIKE 'sqlite_%' \
           AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) c WHERE c.name = 'system_id') \
         ORDER BY m.name",
    )
    .fetch_all(&mut **transaction)
    .await?)
}

/// Lists the columns of a table in one schema of the connection.
async fn columns(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    schema: &str,
    table: &str,
) -> Result<Vec<String>, MigrationError> {
    Ok(
        sqlx::query_scalar("SELECT name FROM pragma_table_info(?, ?) ORDER BY cid")
            .bind(table)
            .bind(schema)
            .fetch_all(&mut **transaction)
            .await?,
    )
}

/// Folds the write-ahead log into the legacy file before it is moved.
async fn checkpoint(path: &Path) -> Result<(), MigrationError> {
    let mut legacy = open_sqlite(path, false).await?;
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(&mut legacy)
        .await?;
    legacy.close().await?;
    Ok(())
}

fn sidecar(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

/// Quotes an identifier read from the schema.
fn quote(identifier: &str) -> String {
    format!("\"{}\"", identifier.replace('"', "\"\""))
}

fn uuid(bytes: &[u8]) -> Option<Uuid> {
    Uuid::from_slice(bytes).ok()
}

fn epoch_millis() -> Result<i64, MigrationError> {
    let elapsed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| MigrationError::ClockBeforeUnixEpoch)?;
    i64::try_from(elapsed.as_millis()).map_err(|_| MigrationError::ClockOutOfRange)
}

fn split_error(detail: impl Into<String>) -> MigrationError {
    MigrationError::LegacySplit(detail.into())
}
