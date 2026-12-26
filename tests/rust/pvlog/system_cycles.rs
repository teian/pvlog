//! Account-wide flows over the separate database files of several systems.

use std::{
    collections::{BTreeMap, BTreeSet},
    error::Error,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use pvlog::{notifications::ManagementNotificationApi, telemetry::StorageTelemetryApi};
use pvlog_api::{NotificationApiError, NotificationApiUseCases as _};
use pvlog_application::{
    Clock, EnergyInput, EnergyUnit, ModernTelemetryUseCases as _, NormalizeObservation,
    ObservationSupplements,
};
use pvlog_domain::{
    AccountId, AlertRuleId, BatteryFlowState, EquipmentValueProvenance, EstimateRange,
    ForecastSettingsId, GeographicPoint, InverterId, IrradiancePoint, MembershipId,
    NormalizedWeatherPoint, NormalizedWeatherRun, ObservationSource, ObservationSourceKind,
    ProviderId, QualityFlags, SpatialCoverage, StringId, SystemId, TimeRange, UserId, UtcTimestamp,
    WattsPerSquareMetre, WeatherDataKind, WeatherDataProvenance, WeatherDataRunId,
    WebhookSubscriptionId,
};
use pvlog_storage::{
    AccountConfigurationRepository as _, AccountRecord, DatabaseTarget, ForecastRetentionClass,
    ForecastSettingsRecord, InverterRecord, ManagementRepository, MembershipRecord,
    OperationalRepository as _, ProviderRecord, PvStringRecord,
    SqliteAccountConfigurationRepository, SqliteManagementRepository, SqliteOperationalRepository,
    SqliteSystemPoolConfig, SqliteSystemPoolRouter, SqliteSystemProvisioner,
    SqliteYieldForecastInputRepository, SystemConfigurationRecord, SystemRegistryRecord,
    UserRecord, WeatherRunRecord, WebhookSubscriptionRecord, YieldForecastInputRepository as _,
    apply_migrations,
};
use serde_json::json;
use sqlx::{Connection as _, SqliteConnection, sqlite::SqliteConnectOptions};
use tempfile::TempDir;
use url::Url;

const START: i64 = 1_800_000_000_000;
const STEP: i64 = 300_000;
const HOUR: i64 = 3_600_000;

/// One account with three systems, each in its own database file.
struct Fixture {
    target: DatabaseTarget,
    management_path: PathBuf,
    systems_dir: PathBuf,
    management: Arc<dyn ManagementRepository>,
    router: SqliteSystemPoolRouter,
    account_id: AccountId,
    systems: Vec<SystemId>,
    _directory: TempDir,
}

impl Fixture {
    async fn new() -> Result<Self, Box<dyn Error>> {
        let directory = TempDir::new()?;
        let management_path = directory.path().join("management.sqlite3");
        let systems_dir = directory.path().join("systems");
        let target = DatabaseTarget::Sqlite {
            management_path: management_path.clone(),
            systems_dir: systems_dir.clone(),
        };
        apply_migrations(&target).await?;
        let management: Arc<dyn ManagementRepository> =
            Arc::new(SqliteManagementRepository::new(management_path.clone()));
        let account_id = seed_account(management.as_ref()).await?;
        let router = SqliteSystemPoolRouter::new(
            management_path.clone(),
            systems_dir.clone(),
            SqliteSystemPoolConfig::default(),
        )?;
        let mut systems = Vec::new();
        for _ in 0..3 {
            let system_id = SystemId::new();
            SqliteSystemProvisioner::new(management_path.clone(), systems_dir.clone())
                .provision(system_id, account_id)
                .await?;
            SqliteAccountConfigurationRepository::new(router.route(system_id).await?)
                .save_system(&system(system_id))
                .await?;
            management
                .save_system_registry(&SystemRegistryRecord {
                    system_id,
                    account_id,
                    created_at: START,
                    updated_at: START,
                })
                .await?;
            systems.push(system_id);
        }
        Ok(Self {
            target,
            management_path,
            systems_dir,
            management,
            router,
            account_id,
            systems,
            _directory: directory,
        })
    }

    /// Marks a system's database unavailable, so it cannot be routed.
    async fn make_unavailable(&self, system_id: SystemId) -> Result<(), Box<dyn Error>> {
        let mut management = sqlite_connection(&self.management_path).await?;
        sqlx::query(
            "UPDATE system_database_registry SET lifecycle_state='unavailable' WHERE system_id=?",
        )
        .bind(system_id.as_uuid().as_bytes().as_slice())
        .execute(&mut management)
        .await?;
        management.close().await?;
        self.router.forget(system_id).await;
        Ok(())
    }

    /// Counts rows of a table in a system's file, read past the router.
    async fn count(&self, system_id: SystemId, sql: &'static str) -> Result<i64, Box<dyn Error>> {
        let path = self.systems_dir.join(format!("{system_id}.sqlite3"));
        let mut connection = sqlite_connection(&path).await?;
        let count = sqlx::query_scalar(sql)
            .bind(system_id.as_uuid().as_bytes().as_slice())
            .fetch_one(&mut connection)
            .await?;
        connection.close().await?;
        Ok(count)
    }

    async fn execute(&self, system_id: SystemId, sql: &'static str) -> Result<(), Box<dyn Error>> {
        let path = self.systems_dir.join(format!("{system_id}.sqlite3"));
        let mut connection = sqlite_connection(&path).await?;
        sqlx::query(sql)
            .bind(system_id.as_uuid().as_bytes().as_slice())
            .execute(&mut connection)
            .await?;
        connection.close().await?;
        Ok(())
    }

    fn operations(&self) -> SqliteOperationalRepository {
        SqliteOperationalRepository::new(
            self.management_path.clone(),
            self.systems_dir.clone(),
            self.account_id,
        )
    }
}

#[tokio::test]
async fn aggregation_rebuilds_every_routable_system_of_an_account() -> Result<(), Box<dyn Error>> {
    let fixture = Fixture::new().await?;
    let telemetry = StorageTelemetryApi::new(
        fixture.target.clone(),
        fixture.management.clone(),
        Arc::new(FixedClock),
    );
    for &system_id in &fixture.systems {
        for step in 0..12 {
            telemetry.ingest(reading(system_id, step)).await?;
        }
    }
    let unavailable = fixture.systems[2];
    fixture.make_unavailable(unavailable).await?;

    pvlog::aggregation::run_cycle(&fixture.target, fixture.management.as_ref()).await?;

    let rollups = "SELECT COUNT(*) FROM telemetry_rollups WHERE system_id=? AND resolution='hour'";
    for &system_id in &fixture.systems[..2] {
        assert!(fixture.count(system_id, rollups).await? > 0);
    }
    // The unavailable system is left for a later cycle, not a reason to stop.
    assert_eq!(fixture.count(unavailable, rollups).await?, 0);
    Ok(())
}

#[tokio::test]
async fn yield_cycle_models_the_forecasts_of_every_routable_system() -> Result<(), Box<dyn Error>> {
    let fixture = Fixture::new().await?;
    // The provider configuration is account-wide and serves every system.
    let provider_id = ProviderId::new();
    fixture
        .operations()
        .save_provider(&provider(provider_id))
        .await?;
    for &system_id in &fixture.systems {
        let route = fixture.router.route(system_id).await?;
        let inverter = inverter(system_id);
        let string_id = inverter.strings[0].id;
        SqliteAccountConfigurationRepository::new(route.clone())
            .save_inverter_aggregate(&inverter)
            .await?;
        let inputs = SqliteYieldForecastInputRepository::new(route);
        inputs
            .insert_forecast_settings(&settings(system_id, string_id))
            .await?;
        inputs
            .insert_weather_run(&weather_run(system_id, provider_id)?)
            .await?;
    }
    let unavailable = fixture.systems[2];
    fixture.make_unavailable(unavailable).await?;

    let retention = Duration::from_hours(30 * 24);
    let report =
        pvlog::yield_cycle::run_cycle(&fixture.target, fixture.management.as_ref(), retention)
            .await?;

    assert_eq!(report.runs_calculated, 2);
    let runs = "SELECT COUNT(*) FROM yield_calculation_runs WHERE system_id=?";
    for &system_id in &fixture.systems[..2] {
        assert_eq!(fixture.count(system_id, runs).await?, 1);
    }
    assert_eq!(fixture.count(unavailable, runs).await?, 0);
    let retained = "SELECT COUNT(*) FROM yield_calculation_runs WHERE system_id=? \
                    AND retention_class='working' AND retain_until=requested_at+2592000000";
    assert_eq!(fixture.count(fixture.systems[0], retained).await?, 1);
    Ok(())
}

/// Expired runs go, except while a projected result still refers to them.
#[tokio::test]
async fn yield_cycle_purges_expired_runs_that_no_projection_needs() -> Result<(), Box<dyn Error>> {
    let fixture = Fixture::new().await?;
    let provider_id = ProviderId::new();
    fixture
        .operations()
        .save_provider(&provider(provider_id))
        .await?;
    let system_id = fixture.systems[0];
    let route = fixture.router.route(system_id).await?;
    let inverter = inverter(system_id);
    let string_id = inverter.strings[0].id;
    SqliteAccountConfigurationRepository::new(route.clone())
        .save_inverter_aggregate(&inverter)
        .await?;
    let inputs = SqliteYieldForecastInputRepository::new(route);
    inputs
        .insert_forecast_settings(&settings(system_id, string_id))
        .await?;
    inputs
        .insert_weather_run(&weather_run(system_id, provider_id)?)
        .await?;
    let retention = Duration::from_hours(30 * 24);
    pvlog::yield_cycle::run_cycle(&fixture.target, fixture.management.as_ref(), retention).await?;
    fixture
        .execute(
            system_id,
            "UPDATE yield_calculation_runs SET retain_until=1 WHERE system_id=?",
        )
        .await?;
    fixture
        .execute(
            system_id,
            "UPDATE weather_data_runs SET retention_class='working', retain_until=1 \
             WHERE system_id=?",
        )
        .await?;

    let kept =
        pvlog::yield_cycle::run_cycle(&fixture.target, fixture.management.as_ref(), retention)
            .await?;
    assert_eq!(
        (kept.calculation_runs_purged, kept.weather_runs_purged),
        (0, 0),
        "the projected result still refers to its run"
    );

    fixture
        .execute(
            system_id,
            "DELETE FROM yield_result_projections WHERE system_id=?",
        )
        .await?;
    let purged =
        pvlog::yield_cycle::run_cycle(&fixture.target, fixture.management.as_ref(), retention)
            .await?;
    assert_eq!(purged.runs_calculated, 0);
    assert_eq!(
        (purged.calculation_runs_purged, purged.weather_runs_purged),
        (1, 1)
    );
    let runs = "SELECT COUNT(*) FROM yield_calculation_runs WHERE system_id=?";
    assert_eq!(fixture.count(system_id, runs).await?, 0);
    let weather = "SELECT COUNT(*) FROM weather_data_runs WHERE system_id=?";
    assert_eq!(fixture.count(system_id, weather).await?, 0);
    Ok(())
}

#[tokio::test]
async fn notifications_gather_alerts_from_every_system_and_webhooks_from_management()
-> Result<(), Box<dyn Error>> {
    let fixture = Fixture::new().await?;
    let notifications = ManagementNotificationApi::new(fixture.target.clone(), [7; 32]);
    let mut alerts = Vec::new();
    for (index, &system_id) in fixture.systems[..2].iter().enumerate() {
        let created = notifications
            .create_alert(
                fixture.account_id,
                json!({
                    "name": format!("Idle {index}"),
                    "kind": "idle",
                    "timezone": "UTC",
                    "enabled": true,
                    "systemId": system_id,
                }),
            )
            .await?;
        alerts.push(serde_json::from_value::<AlertRuleId>(
            created["id"].clone(),
        )?);
    }

    let listed = notifications.list_alerts(fixture.account_id).await?;
    let listed_systems: Vec<_> = listed
        .iter()
        .map(|alert| alert["systemId"].clone())
        .collect();
    assert_eq!(
        listed_systems,
        vec![json!(fixture.systems[0]), json!(fixture.systems[1])]
    );
    // Each alert stays in the file of its own system.
    let alert_rules = "SELECT COUNT(*) FROM alert_rules WHERE system_id=?";
    assert_eq!(fixture.count(fixture.systems[0], alert_rules).await?, 1);
    assert_eq!(fixture.count(fixture.systems[1], alert_rules).await?, 1);

    // An alert of the second system is found by its id alone.
    let updated = notifications
        .update_alert(
            fixture.account_id,
            alerts[1],
            json!({"name": "Renamed", "kind": "idle", "timezone": "UTC", "enabled": false}),
        )
        .await?;
    assert_eq!(updated["systemId"], json!(fixture.systems[1]));
    assert_eq!(updated["name"], "Renamed");
    notifications
        .delete_alert(fixture.account_id, alerts[1])
        .await?;
    assert_eq!(fixture.count(fixture.systems[1], alert_rules).await?, 0);
    assert!(matches!(
        notifications
            .delete_alert(fixture.account_id, alerts[1])
            .await,
        Err(NotificationApiError::NotFound)
    ));
    assert_eq!(
        notifications.list_alerts(fixture.account_id).await?.len(),
        1
    );

    // Webhooks belong to the account and are read from management.
    let webhook = WebhookSubscriptionRecord {
        id: WebhookSubscriptionId::new(),
        name: "Operations".to_owned(),
        endpoint_url: "https://hooks.example.test/pv".to_owned(),
        state: "active".to_owned(),
        event_types: json!(["alert.triggered"]),
        encryption_key_id: "key-1".to_owned(),
        encrypted_signing_secret: vec![1, 2, 3],
        verification_digest: None,
        created_at: START,
        updated_at: START,
    };
    fixture.operations().save_webhook(&webhook).await?;
    let webhooks = notifications.list_webhooks(fixture.account_id).await?;
    assert_eq!(webhooks.len(), 1);
    assert_eq!(webhooks[0]["id"], json!(webhook.id));
    let mut management = sqlite_connection(&fixture.management_path).await?;
    let stored: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM account_webhook_subscriptions WHERE account_id=?")
            .bind(fixture.account_id.as_uuid().as_bytes().as_slice())
            .fetch_one(&mut management)
            .await?;
    management.close().await?;
    assert_eq!(stored, 1);
    // Another account sees neither the alerts nor the webhook.
    let other = seed_account(fixture.management.as_ref()).await?;
    assert_eq!(
        notifications.list_alerts(other).await?,
        Vec::<serde_json::Value>::new()
    );
    assert_eq!(
        notifications.list_webhooks(other).await?,
        Vec::<serde_json::Value>::new()
    );
    Ok(())
}

fn reading(system_id: SystemId, step: i64) -> NormalizeObservation {
    let observed_at =
        UtcTimestamp::from_epoch_millis(START + step * STEP).unwrap_or_else(|_| unreachable!());
    NormalizeObservation {
        system_id,
        credential_id: None,
        test: false,
        observed_at,
        received_at: observed_at,
        generation_power: None,
        generation_energy: Some(EnergyInput {
            value: 10,
            unit: EnergyUnit::WattHours,
            cumulative: false,
            reset_sequence: 0,
        }),
        consumption_power: None,
        consumption_energy: None,
        voltage_millivolts: None,
        temperature_millidegrees_celsius: None,
        battery_energy: None,
        battery_power: None,
        battery_state_of_charge_basis_points: None,
        battery_flow_state: BatteryFlowState::Unknown,
        extended: BTreeMap::new(),
        registered_channels: BTreeSet::new(),
        channel_readings: BTreeMap::new(),
        supplements: ObservationSupplements::default(),
        source: ObservationSource {
            kind: ObservationSourceKind::ModernApi,
            source_reference: Some("meter".to_owned()),
        },
        idempotency_namespace: "cycles-test".to_owned(),
        idempotency_key: format!("{system_id}-{step}"),
        quality: QualityFlags::NONE,
    }
}

fn system(id: SystemId) -> SystemConfigurationRecord {
    SystemConfigurationRecord {
        id,
        name: "Cycles".to_owned(),
        description: String::new(),
        timezone: "UTC".to_owned(),
        visibility: "private".to_owned(),
        lifecycle: "active".to_owned(),
        status_interval_seconds: STEP / 1_000,
        power_calculation_mode: "reported".to_owned(),
        net_calculation_mode: "separate_flows".to_owned(),
        created_at: START,
        updated_at: START,
    }
}

fn inverter(system_id: SystemId) -> InverterRecord {
    let inverter_id = InverterId::new();
    InverterRecord {
        id: inverter_id,
        system_id,
        name: "Inverter".to_owned(),
        manufacturer: None,
        model: None,
        serial_reference: None,
        rated_power_watts: Some(8_000),
        catalog_entry_id: None,
        catalog_revision: None,
        value_provenance: EquipmentValueProvenance::Manual,
        specification_snapshot: None,
        effective_from: 0,
        effective_to: None,
        created_at: 1,
        updated_at: 1,
        firmware_version: None,
        firmware_changed_at: None,
        trackers: Vec::new(),
        strings: vec![PvStringRecord {
            id: StringId::new(),
            inverter_id,
            name: "South".to_owned(),
            tracker_number: None,
            panel_count: Some(20),
            panel_manufacturer: None,
            panel_model: None,
            rated_power_watts: Some(8_000),
            module_catalog_entry_id: None,
            module_catalog_revision: None,
            value_provenance: EquipmentValueProvenance::Manual,
            module_specification_snapshot: None,
            module_peak_power_watts: Some(400),
            total_peak_power_watts: Some(8_000),
            orientation_degrees: Some(180),
            tilt_degrees: Some(35),
            temperature_coefficient_ppm_per_celsius: None,
            shading: Vec::new(),
            effective_from: 0,
            effective_to: None,
            created_at: 1,
            updated_at: 1,
        }],
    }
}

fn provider(id: ProviderId) -> ProviderRecord {
    ProviderRecord {
        id,
        provider_kind: "weather".to_owned(),
        name: "Forecast".to_owned(),
        enabled: true,
        endpoint_url: Some("https://weather.example.test".to_owned()),
        credential_secret_ref: None,
        configuration: json!({}),
        license_metadata: json!({"license": "fixture"}),
        circuit_state: "closed".to_owned(),
        created_at: 1,
        updated_at: 1,
    }
}

fn settings(system_id: SystemId, string_id: StringId) -> ForecastSettingsRecord {
    ForecastSettingsRecord {
        id: ForecastSettingsId::new(),
        system_id,
        string_id,
        effective_from: 0,
        effective_to: None,
        model_identifier: "pv-yield-v1".to_owned(),
        model_revision: 1,
        soiling_loss_basis_points: 200,
        shading_loss_basis_points: 100,
        mismatch_loss_basis_points: 100,
        wiring_loss_basis_points: 100,
        unavailability_loss_basis_points: 50,
        calibration_basis_points: 0,
        configuration_digest: [1; 32],
        created_at: 1,
        created_by: None,
    }
}

fn weather_run(
    system_id: SystemId,
    provider_id: ProviderId,
) -> Result<WeatherRunRecord, Box<dyn Error>> {
    let valid = TimeRange::new(
        UtcTimestamp::from_epoch_millis(START)?,
        UtcTimestamp::from_epoch_millis(START + HOUR)?,
    )?;
    Ok(WeatherRunRecord {
        system_id,
        source_run_key: format!("run-{system_id}"),
        run: NormalizedWeatherRun {
            id: WeatherDataRunId::new(),
            kind: WeatherDataKind::Forecast,
            issued_at: Some(UtcTimestamp::from_epoch_millis(START - HOUR)?),
            valid_range: valid,
            resolution_seconds: 3_600,
            spatial_coverage: SpatialCoverage::Point(GeographicPoint {
                latitude_microdegrees: 52_520_000,
                longitude_microdegrees: 13_405_000,
            }),
            provenance: WeatherDataProvenance {
                provider_id,
                adapter: "fixture-v1".to_owned(),
                source_url: Url::parse("https://weather.example.test/run")?,
                license_identifier: "fixture".to_owned(),
                attribution: "Forecast fixture".to_owned(),
                fetched_at: UtcTimestamp::from_epoch_millis(START - HOUR + 10)?,
            },
            points: vec![NormalizedWeatherPoint {
                interval: valid,
                irradiance: IrradiancePoint {
                    global_horizontal: Some(EstimateRange::without_uncertainty(
                        WattsPerSquareMetre::new(500),
                    )),
                    direct_normal: None,
                    diffuse_horizontal: None,
                    plane_of_array: None,
                },
                ambient_temperature: None,
                wind_speed: None,
                cloud_cover: None,
            }],
        },
        retention_class: ForecastRetentionClass::Working,
        retain_until: None,
        referenced_at: None,
        created_at: START - HOUR + 20,
    })
}

async fn seed_account(management: &dyn ManagementRepository) -> Result<AccountId, Box<dyn Error>> {
    let owner = UserId::new();
    let account_id = AccountId::new();
    management
        .save_user(&UserRecord {
            id: owner,
            email: format!("owner-{owner}@example.test"),
            display_name: "Owner".to_owned(),
            status: "active".to_owned(),
            created_at: START,
            updated_at: START,
        })
        .await?;
    management
        .save_account(&AccountRecord {
            id: account_id,
            slug: format!("cycles-{account_id}"),
            display_name: "Cycles".to_owned(),
            status: "active".to_owned(),
            created_by: Some(owner),
            created_at: START,
            updated_at: START,
        })
        .await?;
    management
        .save_membership(&MembershipRecord {
            id: MembershipId::new(),
            account_id,
            user_id: owner,
            status: "active".to_owned(),
            joined_at: Some(START),
            created_at: START,
            updated_at: START,
        })
        .await?;
    Ok(account_id)
}

async fn sqlite_connection(path: &Path) -> Result<SqliteConnection, sqlx::Error> {
    SqliteConnection::connect_with(
        &SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(false)
            .foreign_keys(true),
    )
    .await
}

struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> UtcTimestamp {
        UtcTimestamp::from_epoch_millis(START + 12 * STEP).unwrap_or_else(|_| unreachable!())
    }
}
