//! `SQLite` and `PostgreSQL` persistence adapters for `PVLog`.

#![forbid(unsafe_code)]

use std::{fmt, path::PathBuf};

use sqlx::Connection as _;
#[cfg(feature = "postgres")]
use sqlx::PgConnection;
#[cfg(feature = "sqlite")]
use sqlx::{
    SqliteConnection,
    sqlite::{SqliteConnectOptions, SqliteJournalMode},
};
use thiserror::Error;

mod account_repository;
mod administration_repository;
mod browser_session_repository;
mod channel_repository;
mod compaction;
mod daily_summary_repository;
mod data_source_repository;
mod device_event_repository;
mod device_schema_repository;
mod discovery_repository;
mod external_identity_repository;
mod history_import_repository;
mod ingest_repository;
mod integrity_planner;
mod job_dispatch;
#[cfg(feature = "sqlite")]
mod legacy_split;
#[cfg(feature = "sqlite")]
mod management_pool;
mod management_repository;
mod merged_reader;
mod migrations;
mod operational_repository;
mod overlay_folding;
mod passkey_repository;
#[cfg(feature = "postgres")]
mod postgres_pool;
#[cfg(feature = "sqlite")]
mod provisioning;
mod rbac_repository;
mod rollup_builder;
mod segment_codec;
mod setup_repository;
#[cfg(feature = "sqlite")]
mod sqlite_projection;
#[cfg(feature = "sqlite")]
mod sqlite_router;
mod summary_rebuild;
mod system_lifecycle_repository;
mod telemetry_repository;
mod user_lifecycle_repository;
mod yield_forecast_repository;
mod yield_result_repository;

#[cfg(feature = "postgres")]
pub use account_repository::PostgresAccountConfigurationRepository;
#[cfg(feature = "sqlite")]
pub use account_repository::SqliteAccountConfigurationRepository;
pub use account_repository::{
    AccountAuditRecord, AccountConfigurationRepository, AccountRepositoryError,
    ChannelDefinitionRecord, EquipmentRecord, InverterRecord, InverterTrackerRecord,
    PvStringRecord, SystemConfigurationRecord, TariffRecord,
};
#[cfg(feature = "postgres")]
pub use administration_repository::PostgresAdministrationRepository;
#[cfg(feature = "sqlite")]
pub use administration_repository::SqliteAdministrationRepository;
pub use administration_repository::{
    AdministrationRepository, AdministrationRepositoryError, GlobalConfigurationRecord,
};
#[cfg(feature = "postgres")]
pub use channel_repository::PostgresChannelRepository;
#[cfg(feature = "sqlite")]
pub use channel_repository::SqliteChannelRepository;
pub use channel_repository::{
    ChannelBindingRecord, ChannelRecord, ChannelRegistration, ChannelRepository,
    ChannelRollupRecord, ChannelValueRecord, PendingChannelRollup, ReadingChannelValues,
};
pub use compaction::{
    CompactionError, CompactionKey, CompactionPhase, CompactionRepository, CompactionService,
};
#[cfg(feature = "postgres")]
pub use daily_summary_repository::PostgresDailySummaryRepository;
#[cfg(feature = "sqlite")]
pub use daily_summary_repository::SqliteDailySummaryRepository;
pub use daily_summary_repository::{
    ComputedDailySummaryRecord, DailySummaryRepository, SourceDailySummaryRecord,
};
#[cfg(feature = "postgres")]
pub use data_source_repository::PostgresDataSourceRepository;
#[cfg(feature = "sqlite")]
pub use data_source_repository::SqliteDataSourceRepository;
pub use data_source_repository::{
    DataSourceActivity, DataSourceRecord, DataSourceRepository, TestReadingRecord,
};
#[cfg(feature = "postgres")]
pub use device_event_repository::PostgresDeviceEventRepository;
#[cfg(feature = "sqlite")]
pub use device_event_repository::SqliteDeviceEventRepository;
pub use device_event_repository::{
    DeviceEventDetails, DeviceEventFilter, DeviceEventRecord, DeviceEventRepository,
};
#[cfg(feature = "postgres")]
pub use device_schema_repository::PostgresDeviceSchemaRepository;
#[cfg(feature = "sqlite")]
pub use device_schema_repository::SqliteDeviceSchemaRepository;
pub use device_schema_repository::{DeviceSchemaRecord, DeviceSchemaRepository};
pub use discovery_repository::PostgresDiscoveryRepository;
#[cfg(feature = "sqlite")]
pub use discovery_repository::SqliteDiscoveryRepository;
pub use discovery_repository::{
    DiscoveredDeviceRecord, DiscoveryProposalRecord, DiscoveryRepository, ReportedDeviceRecord,
    StoredReportedDevice,
};
#[cfg(feature = "postgres")]
pub use external_identity_repository::PostgresExternalIdentityRepository;
#[cfg(feature = "sqlite")]
pub use external_identity_repository::SqliteExternalIdentityRepository;
#[cfg(feature = "postgres")]
pub use history_import_repository::PostgresHistoryImportRepository;
#[cfg(feature = "sqlite")]
pub use history_import_repository::SqliteHistoryImportRepository;
pub use history_import_repository::{HistoryImportRecord, HistoryImportRepository};
#[cfg(feature = "postgres")]
pub use ingest_repository::PostgresIngestRepository;
#[cfg(feature = "sqlite")]
pub use ingest_repository::SqliteIngestRepository;
pub use ingest_repository::{
    DeviceCounters, ENERGY_SAMPLE_ORIGIN, EnergySampleFilter, EnergySampleRecord,
    IMPORT_SOURCE_KIND, INGESTION_SOURCE_KIND, IngestRepository, IngestionMarkRecord,
    ObservationUpsert, StoredReading, UpsertOutcome,
};
pub use integrity_planner::{
    IntegrityIssue, IntegrityReport, IntegritySnapshot, RepairAction, plan_integrity_repairs,
};
pub use job_dispatch::ManagementJobDispatcher;
#[cfg(feature = "sqlite")]
pub use legacy_split::LegacySplitReport;
pub use management_repository::{
    AccountRecord, ApiCredentialRecord, AuditRecord, AuthorizationGrant, ManagementRepository,
    ManagementRepositoryError, MembershipRecord, PostgresManagementRepository, RoutingBackend,
    RoutingRecord, SessionRecord, SqliteManagementRepository, SystemRegistryRecord, UserRecord,
};
pub use merged_reader::{
    MergedReadError, RawObservation, RawObservationOrigin, merge_raw_observations,
};
#[cfg(feature = "sqlite")]
#[doc(hidden)]
pub use migrations::apply_pre_unify_system_migrations;
pub use migrations::{
    DatabaseMigrationStatus, IncompatibleDatabase, IncompatibleSchemaDetails, MigrationError,
    MigrationKind, MigrationPlanItem, MigrationState, MigrationStatusEntry, apply_migrations,
    ensure_schema_compatible, migration_plan, migration_status, split_legacy_databases,
    split_legacy_databases_assuming_free_space,
};
#[cfg(feature = "postgres")]
pub use operational_repository::PostgresOperationalRepository;
#[cfg(feature = "sqlite")]
pub use operational_repository::SqliteOperationalRepository;
pub use operational_repository::{
    AlertRuleRecord, DailySummaryRecord, JobLease, JobRecord, JobRetryDisposition,
    LifetimeSummaryRecord, OperationalRepository, OperationalRepositoryError, ProviderRecord,
    RollupRecord, WebhookSubscriptionRecord,
};
pub use overlay_folding::{
    OverlayFoldError, OverlayFoldKey, OverlayFoldPhase, OverlayFoldRepository, OverlayFoldService,
    OverlayFoldState,
};
#[cfg(feature = "postgres")]
pub use passkey_repository::PostgresPasskeyRepository;
#[cfg(feature = "sqlite")]
pub use passkey_repository::SqlitePasskeyRepository;
#[cfg(feature = "postgres")]
pub use postgres_pool::{PostgresConnection, postgres_connection};
#[cfg(feature = "sqlite")]
pub use provisioning::{
    QuarantinePurgeReport, ReconciliationReport, SqliteProvisioningError, SqliteSystemProvisioner,
    SystemDatabaseLifecycle, SystemProvisioningResult,
};
#[cfg(feature = "postgres")]
pub use rbac_repository::PostgresRbacRepository;
#[cfg(feature = "sqlite")]
pub use rbac_repository::SqliteRbacRepository;
pub use rollup_builder::{
    RollupBuildError, RollupGranularity, RollupSample, RollupWindow, TelemetryRollup, build_rollups,
};
pub use segment_codec::{
    ArchivedSegmentBytes, SegmentCodecError, SegmentPoint, decode_segment_v1, encode_segment_v1,
};
#[cfg(feature = "postgres")]
pub use setup_repository::PostgresSetupRepository;
#[cfg(feature = "sqlite")]
pub use setup_repository::SqliteSetupRepository;
pub use setup_repository::{LatestReadingRecord, SetupFactsRecord, SetupRepository};
#[cfg(feature = "sqlite")]
pub use sqlite_projection::{
    ProjectionActivityState, ProjectionError, ProjectionInvalidationReason,
    ProjectionLocationPrecision, ProjectionReconciliationReport, ProjectionVisibility,
    SqliteProjectionCoordinator, SystemDiscoveryProjection, SystemProjectionEvent,
    append_projection_event,
};
#[cfg(feature = "sqlite")]
pub use sqlite_router::{
    RoutedSqliteSystem, SerializedSqliteWriter, SqliteCheckpointMode, SqliteCheckpointReport,
    SqliteRoutingError, SqliteSystemPoolConfig, SqliteSystemPoolRouter,
};
pub use summary_rebuild::{
    DailyAggregate, LifetimeAggregate, ModeledSummary, ModeledYieldAggregate, SummaryDay,
    SummaryPeriod, SummaryProjection,
};
#[cfg(feature = "postgres")]
pub use system_lifecycle_repository::PostgresSystemLifecycleRepository;
#[cfg(feature = "sqlite")]
pub use system_lifecycle_repository::SqliteSystemLifecycleRepository;
#[cfg(feature = "postgres")]
pub use telemetry_repository::PostgresTelemetryRepository;
#[cfg(feature = "sqlite")]
pub use telemetry_repository::SqliteTelemetryRepository;
pub use telemetry_repository::{
    CorrectionRecord, IdempotencyOutcome, IdempotencyRecord, LatestCounters,
    ObservationInsertOutcome, StoredMeasurements, StoredObservation, TelemetryRepository,
    TelemetryRepositoryError, TransactionalObservation,
};
#[cfg(feature = "postgres")]
pub use user_lifecycle_repository::PostgresUserLifecycleRepository;
#[cfg(feature = "sqlite")]
pub use user_lifecycle_repository::SqliteUserLifecycleRepository;
#[cfg(feature = "postgres")]
pub use yield_forecast_repository::PostgresYieldForecastInputRepository;
#[cfg(feature = "sqlite")]
pub use yield_forecast_repository::SqliteYieldForecastInputRepository;
pub use yield_forecast_repository::{
    ForecastRetentionClass, ForecastSettingsRecord, WeatherRunInsertOutcome, WeatherRunRecord,
    YieldForecastInputRepository, YieldForecastRepositoryError,
};
#[cfg(feature = "postgres")]
pub use yield_result_repository::PostgresYieldResultRepository;
#[cfg(feature = "sqlite")]
pub use yield_result_repository::SqliteYieldResultRepository;
pub use yield_result_repository::{
    StoredYieldResult, YieldCalculationRunRecord, YieldCalculationState, YieldInvalidationReason,
    YieldInvalidationRecord, YieldInvalidationState, YieldResultRepository,
    YieldResultRepositoryError,
};

/// Database topology selected for the current process.
#[derive(Clone)]
pub enum DatabaseTarget {
    /// Instance management database and directory of system databases.
    Sqlite {
        /// Instance-wide management database file.
        management_path: PathBuf,
        /// Directory holding one database per system.
        systems_dir: PathBuf,
    },
    /// Shared `PostgreSQL` database.
    Postgres {
        /// Secret connection URL. This value is deliberately omitted from `Debug` output.
        url: String,
    },
}

impl fmt::Debug for DatabaseTarget {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Sqlite {
                management_path,
                systems_dir,
            } => formatter
                .debug_struct("Sqlite")
                .field("management_path", management_path)
                .field("systems_dir", systems_dir)
                .finish(),
            Self::Postgres { .. } => formatter
                .debug_struct("Postgres")
                .field("url", &"[REDACTED]")
                .finish(),
        }
    }
}

/// Opens the configured database topology and executes a minimal query.
///
/// `SQLite` probes the management database and every currently provisioned account database.
/// `PostgreSQL` probes the shared database without logging its connection URL.
///
/// # Errors
///
/// Returns an error when the selected adapter is not compiled in, a database cannot be opened,
/// or the probe query fails.
pub async fn probe_database(target: &DatabaseTarget) -> Result<(), ProbeError> {
    match target {
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        } => probe_sqlite(management_path, systems_dir).await,
        DatabaseTarget::Postgres { url } => probe_postgres(url).await,
    }?;
    ensure_schema_compatible(target).await?;
    Ok(())
}

#[cfg(feature = "sqlite")]
async fn probe_sqlite(management_path: &PathBuf, systems_dir: &PathBuf) -> Result<(), ProbeError> {
    if let Some(parent) = management_path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    tokio::fs::create_dir_all(systems_dir).await?;

    probe_sqlite_file(management_path).await?;

    let mut system_paths = Vec::new();
    let mut entries = tokio::fs::read_dir(systems_dir).await?;
    while let Some(entry) = entries.next_entry().await? {
        if entry.file_type().await?.is_file() && migrations::is_sqlite_database(&entry.path()) {
            system_paths.push(entry.path());
        }
    }
    system_paths.sort();

    for system_path in system_paths {
        probe_sqlite_file(&system_path).await?;
    }

    Ok(())
}

#[cfg(not(feature = "sqlite"))]
async fn probe_sqlite(
    _management_path: &PathBuf,
    _systems_dir: &PathBuf,
) -> Result<(), ProbeError> {
    Err(ProbeError::AdapterDisabled("sqlite"))
}

#[cfg(feature = "sqlite")]
async fn probe_sqlite_file(path: &PathBuf) -> Result<(), ProbeError> {
    let options = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .foreign_keys(true)
        .journal_mode(SqliteJournalMode::Wal);
    let mut connection = SqliteConnection::connect_with(&options).await?;
    sqlx::query("SELECT 1").execute(&mut connection).await?;
    connection.close().await?;
    Ok(())
}

/// Result of checking every page of one `SQLite` database file.
#[derive(Clone, Debug, Eq, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SqliteFileIntegrity {
    /// File name beneath its directory, without the directory.
    pub file: String,
    /// Whether `PRAGMA integrity_check` reported `ok`.
    pub ok: bool,
    /// The first findings when the check failed.
    pub findings: Vec<String>,
}

/// Runs `PRAGMA integrity_check`, read-only, on the management database and
/// every system database. It reads every page, so it takes seconds per
/// gigabyte; `PostgreSQL` targets have no files to check and report none.
///
/// # Errors
///
/// Returns an error when a directory cannot be listed. A file that cannot be
/// opened or read is reported as failed instead.
#[cfg(feature = "sqlite")]
pub async fn check_sqlite_integrity(
    target: &DatabaseTarget,
) -> Result<Vec<SqliteFileIntegrity>, ProbeError> {
    let DatabaseTarget::Sqlite {
        management_path,
        systems_dir,
    } = target
    else {
        return Ok(Vec::new());
    };
    let mut paths = vec![management_path.clone()];
    let mut system_paths = Vec::new();
    if systems_dir.is_dir() {
        let mut entries = tokio::fs::read_dir(systems_dir).await?;
        while let Some(entry) = entries.next_entry().await? {
            if entry.file_type().await?.is_file() && migrations::is_sqlite_database(&entry.path()) {
                system_paths.push(entry.path());
            }
        }
    }
    system_paths.sort();
    paths.extend(system_paths);
    let mut results = Vec::with_capacity(paths.len());
    for path in paths {
        let file = path
            .file_name()
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned());
        let findings = match integrity_findings(&path).await {
            Ok(findings) => findings,
            Err(error) => vec![error.to_string()],
        };
        let ok = findings.len() == 1 && findings[0] == "ok";
        results.push(SqliteFileIntegrity {
            file,
            ok,
            findings: if ok { Vec::new() } else { findings },
        });
    }
    Ok(results)
}

/// Without the `SQLite` adapter there are no files to check.
///
/// # Errors
///
/// Never fails.
#[cfg(not(feature = "sqlite"))]
pub async fn check_sqlite_integrity(
    _target: &DatabaseTarget,
) -> Result<Vec<SqliteFileIntegrity>, ProbeError> {
    Ok(Vec::new())
}

#[cfg(feature = "sqlite")]
async fn integrity_findings(path: &std::path::Path) -> Result<Vec<String>, sqlx::Error> {
    let options = SqliteConnectOptions::new().filename(path).read_only(true);
    let mut connection = SqliteConnection::connect_with(&options).await?;
    let findings = sqlx::query_scalar("PRAGMA integrity_check(20)")
        .fetch_all(&mut connection)
        .await?;
    connection.close().await?;
    Ok(findings)
}

#[cfg(feature = "postgres")]
async fn probe_postgres(url: &str) -> Result<(), ProbeError> {
    let mut connection = PgConnection::connect(url).await?;
    sqlx::query("SELECT 1").execute(&mut connection).await?;
    connection.close().await?;
    Ok(())
}

#[cfg(not(feature = "postgres"))]
async fn probe_postgres(_url: &str) -> Result<(), ProbeError> {
    Err(ProbeError::AdapterDisabled("postgres"))
}

/// Storage startup probe failure.
#[derive(Debug, Error)]
pub enum ProbeError {
    /// Filesystem setup or discovery failed.
    #[error("database filesystem probe failed: {0}")]
    Io(#[from] std::io::Error),
    /// A database connection or query failed.
    #[error("database probe failed: {0}")]
    Sqlx(#[from] sqlx::Error),
    /// The database schema does not match the migrations embedded in this release.
    #[error(transparent)]
    Migration(#[from] MigrationError),
    /// The binary was compiled without the selected adapter.
    #[error("the {0} database adapter is not enabled in this build")]
    AdapterDisabled(&'static str),
}
