//! Device schemas: bundled and user schemas, mapping on ingestion and
//! automatic channel assignment.

use std::{error::Error, sync::Arc};

use pvlog::{
    channels::channel_repository, device_schemas::StorageDeviceSchemaApi,
    discovery::discovery_repository, ingest::StorageIngestApi, telemetry::StorageTelemetryApi,
};
use pvlog_api::{
    DeviceSchemaApiError, DeviceSchemaApiUseCases as _, DeviceSchemaInput, IngestApiError,
    IngestApiUseCases as _, IngestWriter,
};
use pvlog_application::{
    ChannelReading, Clock, DecimalValue, DeviceSchemaQuery, IngestRequest,
    ModernTelemetryUseCases as _, NormalizeObservation, ObservationSupplements, ReportedDevice,
    validate_ingest_request,
};
use pvlog_domain::{
    AccountId, BatteryFlowState, DeviceSchemaAttributes, DeviceSchemaKind, DeviceSchemaMapping,
    DeviceSchemaSource, DeviceSchemaStatusLabel, EquipmentValueProvenance, MembershipId,
    ObservationSource, ObservationSourceKind, QualityFlags, SystemId, UserId, UtcTimestamp,
};
use pvlog_storage::{
    AccountConfigurationRepository, AccountRecord, ChannelBindingRecord, ChannelRepository,
    DatabaseTarget, DiscoveryRepository, ManagementRepository, MembershipRecord,
    PostgresAccountConfigurationRepository, PostgresManagementRepository,
    PostgresTelemetryRepository, SqliteAccountConfigurationRepository, SqliteManagementRepository,
    SqliteSystemPoolConfig, SqliteSystemPoolRouter, SqliteSystemProvisioner,
    SqliteTelemetryRepository, StoredObservation, SystemConfigurationRecord, SystemRegistryRecord,
    TelemetryRepository, UserRecord, apply_migrations,
};
use serde_json::{Value, json};
use tempfile::TempDir;

const START: i64 = 1_800_000_000;

struct Fixture {
    schemas: StorageDeviceSchemaApi,
    ingest: StorageIngestApi,
    telemetry_api: StorageTelemetryApi,
    configuration: Box<dyn AccountConfigurationRepository>,
    channels: Box<dyn ChannelRepository>,
    discovery: Box<dyn DiscoveryRepository>,
    telemetry: Box<dyn TelemetryRepository>,
    system_id: SystemId,
    _directory: Option<TempDir>,
}

impl Fixture {
    async fn sqlite() -> Result<Self, Box<dyn Error>> {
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
        let account_id = seed_account(management.as_ref(), "active").await?;
        let system_id = SystemId::new();
        SqliteSystemProvisioner::new(management_path.clone(), systems_dir.clone())
            .provision(system_id, account_id)
            .await?;
        let account = SqliteSystemPoolRouter::new(
            management_path,
            systems_dir,
            SqliteSystemPoolConfig::default(),
        )?
        .route(system_id)
        .await?;
        SqliteAccountConfigurationRepository::new(account.clone())
            .save_system(&system(system_id))
            .await?;
        Self::assemble(
            target,
            management,
            Box::new(SqliteAccountConfigurationRepository::new(account.clone())),
            Box::new(SqliteTelemetryRepository::new(account)),
            account_id,
            system_id,
            Some(directory),
        )
        .await
    }

    async fn postgres(url: String) -> Result<Self, Box<dyn Error>> {
        let target = DatabaseTarget::Postgres { url: url.clone() };
        apply_migrations(&target).await?;
        let management: Arc<dyn ManagementRepository> =
            Arc::new(PostgresManagementRepository::new(url.clone()));
        let account_id = seed_account(management.as_ref(), "active").await?;
        let system_id = SystemId::new();
        PostgresAccountConfigurationRepository::new(url.clone(), account_id)
            .save_system(&system(system_id))
            .await?;
        Self::assemble(
            target,
            management,
            Box::new(PostgresAccountConfigurationRepository::new(
                url.clone(),
                account_id,
            )),
            Box::new(PostgresTelemetryRepository::new(url, account_id)),
            account_id,
            system_id,
            None,
        )
        .await
    }

    async fn assemble(
        target: DatabaseTarget,
        management: Arc<dyn ManagementRepository>,
        configuration: Box<dyn AccountConfigurationRepository>,
        telemetry: Box<dyn TelemetryRepository>,
        account_id: AccountId,
        system_id: SystemId,
        directory: Option<TempDir>,
    ) -> Result<Self, Box<dyn Error>> {
        management
            .save_system_registry(&SystemRegistryRecord {
                system_id,
                account_id,
                created_at: START * 1_000,
                updated_at: START * 1_000,
            })
            .await?;
        let channels = channel_repository(&target, management.as_ref(), system_id)
            .await
            .ok_or("channel storage is unavailable")?;
        let discovery = discovery_repository(&target, management.as_ref(), system_id)
            .await
            .ok_or("discovery storage is unavailable")?;
        let clock: Arc<dyn Clock> = Arc::new(FixedClock);
        Ok(Self {
            schemas: StorageDeviceSchemaApi::new(target.clone(), management.clone(), clock.clone()),
            ingest: StorageIngestApi::new(target.clone(), management.clone(), clock.clone()),
            telemetry_api: StorageTelemetryApi::new(target.clone(), management.clone(), clock),
            configuration,
            channels,
            discovery,
            telemetry,
            system_id,
            _directory: directory,
        })
    }

    async fn send(&self, body: Value) -> Result<(), Box<dyn Error>> {
        let request: IngestRequest = serde_json::from_value(body)?;
        assert_eq!(validate_ingest_request(&request), Vec::new());
        self.ingest
            .ingest(
                self.system_id,
                IngestWriter {
                    credential_id: None,
                    identity: "test".to_owned(),
                },
                request,
            )
            .await
            .map_err(|error: IngestApiError| format!("ingestion failed: {error:?}"))?;
        Ok(())
    }

    async fn read(&self, step: i64) -> Result<StoredObservation, Box<dyn Error>> {
        let at = (START + step * 300) * 1_000;
        self.telemetry
            .observations(self.system_id, at, at + 1)
            .await?
            .into_iter()
            .next()
            .ok_or_else(|| format!("no reading at step {step}").into())
    }
}

#[tokio::test]
async fn observations_map_schema_keys_and_assign_tracker_channels() -> Result<(), Box<dyn Error>> {
    observation_schema(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_observations_map_schema_keys_when_configured() -> Result<(), Box<dyn Error>> {
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    observation_schema(Fixture::postgres(url).await?).await
}

async fn observation_schema(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    let actor = UserId::new();
    let system_id = fixture.system_id;
    fixture
        .schemas
        .save(actor, system_id, "custom-test-inverter", custom_input())
        .await?;
    let observed_at = UtcTimestamp::from_epoch_millis(START * 1_000)?;
    let mut channel_readings = std::collections::BTreeMap::new();
    channel_readings.insert(
        "inv.T2.x.pac".to_owned(),
        ChannelReading {
            value: Some(DecimalValue::integer(500)),
            ..ChannelReading::default()
        },
    );
    channel_readings.insert(
        "inv.T2.x.special".to_owned(),
        ChannelReading {
            value: Some(DecimalValue::integer(7)),
            unit: Some("x".to_owned()),
            ..ChannelReading::default()
        },
    );
    let accepted = fixture
        .telemetry_api
        .ingest(NormalizeObservation {
            system_id,
            credential_id: None,
            test: false,
            observed_at,
            received_at: observed_at,
            generation_power: None,
            generation_energy: None,
            consumption_power: None,
            consumption_energy: None,
            voltage_millivolts: None,
            temperature_millidegrees_celsius: None,
            battery_energy: None,
            battery_power: None,
            battery_state_of_charge_basis_points: None,
            battery_flow_state: BatteryFlowState::Unknown,
            extended: std::collections::BTreeMap::new(),
            registered_channels: std::collections::BTreeSet::new(),
            channel_readings,
            supplements: ObservationSupplements {
                devices: vec![ReportedDevice {
                    id: "T2".to_owned(),
                    kind: Some("inverter".to_owned()),
                    manufacturer: Some("Test Vendor".to_owned()),
                    model: Some("Test Inverter".to_owned()),
                    ..ReportedDevice::default()
                }],
                ..ObservationSupplements::default()
            },
            source: ObservationSource {
                kind: ObservationSourceKind::ModernApi,
                source_reference: Some("schema-test".to_owned()),
            },
            idempotency_namespace: "schema-test".to_owned(),
            idempotency_key: "one".to_owned(),
            quality: QualityFlags::NONE,
        })
        .await?;
    assert_eq!(accepted.rejected_channels, Vec::new());
    let power = fixture
        .channels
        .channel(system_id, "inv.T2.ac.power")
        .await?
        .ok_or("mapped observation channel is missing")?;
    assert_eq!(power.display_name, "AC power total");
    assert_eq!(power.target_kind, "inverter");
    let values = fixture
        .channels
        .channel_values(power.id, START * 1_000, START * 1_000 + 1)
        .await?;
    assert_eq!(values.first().map(|value| value.value), Some(500));
    let special = fixture
        .channels
        .channel(system_id, "inv.T2.x.special")
        .await?
        .ok_or("special observation channel is missing")?;
    assert_eq!(special.target_kind, "unassigned");
    Ok(())
}

#[derive(Clone, Copy)]
struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> UtcTimestamp {
        UtcTimestamp::from_epoch_millis(START * 1_000).unwrap_or_else(|_| unreachable!())
    }
}

fn system(system_id: SystemId) -> SystemConfigurationRecord {
    SystemConfigurationRecord {
        id: system_id,
        name: "Schemas".to_owned(),
        description: String::new(),
        timezone: "Europe/Berlin".to_owned(),
        visibility: "private".to_owned(),
        lifecycle: "active".to_owned(),
        status_interval_seconds: 300,
        power_calculation_mode: "reported".to_owned(),
        net_calculation_mode: "separate_flows".to_owned(),
        created_at: START * 1_000,
        updated_at: START * 1_000,
    }
}

async fn seed_account(
    management: &dyn ManagementRepository,
    status: &str,
) -> Result<AccountId, Box<dyn Error>> {
    let account_id = AccountId::new();
    let user_id = UserId::new();
    let email = format!("{user_id}@example.test");
    management
        .save_user(&UserRecord {
            id: user_id,
            email: email.clone(),
            display_name: "Schema tester".to_owned(),
            status: "active".to_owned(),
            created_at: START * 1_000,
            updated_at: START * 1_000,
        })
        .await?;
    management
        .save_account(&AccountRecord {
            id: account_id,
            slug: format!("schema-{account_id}"),
            display_name: "Schema account".to_owned(),
            status: status.to_owned(),
            created_by: Some(user_id),
            created_at: START * 1_000,
            updated_at: START * 1_000,
        })
        .await?;
    management
        .save_membership(&MembershipRecord {
            id: MembershipId::new(),
            account_id,
            user_id,
            status: "active".to_owned(),
            joined_at: Some(START * 1_000),
            created_at: START * 1_000,
            updated_at: START * 1_000,
        })
        .await?;
    Ok(account_id)
}

fn mapping(
    source_key: &str,
    target_key: &str,
    display_name: &str,
    data_type: &str,
    unit: &str,
    aggregation: &str,
    target_kind: &str,
) -> DeviceSchemaMapping {
    DeviceSchemaMapping {
        source_key: source_key.to_owned(),
        target_key: target_key.to_owned(),
        display_name: Some(display_name.to_owned()),
        data_type: data_type.to_owned(),
        unit: unit.to_owned(),
        scale: 0,
        aggregation: aggregation.to_owned(),
        target_kind: target_kind.to_owned(),
        status_labels: Vec::new(),
    }
}

fn custom_input() -> DeviceSchemaInput {
    DeviceSchemaInput {
        kind: DeviceSchemaKind::Inverter,
        manufacturer: "Test Vendor".to_owned(),
        model: "Test Inverter".to_owned(),
        model_aliases: vec!["TI-1".to_owned()],
        description: Some("Custom test schema".to_owned()),
        catalog_entry_id: None,
        attributes: DeviceSchemaAttributes {
            rated_power_watts: Some(6000),
            phase_count: Some(1),
            mppt_count: Some(1),
            ..DeviceSchemaAttributes::default()
        },
        mappings: vec![
            mapping(
                "inv.{serial}.x.pac",
                "inv.{serial}.ac.power",
                "AC power total",
                "integer",
                "W",
                "mean",
                "inverter",
            ),
            DeviceSchemaMapping {
                status_labels: vec![DeviceSchemaStatusLabel {
                    code: 7,
                    label: "Running".to_owned(),
                    state: Some("running".to_owned()),
                }],
                ..mapping(
                    "inv.{serial}.status",
                    "inv.{serial}.status",
                    "Device status",
                    "integer",
                    "code",
                    "last",
                    "inverter",
                )
            },
            mapping(
                "inv.{serial}.state",
                "inv.{serial}.state",
                "Operating state",
                "integer",
                "state",
                "last",
                "inverter",
            ),
            mapping(
                "inv.{serial}.mppt.{tracker}.power",
                "inv.{serial}.mppt.{tracker}.power",
                "MPPT {tracker} power",
                "integer",
                "W",
                "mean",
                "tracker",
            ),
        ],
    }
}

#[tokio::test]
async fn device_schemas_list_save_override_and_delete() -> Result<(), Box<dyn Error>> {
    schemas_workflow(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_device_schemas_list_save_override_and_delete_when_configured()
-> Result<(), Box<dyn Error>> {
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    schemas_workflow(Fixture::postgres(url).await?).await
}

async fn schemas_workflow(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    let actor = UserId::new();
    let system_id = fixture.system_id;
    let page = fixture
        .schemas
        .list(
            system_id,
            DeviceSchemaQuery {
                kind: Some(DeviceSchemaKind::Inverter),
                limit: 25,
                ..DeviceSchemaQuery::default()
            },
        )
        .await?;
    assert!(page.total >= 9);
    assert!(
        page.items
            .iter()
            .any(|schema| schema.id.0 == "fronius-symo-gen24-10-0"
                && schema.source == DeviceSchemaSource::System)
    );

    let bundled = fixture
        .schemas
        .read(system_id, "fronius-symo-gen24-10-0")
        .await?;
    assert_eq!(bundled.source, DeviceSchemaSource::System);
    assert_ne!(bundled.mappings, []);

    let saved = fixture
        .schemas
        .save(actor, system_id, "custom-test-inverter", custom_input())
        .await?;
    assert_eq!(saved.source, DeviceSchemaSource::User);
    assert_eq!(saved.version, 1);
    assert_eq!(saved.revision, "1");
    assert_eq!(saved.mappings.len(), 4);

    let updated = fixture
        .schemas
        .save(actor, system_id, "custom-test-inverter", custom_input())
        .await?;
    assert_eq!(updated.version, 2);
    assert_eq!(updated.revision, "2");

    let mut override_input = custom_input();
    "Fronius".clone_into(&mut override_input.manufacturer);
    "Symo GEN24 10.0".clone_into(&mut override_input.model);
    override_input.description = Some("Operator override".to_owned());
    let override_schema = fixture
        .schemas
        .save(actor, system_id, "fronius-symo-gen24-10-0", override_input)
        .await?;
    assert_eq!(override_schema.source, DeviceSchemaSource::User);
    let read_override = fixture
        .schemas
        .read(system_id, "fronius-symo-gen24-10-0")
        .await?;
    assert_eq!(read_override.source, DeviceSchemaSource::User);
    assert_eq!(
        read_override.description.as_deref(),
        Some("Operator override")
    );

    assert!(matches!(
        fixture
            .schemas
            .save(actor, system_id, "Invalid ID", custom_input())
            .await,
        Err(DeviceSchemaApiError::InvalidInput("invalid_id"))
    ));
    let mut bad_mapping = custom_input();
    "kW".clone_into(&mut bad_mapping.mappings[0].unit);
    assert!(matches!(
        fixture
            .schemas
            .save(actor, system_id, "bad-mapping", bad_mapping)
            .await,
        Err(DeviceSchemaApiError::InvalidInput(
            "mapping_typing_mismatch"
        ))
    ));

    fixture
        .schemas
        .delete(system_id, "fronius-symo-gen24-10-0")
        .await?;
    let restored = fixture
        .schemas
        .read(system_id, "fronius-symo-gen24-10-0")
        .await?;
    assert_eq!(restored.source, DeviceSchemaSource::System);
    assert!(matches!(
        fixture
            .schemas
            .delete(system_id, "fronius-symo-gen24-10-0")
            .await,
        Err(DeviceSchemaApiError::NotFound)
    ));
    Ok(())
}

#[tokio::test]
async fn ingestion_maps_schema_channels_and_assigns_standard_devices() -> Result<(), Box<dyn Error>>
{
    schema_ingestion(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_ingestion_maps_schema_channels_when_configured() -> Result<(), Box<dyn Error>> {
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    schema_ingestion(Fixture::postgres(url).await?).await
}

#[allow(clippy::too_many_lines)]
async fn schema_ingestion(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    let actor = UserId::new();
    let system_id = fixture.system_id;
    fixture
        .schemas
        .save(actor, system_id, "custom-test-inverter", custom_input())
        .await?;

    fixture
        .send(json!({
            "schemaVersion": 1,
            "source": { "name": "test", "version": "1" },
            "devices": [{
                "id": "T1",
                "kind": "inverter",
                "manufacturer": "Test Vendor",
                "model": "Test Inverter"
            }],
            "measurements": [{
                "measuredAt": START,
                "devices": [{
                    "id": "T1",
                    "ac": [{ "phase": 1, "powerW": 1000 }],
                    "extra": {
                        "pac": { "value": 1234, "unit": "W" },
                        "special": { "value": 5, "unit": "x" }
                    },
                    "status": { "code": 7 }
                }]
            }]
        }))
        .await?;

    let power = fixture
        .channels
        .channel(system_id, "inv.T1.ac.power")
        .await?
        .ok_or("mapped AC power channel is missing")?;
    assert_eq!(power.display_name, "AC power total");
    assert_eq!(power.unit, "W");
    assert_eq!(power.target_kind, "inverter");
    assert!(
        fixture
            .channels
            .channel(system_id, "inv.T1.x.pac")
            .await?
            .is_none()
    );
    let reading = fixture.read(0).await?;
    let values = fixture
        .channels
        .channel_values(power.id, START * 1_000, START * 1_000 + 1)
        .await?;
    assert_eq!(values.first().map(|value| value.value), Some(1234));
    assert!(reading.generation_power_watts.is_some());

    let status = fixture
        .channels
        .channel(system_id, "inv.T1.status")
        .await?
        .ok_or("status channel is missing")?;
    let state = fixture
        .channels
        .channel(system_id, "inv.T1.state")
        .await?
        .ok_or("derived state channel is missing")?;
    assert_eq!(state.target_kind, "inverter");
    let state_value = fixture
        .channels
        .channel_values(state.id, START * 1_000, START * 1_000 + 1)
        .await?;
    assert_eq!(
        state_value.first().map(|value| value.value),
        Some(3),
        "status code 7 maps to running"
    );
    assert_eq!(status.target_kind, "inverter");

    let special = fixture
        .channels
        .channel(system_id, "inv.T1.x.special")
        .await?
        .ok_or("special channel is missing")?;
    assert_eq!(special.target_kind, "unassigned");
    let phase = fixture
        .channels
        .channel(system_id, "inv.T1.ac.l1.power")
        .await?
        .ok_or("phase channel is missing")?;
    assert_eq!(
        phase.target_kind, "unassigned",
        "unmapped channel stays manual"
    );

    let inverters = fixture
        .configuration
        .effective_inverters(system_id, START * 1_000)
        .await?;
    assert_eq!(inverters.len(), 1);
    let inverter = &inverters[0];
    assert_eq!(inverter.serial_reference.as_deref(), Some("T1"));
    assert_eq!(inverter.manufacturer.as_deref(), Some("Test Vendor"));
    assert_eq!(inverter.model.as_deref(), Some("Test Inverter"));
    assert_eq!(inverter.rated_power_watts, Some(6000));
    assert_eq!(inverter.value_provenance, EquipmentValueProvenance::Manual);
    let proposals = fixture.discovery.discovery_proposals(system_id).await?;
    assert_eq!(proposals.len(), 1);
    assert_eq!(proposals[0].state, "adopted");

    // An owner decision is not overwritten when assignment runs again.
    fixture
        .channels
        .bind_channel_checked(
            system_id,
            "inv.T1.status",
            &ChannelBindingRecord {
                target_kind: "plant".to_owned(),
                target_id: None,
                display_name: None,
                aggregation: None,
            },
            START * 1_000,
            false,
        )
        .await?;
    fixture
        .schemas
        .save(actor, system_id, "custom-test-inverter", custom_input())
        .await?;
    let kept = fixture
        .channels
        .channel(system_id, "inv.T1.status")
        .await?
        .ok_or("status channel disappeared")?;
    assert_eq!(kept.target_kind, "plant");
    Ok(())
}
