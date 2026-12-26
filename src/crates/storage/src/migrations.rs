//! Explicit, checksum-verified schema migration orchestration.

use std::{collections::BTreeMap, fmt::Write as _, path::Path};
#[cfg(feature = "sqlite")]
use std::{
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::Serialize;
#[cfg(feature = "postgres")]
use sqlx::PgConnection;
use sqlx::{Connection as _, Row as _, migrate::Migrator};
#[cfg(feature = "sqlite")]
use sqlx::{
    SqliteConnection,
    sqlite::{SqliteConnectOptions, SqliteJournalMode},
};
use thiserror::Error;
#[cfg(feature = "sqlite")]
use uuid::Uuid;

use crate::DatabaseTarget;

#[cfg(feature = "sqlite")]
const MIGRATIONS_TABLE: &str = "_sqlx_migrations";
#[cfg(feature = "sqlite")]
const SQLITE_LEASE_SECONDS: i64 = 15 * 60;

#[cfg(feature = "postgres")]
static POSTGRES_MIGRATOR: Migrator = sqlx::migrate!("./migrations/postgres");
#[cfg(feature = "sqlite")]
static SQLITE_MANAGEMENT_MIGRATOR: Migrator = sqlx::migrate!("./migrations/sqlite-management");
#[cfg(feature = "sqlite")]
pub(crate) static SQLITE_SYSTEM_MIGRATOR: Migrator = sqlx::migrate!("./migrations/sqlite-system");

/// The system schema as of release 0.1.0, before `0031_unify_device_measurements`:
/// every migration up to version 30. Used by migration tests to prepare an
/// old-schema system database and verify that the additive migration keeps
/// existing tracker-bound strings and channel bindings readable.
#[cfg(feature = "sqlite")]
#[doc(hidden)]
static SQLITE_SYSTEM_MIGRATOR_BEFORE_UNIFY: std::sync::LazyLock<Migrator> =
    std::sync::LazyLock::new(|| Migrator {
        migrations: std::borrow::Cow::Owned(
            SQLITE_SYSTEM_MIGRATOR
                .migrations
                .iter()
                .filter(|migration| migration.version <= 30)
                .cloned()
                .collect(),
        ),
        ignore_missing: SQLITE_SYSTEM_MIGRATOR.ignore_missing,
        locking: SQLITE_SYSTEM_MIGRATOR.locking,
        no_tx: SQLITE_SYSTEM_MIGRATOR.no_tx,
        table_name: SQLITE_SYSTEM_MIGRATOR.table_name.clone(),
        create_schemas: SQLITE_SYSTEM_MIGRATOR.create_schemas.clone(),
    });

/// Schema family targeted by a migration catalog.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MigrationKind {
    /// Shared `PostgreSQL` schema.
    Postgres,
    /// Instance-wide `SQLite` management catalog.
    SqliteManagement,
    /// Isolated `SQLite` data database of one system, or a legacy account
    /// database that holds several systems until it is split.
    SqliteSystem,
}

impl std::fmt::Display for MigrationState {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(match self {
            Self::Applied => "applied",
            Self::Pending => "pending",
            Self::ChecksumMismatch => "checksum mismatch",
            Self::Unknown => "unknown",
            Self::Dirty => "dirty",
        })
    }
}

/// State of one migration relative to a database.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MigrationState {
    /// The embedded migration was applied with the expected checksum.
    Applied,
    /// The embedded migration has not been applied yet.
    Pending,
    /// An applied migration has been modified since it ran.
    ChecksumMismatch,
    /// The database contains a migration unknown to this release.
    Unknown,
    /// A previous non-transactional migration did not finish successfully.
    Dirty,
}

/// Status of one known or database-reported migration.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationStatusEntry {
    /// Monotonically increasing migration version.
    pub version: i64,
    /// Stable migration description.
    pub description: String,
    /// Lowercase checksum of the migration SQL.
    pub checksum: String,
    /// Relationship between embedded and applied migration state.
    pub state: MigrationState,
}

/// Compatibility status for one physical database.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseMigrationStatus {
    /// Safe operator-facing database label; `PostgreSQL` URLs are never included.
    pub database: String,
    /// Schema family expected for this database.
    pub kind: MigrationKind,
    /// Highest version currently recorded by the database.
    pub current_version: Option<i64>,
    /// Highest version embedded in this release.
    pub target_version: Option<i64>,
    /// Whether startup with this release is safe.
    pub compatible: bool,
    /// Deterministically ordered migration details.
    pub migrations: Vec<MigrationStatusEntry>,
}

/// One pending migration returned by the read-only plan command.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationPlanItem {
    /// Safe operator-facing database label.
    pub database: String,
    /// Schema family expected for this database.
    pub kind: MigrationKind,
    /// Migration version that would be applied.
    pub version: i64,
    /// Stable migration description.
    pub description: String,
    /// Lowercase checksum of the migration SQL.
    pub checksum: String,
}

/// Discovers every configured physical database and reports migration compatibility without
/// changing schema state.
///
/// # Errors
///
/// Returns an error when database discovery, connection, or migration metadata reads fail.
pub async fn migration_status(
    target: &DatabaseTarget,
) -> Result<Vec<DatabaseMigrationStatus>, MigrationError> {
    match target {
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        } => sqlite_status(management_path, systems_dir).await,
        DatabaseTarget::Postgres { url } => postgres_status(url).await,
    }
}

/// Returns the deterministic list of migrations that an apply command would execute.
///
/// # Errors
///
/// Returns an error when current migration status cannot be inspected.
pub async fn migration_plan(
    target: &DatabaseTarget,
) -> Result<Vec<MigrationPlanItem>, MigrationError> {
    let statuses = migration_status(target).await?;
    let mut plan = Vec::new();
    for status in statuses {
        for migration in status
            .migrations
            .into_iter()
            .filter(|migration| migration.state == MigrationState::Pending)
        {
            plan.push(MigrationPlanItem {
                database: status.database.clone(),
                kind: status.kind,
                version: migration.version,
                description: migration.description,
                checksum: migration.checksum,
            });
        }
    }
    Ok(plan)
}

/// Applies the system schema as of release 0.1.0, before the unify-device
/// migration version 31. Used by migration tests to prepare an old-schema
/// system database.
///
/// # Errors
///
/// Returns a migration error when applying the old migrations fails.
#[cfg(feature = "sqlite")]
#[doc(hidden)]
pub async fn apply_pre_unify_system_migrations(
    connection: &mut SqliteConnection,
) -> Result<(), sqlx::migrate::MigrateError> {
    SQLITE_SYSTEM_MIGRATOR_BEFORE_UNIFY.run(connection).await
}

/// Applies all pending migrations under engine-appropriate migration locks.
///
/// `PostgreSQL` uses the advisory lock built into `SQLx`'s `PostgreSQL` migrator. `SQLite` uses a
/// persistent expiring lease in each management or system database. The management database is
/// migrated first; system failures are collected so a broken system does not prevent later
/// healthy systems from being processed.
///
/// # Errors
///
/// Returns an error when the management/`PostgreSQL` migration fails or one or more `SQLite`
/// system databases fail after the management migration succeeds.
pub async fn apply_migrations(
    target: &DatabaseTarget,
) -> Result<Vec<DatabaseMigrationStatus>, MigrationError> {
    match target {
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        } => apply_sqlite(management_path, systems_dir).await?,
        DatabaseTarget::Postgres { url } => apply_postgres(url).await?,
    }
    migration_status(target).await
}

/// Splits the legacy `SQLite` account databases below `legacy_dir` into one
/// database per system. Run it after [`apply_migrations`]; `PostgreSQL` has
/// nothing to split.
///
/// # Errors
///
/// Returns an error when management cannot be read. An account whose split
/// fails is listed in the report and keeps its legacy database.
pub async fn split_legacy_databases(
    target: &DatabaseTarget,
    legacy_dir: &Path,
) -> Result<crate::LegacySplitReport, MigrationError> {
    split_legacy_databases_assuming_free_space(target, legacy_dir, None).await
}

/// [`split_legacy_databases`] with the free space of the managed path given
/// instead of read from the file system, so tests can simulate a full disk.
///
/// # Errors
///
/// As [`split_legacy_databases`].
#[doc(hidden)]
pub async fn split_legacy_databases_assuming_free_space(
    target: &DatabaseTarget,
    legacy_dir: &Path,
    free_space: Option<u64>,
) -> Result<crate::LegacySplitReport, MigrationError> {
    match target {
        #[cfg(feature = "sqlite")]
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        } => {
            crate::legacy_split::split_legacy_accounts(
                management_path,
                systems_dir,
                legacy_dir,
                free_space,
            )
            .await
        }
        #[cfg(not(feature = "sqlite"))]
        DatabaseTarget::Sqlite { .. } => {
            let _ = (legacy_dir, free_space);
            Err(MigrationError::AdapterDisabled("sqlite"))
        }
        DatabaseTarget::Postgres { .. } => Ok(crate::LegacySplitReport::default()),
    }
}

/// Rejects process startup unless every configured database exactly matches this release.
///
/// # Errors
///
/// Returns [`MigrationError::IncompatibleSchema`] when migrations are pending, dirty, modified,
/// or unknown to the running release.
pub async fn ensure_schema_compatible(target: &DatabaseTarget) -> Result<(), MigrationError> {
    let statuses = migration_status(target).await?;
    let databases = statuses
        .iter()
        .filter(|status| !status.compatible)
        .map(IncompatibleDatabase::from)
        .collect::<Vec<_>>();
    // Data still in a legacy account database would be invisible to a
    // server that routes by system.
    #[cfg(feature = "sqlite")]
    let legacy_split_pending = match target {
        DatabaseTarget::Sqlite {
            management_path, ..
        } => crate::legacy_split::legacy_accounts_pending(management_path).await?,
        DatabaseTarget::Postgres { .. } => false,
    };
    #[cfg(not(feature = "sqlite"))]
    let legacy_split_pending = false;
    if databases.is_empty() && !legacy_split_pending {
        Ok(())
    } else {
        Err(MigrationError::IncompatibleSchema {
            details: IncompatibleSchemaDetails {
                databases,
                legacy_split_pending,
            },
        })
    }
}

/// One database with migrations that keep it from starting this release.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IncompatibleDatabase {
    /// Safe operator-facing database label.
    pub database: String,
    /// Migrations that are not applied with the expected checksum.
    pub migrations: Vec<MigrationStatusEntry>,
}

impl From<&DatabaseMigrationStatus> for IncompatibleDatabase {
    fn from(status: &DatabaseMigrationStatus) -> Self {
        Self {
            database: status.database.clone(),
            migrations: status
                .migrations
                .iter()
                .filter(|migration| migration.state != MigrationState::Applied)
                .cloned()
                .collect(),
        }
    }
}

/// Why a database topology is incompatible with this release and what to run to fix it.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct IncompatibleSchemaDetails {
    /// Databases that do not match this release.
    pub databases: Vec<IncompatibleDatabase>,
    /// Legacy account databases are still waiting to be split per system.
    pub legacy_split_pending: bool,
}

impl IncompatibleSchemaDetails {
    /// What the operator should run to make the databases compatible.
    ///
    /// Pending migrations are applied by `pvlog migrate apply`. A changed,
    /// dirty or unknown migration cannot be applied by this release, so it
    /// points at the restore path instead of recommending a command that
    /// would refuse the database.
    #[must_use]
    pub fn advice(&self) -> String {
        let needs_apply = self.legacy_split_pending
            || self
                .databases
                .iter()
                .flat_map(|database| database.migrations.iter())
                .any(|migration| migration.state == MigrationState::Pending);
        let needs_restore = self.databases.iter().any(|database| {
            database
                .migrations
                .iter()
                .any(|migration| migration.state != MigrationState::Pending)
        });
        let mut advice = String::new();
        if needs_apply {
            advice.push_str(
                "Run `pvlog migrate apply` to apply the pending migrations, then start the server again.",
            );
        }
        if needs_restore {
            if !advice.is_empty() {
                advice.push('\n');
            }
            advice.push_str(
                "Changed, dirty or unknown migrations cannot be applied by this release: restore the database from the backup taken before the upgrade, or start the release that wrote it.",
            );
        }
        if advice.is_empty() {
            advice.push_str(
                "Run `pvlog migrate status` and `pvlog migrate apply`, then start the server again.",
            );
        }
        advice
    }
}

impl std::fmt::Display for IncompatibleSchemaDetails {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&describe_incompatible_schema(self))
    }
}

fn describe_incompatible_schema(details: &IncompatibleSchemaDetails) -> String {
    let mut message = String::from("database schema is incompatible with this release:");
    let mut lines = Vec::new();
    for database in &details.databases {
        for migration in &database.migrations {
            lines.push(format!(
                "  {}: {:04} {} ({})",
                database.database, migration.version, migration.description, migration.state
            ));
        }
    }
    if details.legacy_split_pending {
        lines.push(
            "  legacy account databases are still awaiting their split per system".to_owned(),
        );
    }
    for line in lines {
        let _ = write!(message, "\n{line}");
    }
    let _ = write!(message, "\n{}", details.advice());
    message
}

#[cfg(feature = "sqlite")]
async fn sqlite_status(
    management_path: &Path,
    systems_dir: &Path,
) -> Result<Vec<DatabaseMigrationStatus>, MigrationError> {
    let mut statuses = vec![
        inspect_sqlite_database(
            management_path,
            "sqlite-management".to_owned(),
            MigrationKind::SqliteManagement,
            &SQLITE_MANAGEMENT_MIGRATOR,
        )
        .await?,
    ];
    for system_path in discover_system_databases(systems_dir).await? {
        let label = sqlite_system_label(&system_path);
        statuses.push(
            inspect_sqlite_database(
                &system_path,
                label,
                MigrationKind::SqliteSystem,
                &SQLITE_SYSTEM_MIGRATOR,
            )
            .await?,
        );
    }
    Ok(statuses)
}

#[cfg(not(feature = "sqlite"))]
async fn sqlite_status(
    _management_path: &Path,
    _systems_dir: &Path,
) -> Result<Vec<DatabaseMigrationStatus>, MigrationError> {
    Err(MigrationError::AdapterDisabled("sqlite"))
}

#[cfg(feature = "postgres")]
async fn postgres_status(url: &str) -> Result<Vec<DatabaseMigrationStatus>, MigrationError> {
    let mut connection = PgConnection::connect(url).await?;
    let table_exists: bool =
        sqlx::query_scalar("SELECT to_regclass('_sqlx_migrations') IS NOT NULL")
            .fetch_one(&mut connection)
            .await?;
    let applied = if table_exists {
        sqlx::query("SELECT version, checksum, success FROM _sqlx_migrations ORDER BY version")
            .fetch_all(&mut connection)
            .await?
            .into_iter()
            .map(|row| AppliedRow {
                version: row.get("version"),
                checksum: row.get("checksum"),
                success: row.get("success"),
            })
            .collect()
    } else {
        Vec::new()
    };
    connection.close().await?;
    Ok(vec![build_status(
        "postgres".to_owned(),
        MigrationKind::Postgres,
        &POSTGRES_MIGRATOR,
        applied,
    )])
}

#[cfg(not(feature = "postgres"))]
async fn postgres_status(_url: &str) -> Result<Vec<DatabaseMigrationStatus>, MigrationError> {
    Err(MigrationError::AdapterDisabled("postgres"))
}

#[cfg(feature = "sqlite")]
async fn inspect_sqlite_database(
    path: &Path,
    label: String,
    kind: MigrationKind,
    migrator: &Migrator,
) -> Result<DatabaseMigrationStatus, MigrationError> {
    if !path.is_file() {
        return Ok(build_status(label, kind, migrator, Vec::new()));
    }
    let mut connection = open_sqlite(path, false).await?;
    let table_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?)",
    )
    .bind(MIGRATIONS_TABLE)
    .fetch_one(&mut connection)
    .await?;
    let applied = if table_exists {
        sqlx::query("SELECT version, checksum, success FROM _sqlx_migrations ORDER BY version")
            .fetch_all(&mut connection)
            .await?
            .into_iter()
            .map(|row| AppliedRow {
                version: row.get("version"),
                checksum: row.get("checksum"),
                success: row.get("success"),
            })
            .collect()
    } else {
        Vec::new()
    };
    connection.close().await?;
    Ok(build_status(label, kind, migrator, applied))
}

fn build_status(
    database: String,
    kind: MigrationKind,
    migrator: &Migrator,
    applied_rows: Vec<AppliedRow>,
) -> DatabaseMigrationStatus {
    let current_version = applied_rows.iter().map(|row| row.version).max();
    let target_version = migrator.iter().map(|migration| migration.version).max();
    let mut applied = applied_rows
        .into_iter()
        .map(|row| (row.version, row))
        .collect::<BTreeMap<_, _>>();
    let mut migrations = Vec::new();

    for migration in migrator.iter() {
        let entry = match applied.remove(&migration.version) {
            Some(row) => MigrationStatusEntry {
                version: migration.version,
                description: migration.description.to_string(),
                checksum: encode_checksum(&migration.checksum),
                state: if !row.success {
                    MigrationState::Dirty
                } else if row.checksum == migration.checksum.as_ref() {
                    MigrationState::Applied
                } else {
                    MigrationState::ChecksumMismatch
                },
            },
            None => MigrationStatusEntry {
                version: migration.version,
                description: migration.description.to_string(),
                checksum: encode_checksum(&migration.checksum),
                state: MigrationState::Pending,
            },
        };
        migrations.push(entry);
    }

    migrations.extend(applied.into_values().map(|row| MigrationStatusEntry {
        version: row.version,
        description: "unknown applied migration".to_owned(),
        checksum: encode_checksum(&row.checksum),
        state: if row.success {
            MigrationState::Unknown
        } else {
            MigrationState::Dirty
        },
    }));
    migrations.sort_by_key(|migration| migration.version);
    let compatible = migrations
        .iter()
        .all(|migration| migration.state == MigrationState::Applied);

    DatabaseMigrationStatus {
        database,
        kind,
        current_version,
        target_version,
        compatible,
        migrations,
    }
}

#[cfg(feature = "postgres")]
async fn apply_postgres(url: &str) -> Result<(), MigrationError> {
    let mut connection = PgConnection::connect(url).await?;
    POSTGRES_MIGRATOR.run(&mut connection).await?;
    connection.close().await?;
    Ok(())
}

#[cfg(not(feature = "postgres"))]
async fn apply_postgres(_url: &str) -> Result<(), MigrationError> {
    Err(MigrationError::AdapterDisabled("postgres"))
}

#[cfg(feature = "sqlite")]
async fn apply_sqlite(management_path: &Path, systems_dir: &Path) -> Result<(), MigrationError> {
    if let Some(parent) = management_path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    tokio::fs::create_dir_all(systems_dir).await?;
    apply_sqlite_database(
        management_path,
        "sqlite-management",
        &SQLITE_MANAGEMENT_MIGRATOR,
    )
    .await?;

    let mut failures = Vec::new();
    for system_path in discover_system_databases(systems_dir).await? {
        let label = sqlite_system_label(&system_path);
        if let Err(error) =
            apply_sqlite_database(&system_path, &label, &SQLITE_SYSTEM_MIGRATOR).await
        {
            failures.push(format!("{label}: {error}"));
        }
    }
    if failures.is_empty() {
        Ok(())
    } else {
        Err(MigrationError::SystemFailures(failures.join("; ")))
    }
}

#[cfg(not(feature = "sqlite"))]
async fn apply_sqlite(_management_path: &Path, _systems_dir: &Path) -> Result<(), MigrationError> {
    Err(MigrationError::AdapterDisabled("sqlite"))
}

#[cfg(feature = "sqlite")]
async fn apply_sqlite_database(
    path: &Path,
    label: &str,
    migrator: &Migrator,
) -> Result<(), MigrationError> {
    apply_sqlite_database_to(path, label, migrator, None).await
}

/// Applies the pending migrations of a database up to `target`, or all of
/// them without one.
///
/// A legacy account database is migrated only up to the last version that
/// still holds the account-wide tables, so they can be split off.
#[cfg(feature = "sqlite")]
pub(crate) async fn apply_sqlite_database_to(
    path: &Path,
    label: &str,
    migrator: &Migrator,
    target: Option<i64>,
) -> Result<(), MigrationError> {
    let mut connection = open_sqlite(path, true).await?;
    let owner = Uuid::now_v7().to_string();
    acquire_sqlite_lease(&mut connection, label, &owner).await?;
    let migration_result = match target {
        Some(target) => migrator.run_to(target, &mut connection).await,
        None => migrator.run(&mut connection).await,
    };
    let release_result = release_sqlite_lease(&mut connection, &owner).await;
    match migration_result {
        Ok(()) => release_result?,
        Err(error) => {
            let _release_failure = release_result;
            return Err(error.into());
        }
    }
    connection.close().await?;
    Ok(())
}

#[cfg(feature = "sqlite")]
pub(crate) async fn apply_sqlite_system_database(path: &Path) -> Result<(), MigrationError> {
    // The migrator's future is generic over the connection's lifetime, so
    // the compiler cannot prove any future awaiting it sendable, which a
    // request handler must be. It runs on a blocking thread of its own
    // instead, where it need not be sent anywhere.
    let path = path.to_path_buf();
    let runtime = tokio::runtime::Handle::current();
    tokio::task::spawn_blocking(move || {
        runtime.block_on(apply_sqlite_database(
            &path,
            &sqlite_system_label(&path),
            &SQLITE_SYSTEM_MIGRATOR,
        ))
    })
    .await
    .map_err(|error| MigrationError::Io(std::io::Error::other(error)))?
}

#[cfg(feature = "sqlite")]
pub(crate) fn sqlite_system_schema_version() -> i64 {
    SQLITE_SYSTEM_MIGRATOR
        .iter()
        .map(|migration| migration.version)
        .max()
        .unwrap_or(0)
}

#[cfg(feature = "sqlite")]
async fn acquire_sqlite_lease(
    connection: &mut SqliteConnection,
    label: &str,
    owner: &str,
) -> Result<(), MigrationError> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS _pvlog_migration_lease (\
         singleton INTEGER PRIMARY KEY CHECK (singleton = 1), \
         owner TEXT NOT NULL, expires_at INTEGER NOT NULL)",
    )
    .execute(&mut *connection)
    .await?;
    let now = unix_timestamp()?;
    let expires_at = now.saturating_add(SQLITE_LEASE_SECONDS);
    let result = sqlx::query(
        "INSERT INTO _pvlog_migration_lease (singleton, owner, expires_at) VALUES (1, ?, ?) \
         ON CONFLICT(singleton) DO UPDATE SET owner = excluded.owner, \
         expires_at = excluded.expires_at WHERE _pvlog_migration_lease.expires_at <= ?",
    )
    .bind(owner)
    .bind(expires_at)
    .bind(now)
    .execute(&mut *connection)
    .await?;
    if result.rows_affected() == 1 {
        Ok(())
    } else {
        let held_until: i64 =
            sqlx::query_scalar("SELECT expires_at FROM _pvlog_migration_lease WHERE singleton = 1")
                .fetch_one(&mut *connection)
                .await?;
        Err(MigrationError::LeaseHeld {
            database: label.to_owned(),
            expires_at: held_until,
        })
    }
}

#[cfg(feature = "sqlite")]
async fn release_sqlite_lease(
    connection: &mut SqliteConnection,
    owner: &str,
) -> Result<(), MigrationError> {
    sqlx::query("DELETE FROM _pvlog_migration_lease WHERE singleton = 1 AND owner = ?")
        .bind(owner)
        .execute(connection)
        .await?;
    Ok(())
}

#[cfg(feature = "sqlite")]
pub(crate) async fn open_sqlite(
    path: &Path,
    create: bool,
) -> Result<SqliteConnection, MigrationError> {
    let options = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(create)
        .foreign_keys(true)
        .journal_mode(SqliteJournalMode::Wal)
        .busy_timeout(std::time::Duration::from_secs(5));
    Ok(SqliteConnection::connect_with(&options).await?)
}

#[cfg(feature = "sqlite")]
async fn discover_system_databases(systems_dir: &Path) -> Result<Vec<PathBuf>, MigrationError> {
    if !systems_dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut paths = Vec::new();
    let mut entries = tokio::fs::read_dir(systems_dir).await?;
    while let Some(entry) = entries.next_entry().await? {
        if entry.file_type().await?.is_file() && is_sqlite_database(&entry.path()) {
            paths.push(entry.path());
        }
    }
    paths.sort();
    Ok(paths)
}

#[cfg(feature = "sqlite")]
pub(crate) fn is_sqlite_database(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|extension| extension.to_str()),
        Some("sqlite" | "sqlite3" | "db")
    )
}

#[cfg(feature = "sqlite")]
fn sqlite_system_label(path: &Path) -> String {
    path.file_name().map_or_else(
        || "sqlite-system".to_owned(),
        |name| format!("sqlite-system:{}", name.to_string_lossy()),
    )
}

fn encode_checksum(bytes: &[u8]) -> String {
    let mut encoded = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        if write!(&mut encoded, "{byte:02x}").is_err() {
            unreachable!("writing to a String cannot fail");
        }
    }
    encoded
}

#[cfg(feature = "sqlite")]
fn unix_timestamp() -> Result<i64, MigrationError> {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| MigrationError::ClockBeforeUnixEpoch)?
        .as_secs();
    i64::try_from(seconds).map_err(|_| MigrationError::ClockOutOfRange)
}

struct AppliedRow {
    version: i64,
    checksum: Vec<u8>,
    success: bool,
}

/// Failure while planning, applying, or checking schema migrations.
#[derive(Debug, Error)]
pub enum MigrationError {
    /// Filesystem discovery or setup failed.
    #[error("migration filesystem operation failed: {0}")]
    Io(#[from] std::io::Error),
    /// Database access failed.
    #[error("migration database operation failed: {0}")]
    Sqlx(#[from] sqlx::Error),
    /// `SQLx` rejected migration metadata or execution.
    #[error("migration execution failed: {0}")]
    Migrate(#[from] sqlx::migrate::MigrateError),
    /// A non-expired `SQLite` migration lease belongs to another process.
    #[error("migration lease for {database} is held until Unix timestamp {expires_at}")]
    LeaseHeld {
        /// Safe database label.
        database: String,
        /// Lease expiry as Unix seconds.
        expires_at: i64,
    },
    /// One or more system databases failed while independent systems continued.
    #[error("one or more SQLite system migrations failed: {0}")]
    SystemFailures(String),
    /// Startup found pending, dirty, modified, or unknown migrations.
    #[error("{}", describe_incompatible_schema(details))]
    IncompatibleSchema {
        /// Every incompatible database with the migrations that stop it.
        details: IncompatibleSchemaDetails,
    },
    /// The selected adapter is not compiled into this binary.
    #[error("the {0} database adapter is not enabled in this build")]
    AdapterDisabled(&'static str),
    /// The host clock cannot produce lease timestamps.
    #[error("system clock is before the Unix epoch")]
    ClockBeforeUnixEpoch,
    /// The host clock cannot fit in the database lease representation.
    #[error("system clock is outside the supported lease timestamp range")]
    ClockOutOfRange,
    /// A legacy account database could not be split into system databases.
    #[error("legacy account database split failed: {0}")]
    LegacySplit(String),
    /// The managed path has too little free space to split a legacy database.
    #[error(
        "{path} has {available} bytes free, but splitting the legacy account database needs {needed}; free space and run `pvlog migrate apply` again"
    )]
    InsufficientSpace {
        /// Managed path that receives the system databases.
        path: String,
        /// Bytes the split needs.
        needed: u64,
        /// Bytes available to the process.
        available: u64,
    },
}
