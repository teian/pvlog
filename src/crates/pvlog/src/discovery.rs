//! Storage-backed equipment discovery.
//!
//! Ingestion records a device whose channels follow the device key scheme and
//! whose serial matches no inverter. This module lists those proposals with
//! the DC inputs that have reported power, and turns an adopted proposal into
//! an inverter with its strings and channel bindings.

use std::{collections::BTreeSet, sync::Arc};

use async_trait::async_trait;
use pvlog_api::{
    AdoptProposalInput, AdoptedEquipmentResponse, AdoptedStringResponse, DiscoveryApiError,
    DiscoveryApiUseCases, DiscoveryProposalResponse,
};
use pvlog_application::{
    Clock, DeviceChannelKind, DeviceChannelTarget, device_channel, find_matching_schema,
    schema_declares_channel, source_profile,
};
use pvlog_domain::{
    AccountId, DeviceSchemaKind, EquipmentId, EquipmentValueProvenance, InverterId, StringId,
    SystemId,
};
use pvlog_storage::{
    AccountConfigurationRepository, AccountRepositoryError, ChannelBindingRecord, ChannelRecord,
    DatabaseTarget, DiscoveryProposalRecord, DiscoveryRepository, EquipmentRecord, InverterRecord,
    InverterTrackerRecord, ManagementRepository, PvStringRecord,
};
use uuid::Uuid;

static ASSIGNMENT_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// The account-scoped repositories discovery works with.
struct Repositories {
    discovery: Box<dyn DiscoveryRepository>,
    configuration: Box<dyn AccountConfigurationRepository>,
}

/// Opens the discovery and configuration repositories of an account.
async fn repositories(
    target: &DatabaseTarget,
    account_id: AccountId,
    system_id: SystemId,
) -> Option<Repositories> {
    match target {
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        } => {
            #[cfg(feature = "sqlite")]
            {
                let account = pvlog_storage::SqliteSystemPoolRouter::shared(
                    management_path.clone(),
                    systems_dir.clone(),
                )
                .ok()?
                .route(system_id)
                .await
                .ok()?;
                Some(Repositories {
                    discovery: Box::new(pvlog_storage::SqliteDiscoveryRepository::new(
                        account.clone(),
                    )),
                    configuration: Box::new(
                        pvlog_storage::SqliteAccountConfigurationRepository::new(account),
                    ),
                })
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = (management_path, systems_dir, account_id, system_id);
                None
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Some(Repositories {
                    discovery: Box::new(pvlog_storage::PostgresDiscoveryRepository::new(
                        url.clone(),
                        account_id,
                    )),
                    configuration: Box::new(
                        pvlog_storage::PostgresAccountConfigurationRepository::new(
                            url.clone(),
                            account_id,
                        ),
                    ),
                })
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = (url, account_id);
                None
            }
        }
    }
}

/// Opens the discovery repository of the account that owns a system.
///
/// Returns `None` when the system is unknown or its storage cannot be reached.
pub async fn discovery_repository(
    target: &DatabaseTarget,
    management: &dyn ManagementRepository,
    system_id: SystemId,
) -> Option<Box<dyn DiscoveryRepository>> {
    let account_id = management
        .system_registry(system_id)
        .await
        .ok()??
        .account_id;
    Some(repositories(target, account_id, system_id).await?.discovery)
}

/// Serves the equipment discovery endpoints from account storage.
pub struct StorageDiscoveryApi {
    target: DatabaseTarget,
    management: Arc<dyn ManagementRepository>,
    clock: Arc<dyn Clock>,
}

impl StorageDiscoveryApi {
    /// Creates the discovery API over the given database target, management repository, and clock.
    #[must_use]
    pub const fn new(
        target: DatabaseTarget,
        management: Arc<dyn ManagementRepository>,
        clock: Arc<dyn Clock>,
    ) -> Self {
        Self {
            target,
            management,
            clock,
        }
    }

    /// Opens the repositories of the system's account; an unregistered system is `NotFound`.
    async fn repositories(&self, system_id: SystemId) -> Result<Repositories, DiscoveryApiError> {
        let account_id = self
            .management
            .system_registry(system_id)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?
            .ok_or(DiscoveryApiError::NotFound)?
            .account_id;
        repositories(&self.target, account_id, system_id)
            .await
            .ok_or(DiscoveryApiError::Unavailable)
    }

    /// Lists the active channels of a system.
    async fn channels(&self, system_id: SystemId) -> Result<Vec<ChannelRecord>, DiscoveryApiError> {
        crate::channels::channel_repository(&self.target, self.management.as_ref(), system_id)
            .await
            .ok_or(DiscoveryApiError::Unavailable)?
            .channels(system_id)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)
    }

    /// Returns the clock's current time in epoch milliseconds.
    fn now(&self) -> i64 {
        i64::try_from(self.clock.now().epoch_millis()).unwrap_or_default()
    }

    /// Reads one proposal of a system; an unknown one is `NotFound`.
    async fn proposal(
        repositories: &Repositories,
        system_id: SystemId,
        proposal_id: Uuid,
    ) -> Result<DiscoveryProposalRecord, DiscoveryApiError> {
        repositories
            .discovery
            .discovery_proposals(system_id)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?
            .into_iter()
            .find(|proposal| proposal.id == proposal_id)
            .ok_or(DiscoveryApiError::NotFound)
    }

    /// Binds the unassigned channels of a device to its new equipment and
    /// returns how many were bound. Tracker channels go to the tracker target
    /// (or to a string configured on it when one is named explicitly); every
    /// other channel goes to the inverter or to the metered device.
    #[allow(clippy::too_many_arguments)]
    async fn bind_device_channels(
        &self,
        system_id: SystemId,
        device: &DeviceChannels<'_>,
        target_kind: &str,
        target_id: Uuid,
        trackers: &[InverterTrackerRecord],
        strings: &[(Option<u8>, PvStringRecord)],
        now: i64,
        only_unconfigured: bool,
    ) -> Result<u64, DiscoveryApiError> {
        let channel_repository =
            crate::channels::channel_repository(&self.target, self.management.as_ref(), system_id)
                .await
                .ok_or(DiscoveryApiError::Unavailable)?;
        let mut bound_channels = 0;
        for (channel, target) in &device.channels {
            if channel.target_kind != "unassigned" {
                continue;
            }
            let (bind_kind, bind_id) = match target {
                DeviceChannelTarget::Tracker { tracker, .. } => {
                    let string = strings
                        .iter()
                        .find(|(string_tracker, _)| *string_tracker == Some(*tracker))
                        .map(|(_, string)| string.id.as_uuid());
                    let tracker_id = trackers
                        .iter()
                        .find(|entry| entry.tracker_number == *tracker)
                        .map(|entry| entry.id);
                    if let Some(string_id) = string {
                        ("string", string_id)
                    } else if let Some(tracker_id) = tracker_id {
                        ("tracker", tracker_id)
                    } else {
                        ("inverter", target_id)
                    }
                }
                DeviceChannelTarget::Inverter { .. } => (
                    if target_kind == "inverter" {
                        "inverter"
                    } else {
                        target_kind
                    },
                    target_id,
                ),
                DeviceChannelTarget::Device { kind, .. } => {
                    let kind = match kind {
                        pvlog_application::DeviceChannelKind::Meter => "meter",
                        pvlog_application::DeviceChannelKind::Battery => "battery",
                        pvlog_application::DeviceChannelKind::Sensor => "sensor",
                    };
                    (kind, target_id)
                }
            };
            let bound = channel_repository
                .bind_channel_checked(
                    system_id,
                    &channel.channel_key,
                    &ChannelBindingRecord {
                        target_kind: bind_kind.to_owned(),
                        target_id: Some(bind_id),
                        display_name: None,
                        aggregation: None,
                    },
                    now,
                    only_unconfigured,
                )
                .await
                .map_err(|_| DiscoveryApiError::Unavailable)?;
            bound_channels += u64::from(bound.is_some());
        }
        Ok(bound_channels)
    }

    /// Reconciles pristine channels declared by a device schema (or, for an
    /// inverter without a matching schema, by its known source profile).
    /// Custom extensions and explicit channel decisions are left for the owner.
    #[allow(clippy::too_many_lines)]
    pub(crate) async fn assign_standard_devices(
        &self,
        system_id: SystemId,
        serials: &BTreeSet<String>,
        measured_at: i64,
    ) -> Result<(), DiscoveryApiError> {
        if serials.is_empty() {
            return Ok(());
        }
        let _assignment = ASSIGNMENT_LOCK.lock().await;
        let now = self.now();
        let repositories = self.repositories(system_id).await?;
        let registry = crate::device_schemas::bundled_device_schemas()
            .map_err(|_| DiscoveryApiError::Unavailable)?;
        let user = crate::device_schemas::load_user_device_schemas(
            &self.target,
            self.management.as_ref(),
            system_id,
        )
        .await
        .map_err(|_| DiscoveryApiError::Unavailable)?
        .ok_or(DiscoveryApiError::Unavailable)?;
        let channels = self.channels(system_id).await?;
        let proposals = repositories
            .discovery
            .discovery_proposals(system_id)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?;
        let reported = repositories
            .discovery
            .reported_devices(system_id)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?;
        let inverters = repositories
            .configuration
            .effective_inverters(system_id, now)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?;
        let equipment = repositories
            .configuration
            .effective_equipment(system_id, now)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?;

        for serial in serials {
            let all = device_channels(&channels, serial);
            if all.channels.is_empty() {
                continue;
            }
            let proposal = proposals
                .iter()
                .find(|proposal| proposal.device_serial == *serial && proposal.state == "open");
            let existing_inverter = inverters
                .iter()
                .find(|inverter| inverter.serial_reference.as_deref() == Some(serial.as_str()));
            let existing_equipment = equipment.iter().find(|entry| {
                entry.serial_reference.as_deref() == Some(serial.as_str())
                    && entry.equipment_kind != "inverter"
            });
            let stored = reported
                .iter()
                .find(|entry| entry.identity.device_serial == *serial)
                .map(|entry| &entry.identity);
            let kind_name = proposal
                .map(|proposal| proposal.kind.as_str())
                .or_else(|| existing_inverter.map(|_| "inverter"))
                .or_else(|| existing_equipment.map(|entry| entry.equipment_kind.as_str()))
                .or_else(|| stored.and_then(|identity| identity.kind.as_deref()))
                .unwrap_or("inverter");
            let Some(schema_kind) = DeviceSchemaKind::parse(kind_name) else {
                continue;
            };
            let manufacturer = proposal
                .and_then(|proposal| proposal.manufacturer.as_deref())
                .or_else(|| existing_inverter.and_then(|entry| entry.manufacturer.as_deref()))
                .or_else(|| existing_equipment.and_then(|entry| entry.manufacturer.as_deref()))
                .or_else(|| stored.and_then(|identity| identity.manufacturer.as_deref()));
            let model = proposal
                .and_then(|proposal| proposal.model.as_deref())
                .or_else(|| existing_inverter.and_then(|entry| entry.model.as_deref()))
                .or_else(|| existing_equipment.and_then(|entry| entry.model.as_deref()))
                .or_else(|| stored.and_then(|identity| identity.model.as_deref()));
            let schema = find_matching_schema(registry, &user, schema_kind, manufacturer, model);

            let mut device = device_channels(&channels, serial);
            device.channels.retain(|(channel, target)| {
                if channel.version != 1
                    || channel.lifecycle != "active"
                    || channel.target_kind != "unassigned"
                {
                    return false;
                }
                if let Some(schema) = schema {
                    if !schema_declares_channel(schema, &channel.channel_key) {
                        return false;
                    }
                    matches!(
                        (kind_name, target),
                        (
                            "inverter",
                            DeviceChannelTarget::Inverter { .. }
                                | DeviceChannelTarget::Tracker { .. },
                        ) | (
                            "meter",
                            DeviceChannelTarget::Device {
                                kind: DeviceChannelKind::Meter,
                                ..
                            },
                        ) | (
                            "battery",
                            DeviceChannelTarget::Device {
                                kind: DeviceChannelKind::Battery,
                                ..
                            },
                        ) | (
                            "sensor",
                            DeviceChannelTarget::Device {
                                kind: DeviceChannelKind::Sensor,
                                ..
                            },
                        )
                    )
                } else if kind_name == "inverter" {
                    standard_inverter_channel(channel)
                } else {
                    false
                }
            });
            if device.channels.is_empty() {
                continue;
            }
            device.observed.clear();
            device.reporting.clear();
            for (channel, target) in &device.channels {
                if let DeviceChannelTarget::Tracker { tracker, .. } = target {
                    device.observed.insert(*tracker);
                    if device_channel(&channel.channel_key)
                        .is_some_and(|parsed| parsed.tracker_power)
                        && channel.first_nonzero_at.is_some()
                    {
                        device.reporting.insert(*tracker);
                    }
                }
            }

            if kind_name == "inverter" {
                let mut inverter = if let Some(inverter) = existing_inverter {
                    inverter.clone()
                } else {
                    let Some(proposal) = proposal else {
                        continue;
                    };
                    let (mut record, _) = adopted_equipment(
                        system_id,
                        proposal,
                        &device.observed,
                        AdoptProposalInput {
                            name: None,
                            strings: Vec::new(),
                        },
                        now,
                    );
                    record.id = InverterId::from_uuid(proposal.id)
                        .map_err(|_| DiscoveryApiError::Unavailable)?;
                    for tracker in &mut record.trackers {
                        tracker.inverter_id = record.id;
                    }
                    record.effective_from = record.effective_from.min(measured_at);
                    record.manufacturer = proposal
                        .manufacturer
                        .clone()
                        .or_else(|| schema.map(|value| value.manufacturer.clone()));
                    record.model = proposal
                        .model
                        .clone()
                        .or_else(|| schema.map(|value| value.model.clone()));
                    if let Some(schema) = schema {
                        if record.rated_power_watts.is_none() {
                            record.rated_power_watts =
                                schema.attributes.rated_power_watts.map(i64::from);
                        }
                        if record.catalog_entry_id.is_none()
                            && let Some(entry_id) = schema.catalog_entry_id.clone()
                        {
                            record.catalog_entry_id = Some(entry_id);
                            record.catalog_revision = Some(schema.revision.clone());
                            record.value_provenance = EquipmentValueProvenance::CatalogCopied;
                        }
                    }
                    record.firmware_version = proposal.firmware.clone();
                    record.firmware_changed_at = proposal.firmware.as_ref().map(|_| now);
                    repositories
                        .configuration
                        .save_inverter_aggregate(&record)
                        .await
                        .map_err(|_| DiscoveryApiError::Unavailable)?;
                    record
                };
                for &number in &device.observed {
                    if inverter
                        .trackers
                        .iter()
                        .any(|tracker| tracker.tracker_number == number)
                    {
                        continue;
                    }
                    let tracker = repositories
                        .configuration
                        .ensure_inverter_tracker(inverter.id, number, now)
                        .await
                        .map_err(|_| DiscoveryApiError::Unavailable)?;
                    inverter.trackers.push(tracker);
                }
                let strings: Vec<_> = inverter
                    .strings
                    .iter()
                    .map(|string| (string.tracker_number, string.clone()))
                    .collect();
                self.bind_device_channels(
                    system_id,
                    &device,
                    "inverter",
                    inverter.id.as_uuid(),
                    &inverter.trackers,
                    &strings,
                    now,
                    true,
                )
                .await?;
                if let Some(proposal) = proposal {
                    repositories
                        .discovery
                        .decide_discovery_proposal(
                            system_id,
                            proposal.id,
                            "adopted",
                            Some(inverter.id.as_uuid()),
                            now,
                        )
                        .await
                        .map_err(|_| DiscoveryApiError::Unavailable)?;
                }
            } else {
                let equipment_id = if let Some(equipment) = existing_equipment {
                    equipment.id
                } else {
                    let Some(proposal) = proposal else {
                        continue;
                    };
                    let equipment = EquipmentRecord {
                        id: EquipmentId::new(),
                        system_id,
                        equipment_kind: kind_name.to_owned(),
                        name: proposal
                            .reported_name
                            .clone()
                            .unwrap_or_else(|| proposal.device_serial.clone()),
                        manufacturer: proposal
                            .manufacturer
                            .clone()
                            .or_else(|| schema.map(|value| value.manufacturer.clone())),
                        model: proposal
                            .model
                            .clone()
                            .or_else(|| schema.map(|value| value.model.clone())),
                        serial_reference: Some(proposal.device_serial.clone()),
                        capacity_watts: None,
                        meter_role: if kind_name == "meter" {
                            proposal.role.clone().or_else(|| {
                                schema.and_then(|value| value.attributes.meter_role.clone())
                            })
                        } else {
                            None
                        },
                        battery_capacity_wh: if kind_name == "battery" {
                            proposal.capacity_wh.or_else(|| {
                                schema
                                    .and_then(|value| value.attributes.capacity_wh)
                                    .map(i64::from)
                            })
                        } else {
                            None
                        },
                        effective_from: proposal.first_seen_at.min(now),
                        effective_to: None,
                        configuration: serde_json::json!({}),
                        created_at: now,
                        updated_at: now,
                    };
                    let equipment_id = equipment.id;
                    repositories
                        .configuration
                        .save_equipment(&equipment)
                        .await
                        .map_err(|_| DiscoveryApiError::Unavailable)?;
                    equipment_id
                };
                self.bind_device_channels(
                    system_id,
                    &device,
                    kind_name,
                    equipment_id.as_uuid(),
                    &[],
                    &[],
                    now,
                    true,
                )
                .await?;
                if let Some(proposal) = proposal {
                    repositories
                        .discovery
                        .decide_discovery_proposal(
                            system_id,
                            proposal.id,
                            "adopted",
                            Some(equipment_id.as_uuid()),
                            now,
                        )
                        .await
                        .map_err(|_| DiscoveryApiError::Unavailable)?;
                }
            }
        }
        Ok(())
    }

    /// Stores a decision that is only allowed from one state.
    async fn decide(
        &self,
        system_id: SystemId,
        proposal_id: Uuid,
        from: &str,
        to: &str,
    ) -> Result<(), DiscoveryApiError> {
        let repositories = self.repositories(system_id).await?;
        let proposal = Self::proposal(&repositories, system_id, proposal_id).await?;
        if proposal.state != from {
            return Err(DiscoveryApiError::Conflict(if from == "open" {
                "proposal_not_open"
            } else {
                "proposal_not_dismissed"
            }));
        }
        repositories
            .discovery
            .decide_discovery_proposal(system_id, proposal_id, to, None, self.now())
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?;
        Ok(())
    }
}

/// What the channels of one device say about it.
struct DeviceChannels<'a> {
    /// Every channel whose key names the device.
    channels: Vec<(&'a ChannelRecord, DeviceChannelTarget<'a>)>,
    /// Trackers the device has a channel for.
    observed: BTreeSet<u8>,
    /// Trackers whose power channel has reported something other than zero.
    reporting: BTreeSet<u8>,
}

/// A standard profile declares exactly which known inverter keys it supplies.
/// Version one means that no user has changed the definition or its binding.
pub(crate) fn standard_inverter_channel(channel: &ChannelRecord) -> bool {
    channel.version == 1
        && channel.lifecycle == "active"
        && channel.target_kind == "unassigned"
        && channel
            .source_profile
            .as_deref()
            .and_then(source_profile)
            .is_some_and(|profile| {
                device_channel(&channel.channel_key).is_some_and(|device| {
                    matches!(
                        device.target,
                        DeviceChannelTarget::Inverter { .. } | DeviceChannelTarget::Tracker { .. }
                    ) && profile
                        .channel_keys
                        .iter()
                        .any(|key| key.key == device.definition.key)
                })
            })
}

/// Collects the channels that belong to the device with a serial.
fn device_channels<'a>(channels: &'a [ChannelRecord], serial: &str) -> DeviceChannels<'a> {
    let mut device = DeviceChannels {
        channels: Vec::new(),
        observed: BTreeSet::new(),
        reporting: BTreeSet::new(),
    };
    for channel in channels {
        let Some(parsed) = device_channel(&channel.channel_key) else {
            continue;
        };
        if parsed.target.serial() != serial {
            continue;
        }
        if let DeviceChannelTarget::Tracker { tracker, .. } = parsed.target {
            device.observed.insert(tracker);
            if parsed.tracker_power && channel.first_nonzero_at.is_some() {
                device.reporting.insert(tracker);
            }
        }
        device.channels.push((channel, parsed.target));
    }
    device
}

/// Builds the inverter an adoption creates, with each string next to the
/// tracker it was requested for.
fn adopted_equipment(
    system_id: SystemId,
    proposal: &DiscoveryProposalRecord,
    observed_trackers: &BTreeSet<u8>,
    input: AdoptProposalInput,
    now: i64,
) -> (InverterRecord, Vec<(Option<u8>, PvStringRecord)>) {
    let inverter_id = InverterId::new();
    // The equipment is in effect since the device was first seen, so the
    // readings it already delivered fall into its period.
    let effective_from = proposal.first_seen_at.min(now);
    let strings: Vec<(Option<u8>, PvStringRecord)> = input
        .strings
        .into_iter()
        .enumerate()
        .map(|(index, string)| {
            let name = string.name.unwrap_or_else(|| {
                string.tracker.map_or_else(
                    || format!("String {}", index + 1),
                    |tracker| format!("MPPT {tracker}"),
                )
            });
            (
                string.tracker,
                PvStringRecord {
                    id: StringId::new(),
                    inverter_id,
                    name,
                    tracker_number: string.tracker,
                    // Legacy adoption capacity describes the array as a whole
                    // until the owner names its modules. Without it the
                    // string's capacity stays unknown.
                    panel_count: string.capacity_watts.map(|_| 1),
                    panel_manufacturer: None,
                    panel_model: None,
                    rated_power_watts: string.capacity_watts,
                    module_catalog_entry_id: None,
                    module_catalog_revision: None,
                    value_provenance: EquipmentValueProvenance::Manual,
                    module_specification_snapshot: None,
                    module_peak_power_watts: string.capacity_watts,
                    total_peak_power_watts: string.capacity_watts,
                    orientation_degrees: string.orientation_degrees,
                    tilt_degrees: string.tilt_degrees,
                    temperature_coefficient_ppm_per_celsius: None,
                    shading: Vec::new(),
                    effective_from,
                    effective_to: None,
                    created_at: now,
                    updated_at: now,
                },
            )
        })
        .collect();
    let record = InverterRecord {
        id: inverter_id,
        system_id,
        name: input
            .name
            .or_else(|| proposal.reported_name.clone())
            .unwrap_or_else(|| proposal.device_serial.clone()),
        manufacturer: None,
        model: proposal.model.clone(),
        serial_reference: Some(proposal.device_serial.clone()),
        rated_power_watts: None,
        catalog_entry_id: None,
        catalog_revision: None,
        value_provenance: EquipmentValueProvenance::Manual,
        specification_snapshot: None,
        effective_from,
        effective_to: None,
        created_at: now,
        updated_at: now,
        firmware_version: None,
        firmware_changed_at: None,
        trackers: observed_trackers
            .iter()
            .map(|&tracker| InverterTrackerRecord {
                id: Uuid::now_v7(),
                inverter_id,
                tracker_number: tracker,
            })
            .collect(),
        strings: strings.iter().map(|(_, string)| string.clone()).collect(),
    };
    (record, strings)
}

#[async_trait]
impl DiscoveryApiUseCases for StorageDiscoveryApi {
    /// Lists the proposals whose device still matches no inverter. An input
    /// whose power has always been zero or missing is not among the trackers.
    async fn list(
        &self,
        system_id: SystemId,
        include_dismissed: bool,
    ) -> Result<Vec<DiscoveryProposalResponse>, DiscoveryApiError> {
        let repositories = self.repositories(system_id).await?;
        let proposals = repositories
            .discovery
            .discovery_proposals(system_id)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?;
        if proposals.is_empty() {
            return Ok(Vec::new());
        }
        let serials = repositories
            .discovery
            .inverter_serials(system_id, self.now())
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?;
        let channels = self.channels(system_id).await?;
        Ok(proposals
            .into_iter()
            .filter(|proposal| {
                (proposal.state == "open" || (include_dismissed && proposal.state == "dismissed"))
                    && !serials.contains(&proposal.device_serial)
            })
            .map(|proposal| {
                let device = device_channels(&channels, &proposal.device_serial);
                DiscoveryProposalResponse {
                    id: proposal.id,
                    trackers: device.reporting.into_iter().collect(),
                    channel_count: u64::try_from(device.channels.len()).unwrap_or(u64::MAX),
                    device_serial: proposal.device_serial,
                    kind: proposal.kind,
                    manufacturer: proposal.manufacturer,
                    reported_name: proposal.reported_name,
                    model: proposal.model,
                    firmware: proposal.firmware,
                    role: proposal.role,
                    capacity_wh: proposal.capacity_wh,
                    state: proposal.state,
                    first_seen_at_epoch_millis: proposal.first_seen_at,
                    last_seen_at_epoch_millis: proposal.last_seen_at,
                }
            })
            .collect())
    }

    /// Creates the inverter with the requested strings, binds the device's
    /// unassigned channels and marks the proposal as adopted.
    ///
    /// A tracker's channels go to the string created for it; every other
    /// channel of the device goes to the inverter. A channel that was bound by
    /// hand keeps its binding.
    #[allow(clippy::too_many_lines)]
    async fn adopt(
        &self,
        system_id: SystemId,
        proposal_id: Uuid,
        input: AdoptProposalInput,
    ) -> Result<AdoptedEquipmentResponse, DiscoveryApiError> {
        let _assignment = ASSIGNMENT_LOCK.lock().await;
        let now = self.now();
        let repositories = self.repositories(system_id).await?;
        let proposal = Self::proposal(&repositories, system_id, proposal_id).await?;
        if proposal.state != "open" {
            return Err(DiscoveryApiError::Conflict("proposal_not_open"));
        }
        if repositories
            .discovery
            .inverter_serials(system_id, now)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?
            .contains(&proposal.device_serial)
        {
            return Err(DiscoveryApiError::Conflict("inverter_exists"));
        }
        let channels = self.channels(system_id).await?;
        let device = device_channels(&channels, &proposal.device_serial);
        let kind = proposal.kind.as_str();
        if kind != "inverter" && !input.strings.is_empty() {
            return Err(DiscoveryApiError::InvalidInput("strings"));
        }
        if input
            .strings
            .iter()
            .filter_map(|string| string.tracker)
            .any(|tracker| !device.observed.contains(&tracker))
        {
            return Err(DiscoveryApiError::InvalidInput("strings.tracker"));
        }

        let (equipment_id, inverter_id, strings, trackers, bind_kind) = if kind == "inverter" {
            let (record, strings) =
                adopted_equipment(system_id, &proposal, &device.observed, input, now);
            let inverter_id = record.id;
            let trackers = record.trackers.clone();
            repositories
                .configuration
                .save_inverter_aggregate(&record)
                .await
                .map_err(|error| match error {
                    AccountRepositoryError::InvalidRecord(_)
                    | AccountRepositoryError::InvalidEffectiveRange => {
                        DiscoveryApiError::InvalidInput("strings")
                    }
                    _ => DiscoveryApiError::Unavailable,
                })?;
            (
                inverter_id.as_uuid(),
                Some(inverter_id),
                strings,
                trackers,
                "inverter",
            )
        } else {
            let equipment = EquipmentRecord {
                id: EquipmentId::new(),
                system_id,
                equipment_kind: kind.to_owned(),
                name: input
                    .name
                    .or_else(|| proposal.reported_name.clone())
                    .unwrap_or_else(|| proposal.device_serial.clone()),
                manufacturer: proposal.manufacturer.clone(),
                model: proposal.model.clone(),
                serial_reference: Some(proposal.device_serial.clone()),
                capacity_watts: None,
                meter_role: if kind == "meter" {
                    proposal.role.clone()
                } else {
                    None
                },
                battery_capacity_wh: if kind == "battery" {
                    proposal.capacity_wh
                } else {
                    None
                },
                effective_from: proposal.first_seen_at.min(now),
                effective_to: None,
                configuration: serde_json::json!({}),
                created_at: now,
                updated_at: now,
            };
            let equipment_id = equipment.id;
            repositories
                .configuration
                .save_equipment(&equipment)
                .await
                .map_err(|_| DiscoveryApiError::Unavailable)?;
            (equipment_id.as_uuid(), None, Vec::new(), Vec::new(), kind)
        };

        let bound_channels = self
            .bind_device_channels(
                system_id,
                &device,
                bind_kind,
                equipment_id,
                &trackers,
                &strings,
                now,
                false,
            )
            .await?;
        repositories
            .discovery
            .decide_discovery_proposal(system_id, proposal_id, "adopted", Some(equipment_id), now)
            .await
            .map_err(|_| DiscoveryApiError::Unavailable)?;
        Ok(AdoptedEquipmentResponse {
            equipment_id,
            kind: kind.to_owned(),
            inverter_id: inverter_id.map(InverterId::as_uuid),
            strings: strings
                .into_iter()
                .map(|(tracker, string)| AdoptedStringResponse {
                    string_id: string.id.as_uuid(),
                    tracker,
                    name: string.name,
                })
                .collect(),
            bound_channels,
        })
    }

    /// Dismisses an open proposal so the device is not proposed again.
    async fn dismiss(
        &self,
        system_id: SystemId,
        proposal_id: Uuid,
    ) -> Result<(), DiscoveryApiError> {
        self.decide(system_id, proposal_id, "open", "dismissed")
            .await
    }

    /// Opens a dismissed proposal again.
    async fn reset(&self, system_id: SystemId, proposal_id: Uuid) -> Result<(), DiscoveryApiError> {
        self.decide(system_id, proposal_id, "dismissed", "open")
            .await
    }
}
