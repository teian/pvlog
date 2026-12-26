//! `PVLog` server, worker, and operator command entrypoint.

#![forbid(unsafe_code)]

use std::{io, path::PathBuf, sync::Arc, time::Duration};

use clap::{Parser, Subcommand};
use opentelemetry::trace::TracerProvider as _;
use opentelemetry_otlp::WithExportConfig as _;
use pvlog::SystemClock;
use pvlog::administration::ManagementAdministrationApi;
use pvlog::analytics::StorageAnalyticsApi;
use pvlog::api_keys::ManagementAccountApiKeyService;
use pvlog::authentication::{
    ManagementApiTokenRepository, ManagementAuditApi, ManagementConnectorApi,
    ManagementIdentityApi, ManagementRbacApi, ManagementReadiness, ManagementRequestAuthenticator,
    ManagementRequestAuthorizer, ManagementSessionBootstrap, session_digest_key,
};
use pvlog::channels::StorageChannelApi;
use pvlog::config::{ConfigError, DatabaseBackend, RuntimeConfig};
use pvlog::dashboard::StorageDashboardApi;
use pvlog::equipment::ManagementEquipmentApi;
use pvlog::forecasting::StorageForecastApi;
use pvlog::insights::StorageInsightApi;
use pvlog::inverters::ManagementInverterApi;
use pvlog::notifications::ManagementNotificationApi;
use pvlog::operator_bundle::{
    export_bundle, export_postgres_bundle, export_system_bundle, import_bundle, verify_bundle,
};
use pvlog::passkeys::ManagementPasskeyApi;
use pvlog::sharing::StorageSharingApi;
use pvlog::telemetry::StorageTelemetryApi;
use pvlog_application::{
    ApiTokenService, Argon2CredentialConfig, Argon2CredentialService, BrowserSessionPolicy,
    BrowserSessionRepository, BrowserSessionService, BrowserSessionUseCases, Clock,
    CommonPasswordHook, DiscardingRecoveryNotifier, EquipmentCatalog,
    ExternalIdentityLinkingRepository, ExternalIdentityLinkingService,
    ExternalIdentityLinkingUseCases, ExternalLoginPolicy, LocalCredentialRepository,
    LocalPasswordPolicy, LocalPasswordService, LocalPasswordUseCases, LocalUserPolicy,
    SystemLifecycleRepository, SystemLifecycleService, SystemLifecycleUseCases,
    UserLifecycleRepository, UserLifecycleService, UserLifecycleUseCases,
};
use pvlog_domain::{AccountId, JobId, SystemId, TimeRange, UtcTimestamp};
use pvlog_storage::{
    DatabaseMigrationStatus, DatabaseTarget, MigrationError, MigrationPlanItem,
    OperationalRepository, ProbeError, YieldInvalidationReason, YieldInvalidationRecord,
    YieldInvalidationState, YieldResultRepository, apply_migrations, migration_plan,
    migration_status, probe_database,
};
use secrecy::ExposeSecret as _;
use serde::Serialize;
use thiserror::Error;
use tracing_subscriber::{
    EnvFilter, Layer as _, layer::SubscriberExt as _, util::SubscriberInitExt as _,
};

#[derive(Debug, Parser)]
#[command(
    name = "pvlog",
    version,
    about = "Self-hosted photovoltaic data platform"
)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// Start the Axum HTTP server.
    Server,
    /// Start the background worker.
    Worker {
        /// Perform a single readiness cycle and exit.
        #[arg(long)]
        once: bool,
        /// Seconds to wait between worker cycles.
        #[arg(long, default_value_t = 30)]
        interval_seconds: u64,
    },
    /// Verify database reachability and schema compatibility without mutation.
    Doctor {
        /// Emit stable machine-readable JSON instead of text.
        #[arg(long)]
        json: bool,
        /// Also read every page of every `SQLite` database with
        /// `integrity_check`; takes seconds per gigabyte.
        #[arg(long)]
        integrity: bool,
    },
    /// Inspect or explicitly apply database schema migrations.
    Migrate {
        /// Emit stable machine-readable JSON instead of text.
        #[arg(long, global = true)]
        json: bool,
        #[command(subcommand)]
        action: MigrationCommand,
    },
    /// Export a versioned, checksummed operator bundle.
    Export {
        output: PathBuf,
        /// Restrict the bundle to one opaque system database filename.
        #[arg(long)]
        system_database: Option<String>,
        /// Package a consistent archive produced by the `PostgreSQL` backup hook.
        #[arg(long)]
        postgres_archive: Option<PathBuf>,
    },
    /// Validate and restore an operator bundle into an empty destination.
    Import {
        bundle: PathBuf,
        #[arg(long)]
        dry_run: bool,
    },
    /// Verify an operator bundle without restoring it.
    Verify { bundle: PathBuf },
    /// Plan, enqueue, inspect, cancel, or retry deterministic yield recalculation jobs.
    Forecast {
        #[command(subcommand)]
        action: ForecastCommand,
    },
}

#[derive(Debug, Subcommand)]
enum ForecastCommand {
    /// Recalculate one bounded system range.
    Recalculate {
        #[arg(long)]
        account_id: String,
        #[arg(long)]
        system_id: String,
        #[arg(long)]
        start_epoch_millis: i64,
        #[arg(long)]
        end_epoch_millis: i64,
        /// Print the deterministic plan without changing storage.
        #[arg(long)]
        dry_run: bool,
    },
    /// Report durable job progress.
    Progress {
        #[arg(long)]
        account_id: String,
        #[arg(long)]
        job_id: String,
    },
    /// Cancel a pending, retrying, leased, or failed job.
    Cancel {
        #[arg(long)]
        account_id: String,
        #[arg(long)]
        job_id: String,
    },
    /// Requeue a failed, dead-lettered, or cancelled job from attempt zero.
    Retry {
        #[arg(long)]
        account_id: String,
        #[arg(long)]
        job_id: String,
    },
}

#[derive(Debug, Subcommand)]
enum MigrationCommand {
    /// Report applied, pending, dirty, changed, and unknown migrations.
    Status,
    /// Show the ordered migrations that would be applied without changing a database.
    Plan,
    /// Acquire migration locks and apply every pending migration.
    Apply,
}

#[tokio::main]
async fn main() {
    if let Err(error) = try_main().await {
        eprintln!("Error: {error}");
        std::process::exit(1);
    }
}

async fn try_main() -> Result<(), StartupError> {
    let cli = Cli::parse();
    let config = RuntimeConfig::load()?;
    let target = database_target(&config);
    run_cli(cli, &config, &target).await
}

async fn run_cli(
    cli: Cli,
    config: &RuntimeConfig,
    target: &DatabaseTarget,
) -> Result<(), StartupError> {
    let telemetry = init_observability(config)?;
    pvlog_storage::SqliteSystemPoolRouter::configure_shared(
        pvlog_storage::SqliteSystemPoolConfig {
            cache_size_kib: config.database.sqlite.cache_size_mib.saturating_mul(1_024),
            ..pvlog_storage::SqliteSystemPoolConfig::default()
        },
    );

    let result = match cli.command {
        Command::Server => run_server(config, target).await,
        Command::Worker {
            once: true,
            interval_seconds: _,
        } => {
            pvlog_worker::run_once(target).await?;
            purge_quarantined_systems(target, quarantine_retention(config)).await;
            let management = compose_management_repository(target)?;
            run_aggregation_cycle(target, management.as_ref()).await;
            run_yield_cycle(target, management.as_ref(), working_retention(config)).await;
            Ok(())
        }
        Command::Worker {
            once: false,
            interval_seconds,
        } => {
            run_worker(
                target,
                interval_seconds,
                quarantine_retention(config),
                working_retention(config),
            )
            .await
        }
        Command::Doctor { json, integrity } => run_doctor(target, json, integrity).await,
        Command::Migrate { json, action } => {
            run_migration_command(target, &config.database.sqlite.accounts_dir, action, json).await
        }
        Command::Export {
            output,
            system_database,
            postgres_archive,
        } => {
            let manifest = if let Some(archive) = postgres_archive {
                export_postgres_bundle(target, &output, &archive)?
            } else if let Some(system_database) = system_database {
                export_system_bundle(target, &output, &system_database).await?
            } else {
                export_bundle(target, &output).await?
            };
            print_json(&manifest)
        }
        Command::Import { bundle, dry_run } => {
            print_json(&import_bundle(target, &bundle, dry_run)?)
        }
        Command::Verify { bundle } => print_json(&verify_bundle(&bundle)?),
        Command::Forecast { action } => run_forecast_command(target, action).await,
    };
    if let Some(providers) = telemetry {
        providers
            .traces
            .shutdown()
            .map_err(|error| StartupError::Telemetry(error.to_string()))?;
        providers
            .metrics
            .shutdown()
            .map_err(|error| StartupError::Telemetry(error.to_string()))?;
    }
    result
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ForecastOperationOutput {
    action: &'static str,
    account_id: String,
    job_id: Option<String>,
    state: String,
    start_epoch_millis: Option<i64>,
    end_epoch_millis: Option<i64>,
}

async fn run_forecast_command(
    target: &DatabaseTarget,
    action: ForecastCommand,
) -> Result<(), StartupError> {
    match action {
        ForecastCommand::Recalculate {
            account_id,
            system_id,
            start_epoch_millis,
            end_epoch_millis,
            dry_run,
        } => {
            let account_id = parse_account_id(&account_id)?;
            let system_id = parse_system_id(&system_id)?;
            let range = forecast_range(start_epoch_millis, end_epoch_millis)?;
            let invalidation_id = deterministic_invalidation_id(
                account_id,
                system_id,
                start_epoch_millis,
                end_epoch_millis,
            );
            if dry_run {
                return print_json(&ForecastOperationOutput {
                    action: "recalculate",
                    account_id: account_id.to_string(),
                    job_id: None,
                    state: format!("dry_run:{invalidation_id}"),
                    start_epoch_millis: Some(start_epoch_millis),
                    end_epoch_millis: Some(end_epoch_millis),
                });
            }
            let now = command_now()?;
            let operations = forecast_operations(target, account_id);
            let results = yield_results_repository(target, account_id, system_id).await?;
            let key = format!(
                "operator-recalculation:{system_id}:{start_epoch_millis}:{end_epoch_millis}"
            );
            results
                .insert_invalidation(&YieldInvalidationRecord {
                    id: invalidation_id,
                    system_id,
                    range,
                    reason: YieldInvalidationReason::ModelVersion,
                    state: YieldInvalidationState::Pending,
                    idempotency_key: key,
                    created_at: now,
                    completed_at: None,
                })
                .await
                .map_err(|error| StartupError::ForecastOperation(error.to_string()))?;
            let coordinator = pvlog_worker::YieldJobCoordinator::new(
                operations,
                pvlog_worker::YieldJobPolicy::default(),
            )
            .map_err(|error| StartupError::ForecastOperation(error.to_string()))?;
            let job_id = coordinator
                .enqueue_pending_rebuild(results.as_ref(), system_id, range, 1, now)
                .await
                .map_err(|error| StartupError::ForecastOperation(error.to_string()))?
                .ok_or_else(|| {
                    StartupError::ForecastOperation("recalculation was not enqueued".to_owned())
                })?;
            print_json(&ForecastOperationOutput {
                action: "recalculate",
                account_id: account_id.to_string(),
                job_id: Some(job_id.to_string()),
                state: "pending".to_owned(),
                start_epoch_millis: Some(start_epoch_millis),
                end_epoch_millis: Some(end_epoch_millis),
            })
        }
        ForecastCommand::Progress { account_id, job_id } => {
            let account_id = parse_account_id(&account_id)?;
            let job_id = parse_job_id(&job_id)?;
            let operations = forecast_operations(target, account_id);
            let job = operations
                .job(job_id)
                .await
                .map_err(|error| StartupError::ForecastOperation(error.to_string()))?
                .ok_or_else(|| StartupError::ForecastOperation("job was not found".to_owned()))?;
            print_json(&ForecastOperationOutput {
                action: "progress",
                account_id: account_id.to_string(),
                job_id: Some(job_id.to_string()),
                state: format!("{}:{}/{}", job.state, job.attempt_count, job.max_attempts),
                start_epoch_millis: None,
                end_epoch_millis: None,
            })
        }
        ForecastCommand::Cancel { account_id, job_id } => {
            mutate_forecast_job(target, &account_id, &job_id, false).await
        }
        ForecastCommand::Retry { account_id, job_id } => {
            mutate_forecast_job(target, &account_id, &job_id, true).await
        }
    }
}

async fn mutate_forecast_job(
    target: &DatabaseTarget,
    account_id: &str,
    job_id: &str,
    retry: bool,
) -> Result<(), StartupError> {
    let account_id = parse_account_id(account_id)?;
    let job_id = parse_job_id(job_id)?;
    let operations = forecast_operations(target, account_id);
    let changed = if retry {
        operations.requeue_job(job_id, command_now()?).await
    } else {
        operations.cancel_job(job_id, command_now()?).await
    }
    .map_err(|error| StartupError::ForecastOperation(error.to_string()))?;
    if !changed {
        return Err(StartupError::ForecastOperation(
            "job state does not allow this transition".to_owned(),
        ));
    }
    print_json(&ForecastOperationOutput {
        action: if retry { "retry" } else { "cancel" },
        account_id: account_id.to_string(),
        job_id: Some(job_id.to_string()),
        state: if retry { "pending" } else { "cancelled" }.to_owned(),
        start_epoch_millis: None,
        end_epoch_millis: None,
    })
}

/// Opens the account's job store.
fn forecast_operations(
    target: &DatabaseTarget,
    account_id: AccountId,
) -> Arc<dyn OperationalRepository> {
    match target {
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        } => Arc::new(pvlog_storage::SqliteOperationalRepository::new(
            management_path.clone(),
            systems_dir.clone(),
            account_id,
        )),
        DatabaseTarget::Postgres { url } => Arc::new(
            pvlog_storage::PostgresOperationalRepository::new(url.clone(), account_id),
        ),
    }
}

/// Opens the yield results of one system of the account.
async fn yield_results_repository(
    target: &DatabaseTarget,
    account_id: AccountId,
    system_id: SystemId,
) -> Result<Box<dyn YieldResultRepository>, StartupError> {
    match target {
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        } => {
            let system = pvlog_storage::SqliteSystemPoolRouter::shared(
                management_path.clone(),
                systems_dir.clone(),
            )
            .map_err(|error| StartupError::ForecastOperation(error.to_string()))?
            .route(system_id)
            .await
            .map_err(|error| StartupError::ForecastOperation(error.to_string()))?;
            if system.account_id() != account_id {
                return Err(StartupError::ForecastOperation(
                    "system belongs to another account".to_owned(),
                ));
            }
            Ok(Box::new(pvlog_storage::SqliteYieldResultRepository::new(
                system,
            )))
        }
        DatabaseTarget::Postgres { url } => Ok(Box::new(
            pvlog_storage::PostgresYieldResultRepository::new(url.clone(), account_id),
        )),
    }
}

fn forecast_range(start: i64, end: i64) -> Result<TimeRange, StartupError> {
    const MAXIMUM_RANGE_MILLIS: i64 = 366 * 86_400_000;
    if end <= start || end.saturating_sub(start) > MAXIMUM_RANGE_MILLIS {
        return Err(StartupError::ForecastOperation(
            "range must be non-empty and no longer than 366 days".to_owned(),
        ));
    }
    TimeRange::new(
        UtcTimestamp::from_epoch_millis(start)
            .map_err(|error| StartupError::ForecastOperation(error.to_string()))?,
        UtcTimestamp::from_epoch_millis(end)
            .map_err(|error| StartupError::ForecastOperation(error.to_string()))?,
    )
    .map_err(|error| StartupError::ForecastOperation(error.to_string()))
}

fn parse_account_id(value: &str) -> Result<AccountId, StartupError> {
    AccountId::from_uuid(parse_uuid(value)?)
        .map_err(|error| StartupError::ForecastOperation(error.to_string()))
}

fn parse_system_id(value: &str) -> Result<SystemId, StartupError> {
    SystemId::from_uuid(parse_uuid(value)?)
        .map_err(|error| StartupError::ForecastOperation(error.to_string()))
}

fn parse_job_id(value: &str) -> Result<JobId, StartupError> {
    JobId::from_uuid(parse_uuid(value)?)
        .map_err(|error| StartupError::ForecastOperation(error.to_string()))
}

fn parse_uuid(value: &str) -> Result<uuid::Uuid, StartupError> {
    uuid::Uuid::parse_str(value)
        .map_err(|_| StartupError::ForecastOperation("identifier is not a UUID".to_owned()))
}

fn deterministic_invalidation_id(
    account_id: AccountId,
    system_id: SystemId,
    start: i64,
    end: i64,
) -> uuid::Uuid {
    let mut hasher = blake3::Hasher::new();
    hasher.update(account_id.as_uuid().as_bytes());
    hasher.update(system_id.as_uuid().as_bytes());
    hasher.update(&start.to_be_bytes());
    hasher.update(&end.to_be_bytes());
    let mut bytes = [0_u8; 16];
    bytes.copy_from_slice(&hasher.finalize().as_bytes()[..16]);
    bytes[6] = (bytes[6] & 0x0f) | 0x70;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    uuid::Uuid::from_bytes(bytes)
}

fn command_now() -> Result<i64, StartupError> {
    i64::try_from(SystemClock.now().epoch_millis())
        .map_err(|_| StartupError::ForecastOperation("current time is out of range".to_owned()))
}

fn init_observability(
    config: &RuntimeConfig,
) -> Result<Option<ObservabilityProviders>, StartupError> {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    let format = match config.logging.resolved_format() {
        pvlog::config::LogFormat::Json => tracing_subscriber::fmt::layer()
            .json()
            .with_current_span(true)
            .with_span_list(true)
            .boxed(),
        pvlog::config::LogFormat::Text => tracing_subscriber::fmt::layer().compact().boxed(),
    };
    if config.telemetry.enabled {
        let endpoint = config
            .telemetry
            .otlp_endpoint
            .as_ref()
            .ok_or_else(|| StartupError::Telemetry("OTLP endpoint is required".to_owned()))?;
        let exporter = opentelemetry_otlp::SpanExporter::builder()
            .with_http()
            .with_endpoint(endpoint.as_str())
            .build()
            .map_err(|error| StartupError::Telemetry(error.to_string()))?;
        let provider = opentelemetry_sdk::trace::SdkTracerProvider::builder()
            .with_batch_exporter(exporter)
            .build();
        let tracer = provider.tracer("pvlog-server");
        let metric_exporter = opentelemetry_otlp::MetricExporter::builder()
            .with_http()
            .with_endpoint(endpoint.as_str())
            .build()
            .map_err(|error| StartupError::Telemetry(error.to_string()))?;
        let metrics = opentelemetry_sdk::metrics::SdkMeterProvider::builder()
            .with_periodic_exporter(metric_exporter)
            .build();
        opentelemetry::global::set_meter_provider(metrics.clone());
        tracing_subscriber::registry()
            .with(filter)
            .with(format)
            .with(tracing_opentelemetry::layer().with_tracer(tracer))
            .try_init()
            .map_err(|error| StartupError::Telemetry(error.to_string()))?;
        Ok(Some(ObservabilityProviders {
            traces: provider,
            metrics,
        }))
    } else {
        tracing_subscriber::registry()
            .with(filter)
            .with(format)
            .try_init()
            .map_err(|error| StartupError::Telemetry(error.to_string()))?;
        Ok(None)
    }
}

struct ObservabilityProviders {
    traces: opentelemetry_sdk::trace::SdkTracerProvider,
    metrics: opentelemetry_sdk::metrics::SdkMeterProvider,
}

async fn run_worker(
    target: &DatabaseTarget,
    interval_seconds: u64,
    quarantine_retention: Option<Duration>,
    working_retention: Duration,
) -> Result<(), StartupError> {
    let interval = Duration::from_secs(interval_seconds.max(1));
    let mut ticker = tokio::time::interval(interval);
    let management = compose_management_repository(target)?;
    reconcile_system_databases(target).await;
    tracing::info!(interval_seconds = interval.as_secs(), "worker started");

    // Listening once for the whole run keeps a signal that arrives during a
    // cycle; a listener made anew for each turn would miss it, and the worker
    // would go on after being asked to stop.
    let shutdown = tokio::signal::ctrl_c();
    tokio::pin!(shutdown);
    loop {
        tokio::select! {
            biased;
            _ = &mut shutdown => {
                tracing::info!("worker received shutdown signal");
                return Ok(());
            }
            _ = ticker.tick() => {
                if let Err(error) = pvlog_worker::run_once(target).await {
                    tracing::error!(%error, "worker readiness cycle failed");
                }
                purge_quarantined_systems(target, quarantine_retention).await;
                run_aggregation_cycle(target, management.as_ref()).await;
                run_yield_cycle(target, management.as_ref(), working_retention).await;
            }
        }
    }
}

/// Completes or rolls back system databases whose provisioning or deletion
/// stopped part way, logging rather than aborting the caller.
async fn reconcile_system_databases(target: &DatabaseTarget) {
    let DatabaseTarget::Sqlite {
        management_path,
        systems_dir,
    } = target
    else {
        return;
    };
    let provisioner =
        pvlog_storage::SqliteSystemProvisioner::new(management_path.clone(), systems_dir.clone());
    match provisioner.reconcile().await {
        Ok(report) => {
            for failure in &report.failures {
                tracing::warn!(%failure, "system database needs operator action");
            }
            tracing::info!(
                resumed = report.resumed_systems.len(),
                unavailable = report.unavailable_systems.len(),
                orphans = report.quarantined_orphans.len(),
                abandoned = report.abandoned_systems.len(),
                "system databases reconciled"
            );
        }
        Err(error) => tracing::error!(%error, "system database reconciliation failed"),
    }
}

/// How long unreferenced calculation runs and their results are kept.
fn working_retention(config: &RuntimeConfig) -> Duration {
    Duration::from_hours(u64::from(config.forecasting.working_retention_days) * 24)
}

/// How long a deleted system's database stays in quarantine; `None` keeps it.
fn quarantine_retention(config: &RuntimeConfig) -> Option<Duration> {
    match config.database.sqlite.quarantine_retention_hours {
        0 => None,
        hours => Some(Duration::from_hours(u64::from(hours))),
    }
}

/// Deletes the quarantined databases of deleted systems whose retention has
/// passed, logging rather than aborting the worker.
async fn purge_quarantined_systems(target: &DatabaseTarget, retention: Option<Duration>) {
    let (
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        },
        Some(retention),
    ) = (target, retention)
    else {
        return;
    };
    let provisioner =
        pvlog_storage::SqliteSystemProvisioner::new(management_path.clone(), systems_dir.clone());
    match provisioner.purge_quarantine(retention).await {
        Ok(report) => {
            for system in &report.purged_systems {
                tracing::info!(%system, "quarantined system database deleted");
            }
            for failure in &report.failures {
                tracing::warn!(%failure, "quarantined system database could not be deleted");
            }
        }
        Err(error) => tracing::error!(%error, "quarantine purge failed"),
    }
}

/// Models pending weather runs, logging rather than aborting the worker.
async fn run_yield_cycle(
    target: &DatabaseTarget,
    management: &dyn pvlog_storage::ManagementRepository,
    working_retention: Duration,
) {
    match pvlog::yield_cycle::run_cycle(target, management, working_retention).await {
        Ok(report)
            if report.runs_calculated > 0
                || report.calculation_runs_purged > 0
                || report.weather_runs_purged > 0 =>
        {
            tracing::info!(
                runs = report.runs_calculated,
                intervals = report.intervals_written,
                calculation_runs_purged = report.calculation_runs_purged,
                weather_runs_purged = report.weather_runs_purged,
                "yield calculation cycle completed"
            );
        }
        Ok(_) => tracing::debug!("yield calculation cycle found no pending weather runs"),
        Err(error) => tracing::error!(%error, "yield calculation cycle failed"),
    }
}

/// Rebuilds stale telemetry aggregates, logging rather than aborting the worker.
async fn run_aggregation_cycle(
    target: &DatabaseTarget,
    management: &dyn pvlog_storage::ManagementRepository,
) {
    match pvlog::aggregation::run_cycle(target, management).await {
        Ok(report) if report.systems_rebuilt > 0 || report.channel_rollups_written > 0 => {
            tracing::info!(
                systems = report.systems_rebuilt,
                rollups = report.rollups_written,
                daily_summaries = report.daily_summaries_written,
                channel_rollups = report.channel_rollups_written,
                "aggregation cycle completed"
            );
        }
        Ok(_) => tracing::debug!("aggregation cycle found no pending observations"),
        Err(error) => tracing::error!(%error, "aggregation cycle failed"),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DoctorReport {
    database_ready: bool,
    schema_compatible: bool,
    migrations: Vec<DatabaseMigrationStatus>,
    #[serde(skip_serializing_if = "Option::is_none")]
    integrity: Option<Vec<pvlog_storage::SqliteFileIntegrity>>,
}

async fn run_doctor(
    target: &DatabaseTarget,
    json: bool,
    integrity: bool,
) -> Result<(), StartupError> {
    probe_database(target).await?;
    let migrations = migration_status(target).await?;
    let integrity = if integrity {
        Some(pvlog_storage::check_sqlite_integrity(target).await?)
    } else {
        None
    };
    let report = DoctorReport {
        database_ready: true,
        schema_compatible: migrations.iter().all(|status| status.compatible),
        migrations,
        integrity,
    };
    if json {
        print_json(&report)?;
    } else {
        println!("database_ready={}", report.database_ready);
        println!("schema_compatible={}", report.schema_compatible);
        for file in report.integrity.iter().flatten() {
            if file.ok {
                println!("integrity {}=ok", file.file);
            } else {
                println!(
                    "integrity {}=failed: {}",
                    file.file,
                    file.findings.join("; ")
                );
            }
        }
        print_statuses(&report.migrations, false)?;
    }
    if !report.schema_compatible {
        return Err(StartupError::IncompatibleSchema(
            pvlog::migration_cli::incompatible_details(&report.migrations),
        ));
    }
    if report.integrity.iter().flatten().any(|file| !file.ok) {
        return Err(StartupError::IntegrityCheckFailed);
    }
    Ok(())
}

async fn run_migration_command(
    target: &DatabaseTarget,
    legacy_accounts_dir: &std::path::Path,
    action: MigrationCommand,
    json: bool,
) -> Result<(), StartupError> {
    match action {
        MigrationCommand::Status => {
            let statuses = migration_status(target).await?;
            print_statuses(&statuses, json)?;
            if !json && statuses.iter().any(|status| !status.compatible) {
                let details = pvlog::migration_cli::incompatible_details(&statuses);
                println!();
                println!("{}", details.advice());
            }
        }
        MigrationCommand::Plan => {
            let plan = migration_plan(target).await?;
            print_plan(&plan, json)?;
        }
        MigrationCommand::Apply => {
            apply_migrations(target).await?;
            // A legacy installation keeps one database per account; it is
            // split into one per system once management is migrated.
            let split = pvlog_storage::split_legacy_databases(target, legacy_accounts_dir).await?;
            print_split_report(&split);
            reconcile_system_databases(target).await;
            let statuses = migration_status(target).await?;
            print_statuses(&statuses, json)?;
            if !json && statuses.iter().any(|status| !status.compatible) {
                let details = pvlog::migration_cli::incompatible_details(&statuses);
                eprintln!("{}", details.advice());
            }
            if !split.failures.is_empty() {
                return Err(StartupError::Migration(
                    pvlog_storage::MigrationError::LegacySplit(split.failures.join("; ")),
                ));
            }
        }
    }
    Ok(())
}

/// Reports the split of legacy account databases on standard error, so the
/// status output keeps its shape.
fn print_split_report(report: &pvlog_storage::LegacySplitReport) {
    for account in &report.accounts_split {
        eprintln!("legacy account database {account} split and moved to quarantine");
    }
    for system in &report.systems_split {
        eprintln!("system {system} received its own database");
    }
    for failure in &report.failures {
        eprintln!("legacy account database not split: {failure}");
    }
}

fn print_statuses(statuses: &[DatabaseMigrationStatus], json: bool) -> Result<(), StartupError> {
    if json {
        print_json(statuses)?;
        return Ok(());
    }
    for status in statuses {
        println!(
            "{} kind={:?} current={} target={} compatible={}",
            status.database,
            status.kind,
            display_version(status.current_version),
            display_version(status.target_version),
            status.compatible
        );
        for migration in &status.migrations {
            println!(
                "  {:04} {:?} {} {}",
                migration.version, migration.state, migration.checksum, migration.description
            );
        }
    }
    Ok(())
}

fn print_plan(plan: &[MigrationPlanItem], json: bool) -> Result<(), StartupError> {
    if json {
        print_json(plan)?;
        return Ok(());
    }
    if plan.is_empty() {
        println!("no pending migrations");
    } else {
        for migration in plan {
            println!(
                "{} {:04} {} {}",
                migration.database, migration.version, migration.checksum, migration.description
            );
        }
    }
    Ok(())
}

fn print_json<T>(value: &T) -> Result<(), StartupError>
where
    T: Serialize + ?Sized,
{
    println!("{}", serde_json::to_string_pretty(value)?);
    Ok(())
}

fn display_version(version: Option<i64>) -> String {
    version.map_or_else(|| "none".to_owned(), |version| version.to_string())
}

fn database_target(config: &RuntimeConfig) -> DatabaseTarget {
    match config.database.backend {
        DatabaseBackend::Sqlite => DatabaseTarget::Sqlite {
            management_path: config.database.sqlite.management_path.clone(),
            systems_dir: config.database.sqlite.systems_dir.clone(),
        },
        DatabaseBackend::Postgres => DatabaseTarget::Postgres {
            url: config.database.postgres.url.expose_secret().to_owned(),
        },
    }
}

#[allow(clippy::too_many_lines)]
async fn run_server(config: &RuntimeConfig, target: &DatabaseTarget) -> Result<(), StartupError> {
    probe_database(target).await?;
    let equipment_catalog = Arc::new(EquipmentCatalog::bundled()?);
    let user_lifecycle = compose_user_lifecycle(config, target)?;
    let local_password = compose_local_password(config, target)?;
    let request_authenticator = compose_request_authenticator(config, target)?;
    let request_authorizer = compose_request_authorizer(target)?;
    let account_api_keys = compose_account_api_keys(config, target)?;
    let system_lifecycle = compose_system_lifecycle(target)?;
    let browser_sessions = compose_browser_sessions(config, target)?;
    let passkey_api = Arc::new(
        ManagementPasskeyApi::new(target, &config.http.public_base_url)
            .map_err(|_| StartupError::Passkeys)?,
    );
    let session_bootstrap = Arc::new(ManagementSessionBootstrap::new(
        compose_management_repository(target)?,
        compose_rbac_repository(target)?,
        Arc::new(SystemClock),
    ));
    let audit_api = Arc::new(ManagementAuditApi::new(compose_management_repository(
        target,
    )?));
    let rbac_api = compose_rbac_api(target)?;
    let identity_api = compose_identity_api(target)?;
    let connector_api = Arc::new(ManagementConnectorApi::new(&config.auth.connectors));
    let inverter_api = Arc::new(ManagementInverterApi::new(
        target.clone(),
        equipment_catalog.clone(),
    ));
    let equipment_api = Arc::new(ManagementEquipmentApi::new(target.clone()));
    let readiness = Arc::new(ManagementReadiness::new(target.clone()));
    let administration = Arc::new(ManagementAdministrationApi::new(
        compose_administration_repository(target)?,
        target.clone(),
    ));
    let notifications = Arc::new(ManagementNotificationApi::new(
        target.clone(),
        *blake3::hash(
            config
                .security
                .credential_encryption_key
                .expose_secret()
                .as_bytes(),
        )
        .as_bytes(),
    ));
    let reporting = Arc::new(pvlog::reporting::StorageReportingApi::new(target.clone()));
    let analytics = Arc::new(StorageAnalyticsApi::new(
        target.clone(),
        compose_management_repository(target)?,
        Arc::new(SystemClock),
    ));
    let dashboard = Arc::new(StorageDashboardApi::new(
        target.clone(),
        compose_management_repository(target)?,
        Arc::new(SystemClock),
    ));
    let channels = Arc::new(StorageChannelApi::new(
        target.clone(),
        compose_management_repository(target)?,
        Arc::new(SystemClock),
    ));
    let device_schemas = Arc::new(pvlog::device_schemas::StorageDeviceSchemaApi::new(
        target.clone(),
        compose_management_repository(target)?,
        Arc::new(SystemClock),
    ));
    let insights = Arc::new(StorageInsightApi::new(
        target.clone(),
        compose_management_repository(target)?,
        Arc::new(SystemClock),
    ));
    let sharing = Arc::new(StorageSharingApi::new(
        target.clone(),
        Arc::new(SystemClock),
    ));
    let forecasting = Arc::new(StorageForecastApi::new(
        target.clone(),
        compose_management_repository(target)?,
        Arc::new(SystemClock),
        i64::from(config.forecasting.maximum_stale_age_seconds).saturating_mul(1_000),
    ));
    let telemetry = Arc::new(StorageTelemetryApi::new(
        target.clone(),
        compose_management_repository(target)?,
        Arc::new(SystemClock),
    ));
    let geocoding = Arc::new(
        pvlog::geocoding::PhotonGeocodingApi::new(config.geocoding.endpoint.clone())
            .map_err(|_| StartupError::Geocoding)?,
    );
    let listener = tokio::net::TcpListener::bind(config.http.bind).await?;
    tracing::info!(address = %listener.local_addr()?, database = ?target, "server listening");
    let passkey_sessions = browser_sessions.clone();
    let passkey_bootstrap: Arc<dyn pvlog_api::SessionBootstrapUseCases> = session_bootstrap.clone();
    let api_router = pvlog_api::with_request_authentication(
        pvlog_api::router(env!("CARGO_PKG_VERSION"))
            .merge(pvlog_api::readiness_router(readiness))
            .merge(pvlog_api::user_lifecycle_router(
                user_lifecycle,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::local_password_router(
                local_password,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::systems_router_with_equipment(
                system_lifecycle,
                request_authorizer.clone(),
                inverter_api.clone(),
            ))
            .merge(pvlog_api::account_api_keys_router(
                account_api_keys,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::sessions_router(
                compose_local_password(config, target)?,
                browser_sessions,
                session_bootstrap,
            ))
            .merge(pvlog_api::passkeys_router(
                passkey_api,
                passkey_sessions,
                passkey_bootstrap,
            ))
            .merge(pvlog_api::audit_router(
                audit_api,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::rbac_router(rbac_api, request_authorizer.clone()))
            .merge(pvlog_api::identities_router(identity_api))
            .merge(pvlog_api::connectors_router(
                connector_api,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::inverters_router(
                inverter_api,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::equipment_router(
                equipment_api,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::equipment_catalog_router(equipment_catalog))
            .merge(pvlog_api::geocoding_router(geocoding))
            .merge(pvlog_api::administration_router(
                administration,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::authorized_notifications_router(
                notifications,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::reporting_router(
                reporting,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::analytics_router(
                analytics,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::telemetry_router(
                telemetry,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::data_sources_router(
                compose_data_sources(config, target)?,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::daily_summaries_router(
                Arc::new(pvlog::daily_summaries::StorageDailySummaryApi::new(
                    target.clone(),
                    Arc::new(SystemClock),
                )),
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::channels_router(
                channels,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::device_schemas_router(
                device_schemas,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::ingest_router(
                Arc::new(pvlog::ingest::StorageIngestApi::new(
                    target.clone(),
                    compose_management_repository(target)?,
                    Arc::new(SystemClock),
                )),
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::history_imports_router(
                Arc::new(pvlog::history_imports::StorageHistoryImportApi::new(
                    target.clone(),
                    compose_management_repository(target)?,
                    Arc::new(SystemClock),
                )),
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::device_events_router(
                Arc::new(pvlog::device_events::StorageDeviceEventApi::new(
                    target.clone(),
                    compose_management_repository(target)?,
                    Arc::new(SystemClock),
                )),
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::discovery_router(
                Arc::new(pvlog::discovery::StorageDiscoveryApi::new(
                    target.clone(),
                    compose_management_repository(target)?,
                    Arc::new(SystemClock),
                )),
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::insights_router(
                insights,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::sharing_router(
                sharing,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::setup_router(
                Arc::new(pvlog::setup::StorageSetupApi::new(
                    target.clone(),
                    forecasting.clone(),
                    Arc::new(SystemClock),
                )),
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::forecasting_router(
                forecasting,
                request_authorizer.clone(),
            ))
            .merge(pvlog_api::dashboard_router(dashboard)),
        request_authenticator,
    );
    let router = api_router.merge(pvlog::embedded_ui::router(
        env!("CARGO_PKG_VERSION"),
        config.telemetry.enabled,
        config
            .telemetry
            .otlp_endpoint
            .as_ref()
            .map(ToString::to_string),
    ));
    axum::serve(listener, router).await?;
    Ok(())
}

#[allow(clippy::unnecessary_wraps)]
fn compose_administration_repository(
    target: &DatabaseTarget,
) -> Result<Arc<dyn pvlog_storage::AdministrationRepository>, StartupError> {
    match target {
        DatabaseTarget::Sqlite {
            management_path, ..
        } => {
            #[cfg(feature = "sqlite")]
            {
                Ok(Arc::new(
                    pvlog_storage::SqliteAdministrationRepository::new(management_path.clone()),
                ))
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = management_path;
                Err(StartupError::AdapterDisabled("sqlite"))
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Ok(Arc::new(
                    pvlog_storage::PostgresAdministrationRepository::new(url.clone()),
                ))
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = url;
                Err(StartupError::AdapterDisabled("postgres"))
            }
        }
    }
}

#[allow(clippy::unnecessary_wraps)]
fn compose_identity_api(
    target: &DatabaseTarget,
) -> Result<Arc<dyn pvlog_api::IdentityApiUseCases>, StartupError> {
    let repository: Arc<dyn ExternalIdentityLinkingRepository> = match target {
        DatabaseTarget::Sqlite {
            management_path, ..
        } => {
            #[cfg(feature = "sqlite")]
            {
                Arc::new(pvlog_storage::SqliteExternalIdentityRepository::new(
                    management_path.clone(),
                ))
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = management_path;
                return Err(StartupError::AdapterDisabled("sqlite"));
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Arc::new(pvlog_storage::PostgresExternalIdentityRepository::new(
                    url.clone(),
                ))
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = url;
                return Err(StartupError::AdapterDisabled("postgres"));
            }
        }
    };
    let service: Arc<dyn ExternalIdentityLinkingUseCases> =
        Arc::new(ExternalIdentityLinkingService::new(
            repository,
            Arc::new(SystemClock),
            ExternalLoginPolicy::default(),
        ));
    Ok(Arc::new(ManagementIdentityApi::new(service)))
}

#[allow(clippy::unnecessary_wraps)]
fn compose_rbac_api(
    target: &DatabaseTarget,
) -> Result<Arc<dyn pvlog_api::RbacApiUseCases>, StartupError> {
    Ok(Arc::new(ManagementRbacApi::new(
        compose_rbac_repository(target)?,
        Arc::new(SystemClock),
    )))
}

#[allow(clippy::unnecessary_wraps)]
fn compose_rbac_repository(
    target: &DatabaseTarget,
) -> Result<Arc<dyn pvlog_application::RbacRepository>, StartupError> {
    let repository: Arc<dyn pvlog_application::RbacRepository> = match target {
        DatabaseTarget::Sqlite {
            management_path, ..
        } => {
            #[cfg(feature = "sqlite")]
            {
                Arc::new(pvlog_storage::SqliteRbacRepository::new(
                    management_path.clone(),
                ))
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = management_path;
                return Err(StartupError::AdapterDisabled("sqlite"));
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Arc::new(pvlog_storage::PostgresRbacRepository::new(url.clone()))
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = url;
                return Err(StartupError::AdapterDisabled("postgres"));
            }
        }
    };
    Ok(repository)
}

#[allow(clippy::unnecessary_wraps)]
fn compose_browser_sessions(
    config: &RuntimeConfig,
    target: &DatabaseTarget,
) -> Result<Arc<dyn BrowserSessionUseCases>, StartupError> {
    let repository: Arc<dyn BrowserSessionRepository> = match target {
        DatabaseTarget::Sqlite {
            management_path, ..
        } => {
            #[cfg(feature = "sqlite")]
            {
                Arc::new(pvlog_storage::SqliteManagementRepository::new(
                    management_path.clone(),
                ))
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = management_path;
                return Err(StartupError::AdapterDisabled("sqlite"));
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Arc::new(pvlog_storage::PostgresManagementRepository::new(
                    url.clone(),
                ))
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = url;
                return Err(StartupError::AdapterDisabled("postgres"));
            }
        }
    };
    Ok(Arc::new(BrowserSessionService::new(
        repository,
        Arc::new(SystemClock),
        session_digest_key(&config.security.session_secret),
        BrowserSessionPolicy {
            idle_lifetime_seconds: 7 * 24 * 60 * 60,
            absolute_lifetime_seconds: 7 * 24 * 60 * 60,
            max_concurrent_sessions: 8,
            secure_cookies: config.http.secure_cookies,
        },
    )))
}

#[allow(clippy::unnecessary_wraps)]
fn compose_request_authenticator(
    config: &RuntimeConfig,
    target: &DatabaseTarget,
) -> Result<Arc<dyn pvlog_api::RequestAuthenticator>, StartupError> {
    let repository = compose_management_repository(target)?;
    let clock: Arc<dyn Clock> = Arc::new(SystemClock);
    Ok(Arc::new(ManagementRequestAuthenticator::new(
        repository,
        clock,
        &config.security.session_secret,
    )))
}

#[allow(clippy::unnecessary_wraps)]
fn compose_account_api_keys(
    config: &RuntimeConfig,
    target: &DatabaseTarget,
) -> Result<Arc<dyn pvlog_api::AccountApiKeyUseCases>, StartupError> {
    let repository = compose_management_repository(target)?;
    let clock: Arc<dyn Clock> = Arc::new(SystemClock);
    let token_repository = Arc::new(ManagementApiTokenRepository::new(repository.clone()));
    let service = ApiTokenService::new(
        token_repository,
        clock.clone(),
        session_digest_key(&config.security.session_secret),
    );
    Ok(Arc::new(ManagementAccountApiKeyService::new(
        service, repository, clock,
    )))
}

/// Composes data source management with its own upload credential issuer.
fn compose_data_sources(
    config: &RuntimeConfig,
    target: &DatabaseTarget,
) -> Result<Arc<dyn pvlog_api::DataSourceApiUseCases>, StartupError> {
    let repository = compose_management_repository(target)?;
    let clock: Arc<dyn Clock> = Arc::new(SystemClock);
    let tokens = ApiTokenService::new(
        Arc::new(ManagementApiTokenRepository::new(repository.clone())),
        clock.clone(),
        session_digest_key(&config.security.session_secret),
    );
    Ok(Arc::new(pvlog::data_sources::StorageDataSourceApi::new(
        target.clone(),
        tokens,
        repository,
        clock,
        config.http.public_base_url.as_str(),
    )))
}

#[allow(clippy::unnecessary_wraps)]
fn compose_request_authorizer(
    target: &DatabaseTarget,
) -> Result<Arc<dyn pvlog_api::ModernRequestAuthorizer>, StartupError> {
    Ok(Arc::new(ManagementRequestAuthorizer::new(
        compose_management_repository(target)?,
        Arc::new(SystemClock),
    )))
}

#[allow(clippy::unnecessary_wraps)]
fn compose_system_lifecycle(
    target: &DatabaseTarget,
) -> Result<Arc<dyn SystemLifecycleUseCases>, StartupError> {
    let management = compose_management_repository(target)?;
    let rbac = compose_rbac_repository(target)?;
    let repository: Arc<dyn SystemLifecycleRepository> = match target {
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        } => {
            #[cfg(feature = "sqlite")]
            {
                let router = pvlog_storage::SqliteSystemPoolRouter::shared(
                    management_path.clone(),
                    systems_dir.clone(),
                )
                .map_err(|_| StartupError::SystemLifecycleRouting)?;
                Arc::new(pvlog_storage::SqliteSystemLifecycleRepository::new(
                    router, management,
                ))
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = (management_path, systems_dir);
                return Err(StartupError::AdapterDisabled("sqlite"));
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Arc::new(pvlog_storage::PostgresSystemLifecycleRepository::new(
                    url.clone(),
                    management,
                ))
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = url;
                return Err(StartupError::AdapterDisabled("postgres"));
            }
        }
    };
    Ok(Arc::new(SystemLifecycleService::new(
        repository,
        rbac,
        Arc::new(SystemClock),
    )))
}

#[allow(clippy::unnecessary_wraps)]
fn compose_management_repository(
    target: &DatabaseTarget,
) -> Result<Arc<dyn pvlog_storage::ManagementRepository>, StartupError> {
    match target {
        DatabaseTarget::Sqlite {
            management_path, ..
        } => {
            #[cfg(feature = "sqlite")]
            {
                Ok(Arc::new(pvlog_storage::SqliteManagementRepository::new(
                    management_path.clone(),
                )))
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = management_path;
                Err(StartupError::AdapterDisabled("sqlite"))
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Ok(Arc::new(pvlog_storage::PostgresManagementRepository::new(
                    url.clone(),
                )))
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = url;
                Err(StartupError::AdapterDisabled("postgres"))
            }
        }
    }
}

#[allow(clippy::unnecessary_wraps)]
fn compose_user_lifecycle(
    config: &RuntimeConfig,
    target: &DatabaseTarget,
) -> Result<Arc<dyn UserLifecycleUseCases>, StartupError> {
    let repository: Arc<dyn UserLifecycleRepository> = match target {
        DatabaseTarget::Sqlite {
            management_path, ..
        } => {
            #[cfg(feature = "sqlite")]
            {
                Arc::new(pvlog_storage::SqliteUserLifecycleRepository::new(
                    management_path.clone(),
                ))
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = management_path;
                return Err(StartupError::AdapterDisabled("sqlite"));
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Arc::new(pvlog_storage::PostgresUserLifecycleRepository::new(
                    url.clone(),
                ))
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = url;
                return Err(StartupError::AdapterDisabled("postgres"));
            }
        }
    };
    Ok(Arc::new(UserLifecycleService::new(
        repository,
        Arc::new(argon2_credentials(config)),
        Arc::new(SystemClock),
        LocalUserPolicy {
            allow_self_registration: config.auth.local.allow_self_registration,
            require_verified_email: config.auth.local.require_verified_email,
            invitation_lifetime_seconds: 86_400,
            password_minimum_length: config.auth.local.password_minimum_length,
            password_maximum_length: config.auth.local.password_maximum_length,
        },
    )))
}

#[allow(clippy::unnecessary_wraps)]
fn compose_local_password(
    config: &RuntimeConfig,
    target: &DatabaseTarget,
) -> Result<Arc<dyn LocalPasswordUseCases>, StartupError> {
    let repository: Arc<dyn LocalCredentialRepository> = match target {
        DatabaseTarget::Sqlite {
            management_path, ..
        } => {
            #[cfg(feature = "sqlite")]
            {
                Arc::new(pvlog_storage::SqliteUserLifecycleRepository::new(
                    management_path.clone(),
                ))
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = management_path;
                return Err(StartupError::AdapterDisabled("sqlite"));
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Arc::new(pvlog_storage::PostgresUserLifecycleRepository::new(
                    url.clone(),
                ))
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = url;
                return Err(StartupError::AdapterDisabled("postgres"));
            }
        }
    };
    Ok(Arc::new(LocalPasswordService::new(
        repository,
        Arc::new(argon2_credentials(config)),
        Arc::new(SystemClock),
        Arc::new(CommonPasswordHook::default()),
        Arc::new(DiscardingRecoveryNotifier),
        LocalPasswordPolicy {
            minimum_length: config.auth.local.password_minimum_length,
            maximum_length: config.auth.local.password_maximum_length,
            maximum_failed_attempts: config.auth.local.maximum_failed_attempts,
            lockout_seconds: config.auth.local.lockout_seconds,
            recovery_lifetime_seconds: config.auth.local.recovery_lifetime_seconds,
        },
    )))
}

fn argon2_credentials(config: &RuntimeConfig) -> Argon2CredentialService {
    Argon2CredentialService::new(
        Argon2CredentialConfig {
            memory_kib: config.auth.local.argon2_memory_kib,
            time_cost: config.auth.local.argon2_time_cost,
            parallelism: config.auth.local.argon2_parallelism,
        },
        &config.security.session_secret,
    )
}

#[derive(Debug, Error)]
enum StartupError {
    #[error(transparent)]
    Config(#[from] ConfigError),
    #[error(transparent)]
    Storage(#[from] ProbeError),
    #[error(transparent)]
    Migration(#[from] MigrationError),
    #[error(transparent)]
    Bundle(#[from] pvlog::operator_bundle::BundleError),
    #[error(transparent)]
    EquipmentCatalog(#[from] pvlog_application::EquipmentCatalogError),
    #[error("failed to initialize geocoding client")]
    Geocoding,
    #[error("telemetry initialization failed: {0}")]
    Telemetry(String),
    #[error("failed to serialize command output: {0}")]
    Json(#[from] serde_json::Error),
    #[error("{0}")]
    IncompatibleSchema(pvlog_storage::IncompatibleSchemaDetails),
    #[error("a database failed its integrity check")]
    IntegrityCheckFailed,
    #[error("failed to initialize account lifecycle routing")]
    SystemLifecycleRouting,
    #[error("failed to initialize passkey authentication")]
    Passkeys,
    #[error("forecast operation failed: {0}")]
    ForecastOperation(String),
    #[allow(dead_code)]
    #[error("the {0} database adapter is not enabled in this build")]
    AdapterDisabled(&'static str),
    #[error("HTTP server failed: {0}")]
    Io(#[from] io::Error),
}
