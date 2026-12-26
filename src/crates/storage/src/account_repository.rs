//! Account-owned configuration repositories with shared effective-date semantics.

use std::collections::BTreeSet;
#[cfg(feature = "postgres")]
use std::fmt;

use async_trait::async_trait;
use pvlog_domain::{
    AccountId, AuditEventId, ChannelId, EquipmentId, EquipmentValueProvenance, InverterId,
    InverterSpecificationSnapshot, SolarModuleSpecificationSnapshot, StringId, StringShading,
    SystemId, TEMPERATURE_COEFFICIENT_PPM_RANGE, TariffId,
};
use serde_json::Value;
use sqlx::{Connection as _, Row as _};
use thiserror::Error;
use uuid::Uuid;

#[cfg(feature = "sqlite")]
use crate::RoutedSqliteSystem;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SystemConfigurationRecord {
    pub id: SystemId,
    pub name: String,
    pub description: String,
    pub timezone: String,
    pub visibility: String,
    pub lifecycle: String,
    pub status_interval_seconds: i64,
    pub power_calculation_mode: String,
    pub net_calculation_mode: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EquipmentRecord {
    pub id: EquipmentId,
    pub system_id: SystemId,
    pub equipment_kind: String,
    pub name: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub serial_reference: Option<String>,
    pub capacity_watts: Option<i64>,
    pub meter_role: Option<String>,
    pub battery_capacity_wh: Option<i64>,
    pub effective_from: i64,
    pub effective_to: Option<i64>,
    pub configuration: Value,
    pub created_at: i64,
    pub updated_at: i64,
}

/// One MPPT tracker of an inverter, independent of any configured string.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct InverterTrackerRecord {
    pub id: Uuid,
    pub inverter_id: InverterId,
    pub tracker_number: u8,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct InverterRecord {
    pub id: InverterId,
    pub system_id: SystemId,
    pub name: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub serial_reference: Option<String>,
    pub rated_power_watts: Option<i64>,
    pub catalog_entry_id: Option<String>,
    pub catalog_revision: Option<String>,
    pub value_provenance: EquipmentValueProvenance,
    pub specification_snapshot: Option<InverterSpecificationSnapshot>,
    pub effective_from: i64,
    pub effective_to: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    /// Firmware the device last reported. Saving an inverter never writes it;
    /// it changes only when a source reports the device's identity.
    pub firmware_version: Option<String>,
    /// When a firmware version different from the previous one was reported.
    pub firmware_changed_at: Option<i64>,
    pub trackers: Vec<InverterTrackerRecord>,
    pub strings: Vec<PvStringRecord>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PvStringRecord {
    pub id: StringId,
    pub inverter_id: InverterId,
    pub name: String,
    /// Tracker number this string is connected to; several strings may share one.
    pub tracker_number: Option<u8>,
    pub panel_count: Option<u32>,
    pub panel_manufacturer: Option<String>,
    pub panel_model: Option<String>,
    /// Derived string peak power; absent unless module count and peak power are known.
    pub rated_power_watts: Option<i64>,
    pub module_catalog_entry_id: Option<String>,
    pub module_catalog_revision: Option<String>,
    pub value_provenance: EquipmentValueProvenance,
    pub module_specification_snapshot: Option<SolarModuleSpecificationSnapshot>,
    pub module_peak_power_watts: Option<i64>,
    pub total_peak_power_watts: Option<i64>,
    pub orientation_degrees: Option<u16>,
    pub tilt_degrees: Option<u8>,
    /// Power temperature coefficient in ppm per degree Celsius.
    pub temperature_coefficient_ppm_per_celsius: Option<i32>,
    /// Recurring daily shading entries.
    pub shading: Vec<StringShading>,
    pub effective_from: i64,
    pub effective_to: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TariffRecord {
    pub id: TariffId,
    pub system_id: SystemId,
    pub name: String,
    pub direction: String,
    pub currency_code: String,
    pub minor_units_per_kwh: i64,
    pub schedule: Value,
    pub effective_from: i64,
    pub effective_to: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ChannelDefinitionRecord {
    pub id: ChannelId,
    pub system_id: SystemId,
    pub channel_key: String,
    pub display_name: String,
    pub data_type: String,
    pub unit: String,
    pub scale: i32,
    pub minimum_value: Option<i64>,
    pub maximum_value: Option<i64>,
    pub lifecycle: String,
    pub effective_from: i64,
    pub effective_to: Option<i64>,
    pub display: Value,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AccountAuditRecord {
    pub id: AuditEventId,
    pub occurred_at: i64,
    pub request_id: Option<Uuid>,
    pub actor_type: String,
    pub actor_id: Option<Uuid>,
    pub action: String,
    pub target_type: String,
    pub target_id: Option<Uuid>,
    pub outcome: String,
    pub previous_event_hash: Option<[u8; 32]>,
    pub event_hash: [u8; 32],
    pub safe_metadata: Value,
}

#[async_trait]
pub trait AccountConfigurationRepository: Send + Sync {
    fn account_id(&self) -> AccountId;
    async fn save_system(
        &self,
        record: &SystemConfigurationRecord,
    ) -> Result<(), AccountRepositoryError>;
    async fn system(
        &self,
        system_id: SystemId,
    ) -> Result<Option<SystemConfigurationRecord>, AccountRepositoryError>;
    async fn save_inverter_aggregate(
        &self,
        record: &InverterRecord,
    ) -> Result<(), AccountRepositoryError>;
    async fn delete_inverter_aggregate(
        &self,
        system_id: SystemId,
        inverter_id: InverterId,
    ) -> Result<bool, AccountRepositoryError>;
    /// Lists every string of an inverter regardless of its effective period, so
    /// a save can tell a known string from an invented identifier.
    async fn inverter_string_ids(
        &self,
        inverter_id: InverterId,
    ) -> Result<Vec<StringId>, AccountRepositoryError>;
    async fn effective_inverters(
        &self,
        system_id: SystemId,
        at: i64,
    ) -> Result<Vec<InverterRecord>, AccountRepositoryError>;
    /// Adds an observed tracker without replacing the inverter's configuration.
    async fn ensure_inverter_tracker(
        &self,
        inverter_id: InverterId,
        tracker_number: u8,
        now: i64,
    ) -> Result<InverterTrackerRecord, AccountRepositoryError>;
    async fn save_equipment(&self, record: &EquipmentRecord) -> Result<(), AccountRepositoryError>;
    async fn effective_equipment(
        &self,
        system_id: SystemId,
        at: i64,
    ) -> Result<Vec<EquipmentRecord>, AccountRepositoryError>;
    async fn delete_equipment(
        &self,
        system_id: SystemId,
        equipment_id: EquipmentId,
    ) -> Result<bool, AccountRepositoryError>;
    async fn save_tariff(&self, record: &TariffRecord) -> Result<(), AccountRepositoryError>;
    async fn effective_tariff(
        &self,
        system_id: SystemId,
        direction: &str,
        at: i64,
    ) -> Result<Option<TariffRecord>, AccountRepositoryError>;
    async fn save_channel(
        &self,
        record: &ChannelDefinitionRecord,
    ) -> Result<(), AccountRepositoryError>;
    async fn effective_channel(
        &self,
        system_id: SystemId,
        channel_key: &str,
        at: i64,
    ) -> Result<Option<ChannelDefinitionRecord>, AccountRepositoryError>;
    async fn append_audit(&self, record: &AccountAuditRecord)
    -> Result<(), AccountRepositoryError>;
    async fn audit(&self, limit: u32) -> Result<Vec<AccountAuditRecord>, AccountRepositoryError>;
}

#[cfg(feature = "sqlite")]
#[derive(Clone, Debug)]
pub struct SqliteAccountConfigurationRepository {
    account: RoutedSqliteSystem,
}

#[cfg(feature = "sqlite")]
impl SqliteAccountConfigurationRepository {
    #[must_use]
    pub fn new(account: RoutedSqliteSystem) -> Self {
        Self { account }
    }
}

#[cfg(feature = "postgres")]
#[derive(Clone)]
pub struct PostgresAccountConfigurationRepository {
    url: String,
    account_id: AccountId,
}

#[cfg(feature = "postgres")]
impl PostgresAccountConfigurationRepository {
    #[must_use]
    pub fn new(url: String, account_id: AccountId) -> Self {
        Self { url, account_id }
    }

    async fn connection(&self) -> Result<crate::PostgresConnection, sqlx::Error> {
        crate::postgres_connection(&self.url).await
    }
}

#[cfg(feature = "postgres")]
impl fmt::Debug for PostgresAccountConfigurationRepository {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("PostgresAccountConfigurationRepository")
            .field("url", &"[REDACTED]")
            .field("account_id", &self.account_id)
            .finish()
    }
}

#[cfg(feature = "sqlite")]
#[async_trait]
impl AccountConfigurationRepository for SqliteAccountConfigurationRepository {
    fn account_id(&self) -> AccountId {
        self.account.account_id()
    }

    async fn save_system(
        &self,
        record: &SystemConfigurationRecord,
    ) -> Result<(), AccountRepositoryError> {
        validate_system(record)?;
        let mut writer = self.account.acquire_writer().await?;
        sqlx::query("INSERT INTO systems (id,name,description,timezone,visibility,lifecycle,status_interval_seconds,power_calculation_mode,net_calculation_mode,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,timezone=excluded.timezone,visibility=excluded.visibility,lifecycle=excluded.lifecycle,status_interval_seconds=excluded.status_interval_seconds,power_calculation_mode=excluded.power_calculation_mode,net_calculation_mode=excluded.net_calculation_mode,updated_at=excluded.updated_at,version=version+1").bind(blob(record.id.as_uuid())).bind(&record.name).bind(&record.description).bind(&record.timezone).bind(&record.visibility).bind(&record.lifecycle).bind(record.status_interval_seconds).bind(&record.power_calculation_mode).bind(&record.net_calculation_mode).bind(record.created_at).bind(record.updated_at).execute(writer.connection()).await?;
        Ok(())
    }
    async fn system(
        &self,
        id: SystemId,
    ) -> Result<Option<SystemConfigurationRecord>, AccountRepositoryError> {
        let mut connection = self.account.acquire().await?;
        let row=sqlx::query("SELECT id,name,description,timezone,visibility,lifecycle,status_interval_seconds,power_calculation_mode,net_calculation_mode,created_at,updated_at FROM systems WHERE id=?").bind(blob(id.as_uuid())).fetch_optional(&mut *connection).await?;
        row.map(|row| sqlite_system(&row)).transpose()
    }
    #[allow(clippy::too_many_lines)]
    async fn save_inverter_aggregate(
        &self,
        record: &InverterRecord,
    ) -> Result<(), AccountRepositoryError> {
        validate_inverter(record)?;
        let mut writer = self.account.acquire_writer().await?;
        let mut transaction = writer.connection().begin().await?;
        sqlx::query("INSERT INTO inverters (id,system_id,name,manufacturer,model,serial_reference,rated_power_watts,catalog_entry_id,catalog_revision,value_provenance,specification_snapshot_json,effective_from,effective_to,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET system_id=excluded.system_id,name=excluded.name,manufacturer=excluded.manufacturer,model=excluded.model,serial_reference=excluded.serial_reference,rated_power_watts=excluded.rated_power_watts,catalog_entry_id=excluded.catalog_entry_id,catalog_revision=excluded.catalog_revision,value_provenance=excluded.value_provenance,specification_snapshot_json=excluded.specification_snapshot_json,effective_from=excluded.effective_from,effective_to=excluded.effective_to,updated_at=excluded.updated_at,version=version+1")
            .bind(blob(record.id.as_uuid())).bind(blob(record.system_id.as_uuid())).bind(&record.name)
            .bind(&record.manufacturer).bind(&record.model).bind(&record.serial_reference)
            .bind(record.rated_power_watts).bind(&record.catalog_entry_id).bind(&record.catalog_revision)
            .bind(provenance_name(record.value_provenance))
            .bind(record.specification_snapshot.as_ref().map(serde_json::to_string).transpose()?)
            .bind(record.effective_from).bind(record.effective_to)
            .bind(record.created_at).bind(record.updated_at).execute(&mut *transaction).await?;
        // Strings keep their identifier across saves: channels and forecast
        // settings refer to it. Only strings left out of the save are removed.
        let stored: Vec<Vec<u8>> =
            sqlx::query_scalar("SELECT id FROM pv_strings WHERE inverter_id=?")
                .bind(blob(record.id.as_uuid()))
                .fetch_all(&mut *transaction)
                .await?;
        for string in &record.strings {
            let foreign: Option<i64> =
                sqlx::query_scalar("SELECT 1 FROM pv_strings WHERE id=? AND inverter_id<>?")
                    .bind(blob(string.id.as_uuid()))
                    .bind(blob(record.id.as_uuid()))
                    .fetch_optional(&mut *transaction)
                    .await?;
            if foreign.is_some() {
                return Err(AccountRepositoryError::InvalidRecord("PV string"));
            }
        }
        for removed in stored.iter().filter(|id| {
            !record
                .strings
                .iter()
                .any(|string| string.id.as_uuid().as_bytes().as_slice() == id.as_slice())
        }) {
            sqlx::query(
                "UPDATE channel_definitions SET target_kind='unassigned',target_id=NULL \
                 WHERE target_kind='string' AND target_id=?",
            )
            .bind(removed)
            .execute(&mut *transaction)
            .await?;
            sqlx::query("DELETE FROM pv_strings WHERE id=?")
                .bind(removed)
                .execute(&mut *transaction)
                .await?;
        }
        // Trackers are stable by number: a save keeps the identifier already
        // stored for a number and removes numbers the save left out.
        let retained_trackers: BTreeSet<i64> = record
            .trackers
            .iter()
            .map(|tracker| i64::from(tracker.tracker_number))
            .chain(
                record
                    .strings
                    .iter()
                    .filter_map(|string| string.tracker_number.map(i64::from)),
            )
            .collect();
        let stored_trackers: Vec<(Vec<u8>, i64)> =
            sqlx::query_as("SELECT id,tracker_number FROM inverter_trackers WHERE inverter_id=?")
                .bind(blob(record.id.as_uuid()))
                .fetch_all(&mut *transaction)
                .await?;
        for (id, number) in &stored_trackers {
            if !retained_trackers.contains(number) {
                sqlx::query("DELETE FROM inverter_trackers WHERE id=?")
                    .bind(id)
                    .execute(&mut *transaction)
                    .await?;
            }
        }
        for tracker in &record.trackers {
            if stored_trackers
                .iter()
                .any(|(_, number)| *number == i64::from(tracker.tracker_number))
            {
                continue;
            }
            sqlx::query(
                "INSERT INTO inverter_trackers (id,inverter_id,tracker_number) \
                 VALUES (?,?,?) ON CONFLICT(inverter_id,tracker_number) DO NOTHING",
            )
            .bind(blob(tracker.id))
            .bind(blob(record.id.as_uuid()))
            .bind(i64::from(tracker.tracker_number))
            .execute(&mut *transaction)
            .await?;
        }
        for number in &retained_trackers {
            if stored_trackers.iter().any(|(_, stored)| stored == number)
                || record
                    .trackers
                    .iter()
                    .any(|tracker| i64::from(tracker.tracker_number) == *number)
            {
                continue;
            }
            sqlx::query(
                "INSERT INTO inverter_trackers (id,inverter_id,tracker_number) \
                 VALUES (?,?,?) ON CONFLICT(inverter_id,tracker_number) DO NOTHING",
            )
            .bind(blob(Uuid::now_v7()))
            .bind(blob(record.id.as_uuid()))
            .bind(number)
            .execute(&mut *transaction)
            .await?;
        }
        for string in &record.strings {
            sqlx::query("INSERT INTO pv_strings (id,inverter_id,name,tracker_number,panel_count,panel_manufacturer,panel_model,rated_power_watts,module_catalog_entry_id,module_catalog_revision,value_provenance,module_specification_snapshot_json,module_peak_power_watts,total_peak_power_watts,orientation_degrees,tilt_degrees,temperature_coefficient_ppm_per_celsius,shading_json,effective_from,effective_to,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,tracker_number=excluded.tracker_number,panel_count=excluded.panel_count,panel_manufacturer=excluded.panel_manufacturer,panel_model=excluded.panel_model,rated_power_watts=excluded.rated_power_watts,module_catalog_entry_id=excluded.module_catalog_entry_id,module_catalog_revision=excluded.module_catalog_revision,value_provenance=excluded.value_provenance,module_specification_snapshot_json=excluded.module_specification_snapshot_json,module_peak_power_watts=excluded.module_peak_power_watts,total_peak_power_watts=excluded.total_peak_power_watts,orientation_degrees=excluded.orientation_degrees,tilt_degrees=excluded.tilt_degrees,temperature_coefficient_ppm_per_celsius=excluded.temperature_coefficient_ppm_per_celsius,shading_json=excluded.shading_json,effective_from=excluded.effective_from,effective_to=excluded.effective_to,updated_at=excluded.updated_at,version=pv_strings.version+1")
                .bind(blob(string.id.as_uuid())).bind(blob(string.inverter_id.as_uuid()))
                .bind(&string.name).bind(string.tracker_number.map(i64::from))
                .bind(string.panel_count.map(i64::from)).bind(&string.panel_manufacturer)
                .bind(&string.panel_model).bind(string.rated_power_watts).bind(&string.module_catalog_entry_id)
                .bind(&string.module_catalog_revision).bind(provenance_name(string.value_provenance))
                .bind(string.module_specification_snapshot.as_ref().map(serde_json::to_string).transpose()?)
                .bind(string.module_peak_power_watts).bind(string.total_peak_power_watts)
                .bind(string.orientation_degrees.map(i64::from)).bind(string.tilt_degrees.map(i64::from))
                .bind(string.temperature_coefficient_ppm_per_celsius)
                .bind(serde_json::to_string(&string.shading)?)
                .bind(string.effective_from).bind(string.effective_to).bind(string.created_at)
                .bind(string.updated_at).execute(&mut *transaction).await?;
        }
        transaction.commit().await?;
        Ok(())
    }
    async fn effective_inverters(
        &self,
        system_id: SystemId,
        at: i64,
    ) -> Result<Vec<InverterRecord>, AccountRepositoryError> {
        let mut connection = self.account.acquire().await?;
        let rows = sqlx::query("SELECT id,system_id,name,manufacturer,model,serial_reference,rated_power_watts,catalog_entry_id,catalog_revision,value_provenance,specification_snapshot_json,effective_from,effective_to,created_at,updated_at,firmware_version,firmware_changed_at FROM inverters WHERE system_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>?) ORDER BY effective_from,id")
            .bind(blob(system_id.as_uuid())).bind(at).bind(at).fetch_all(&mut *connection).await?;
        let mut records = Vec::with_capacity(rows.len());
        for row in &rows {
            let mut inverter = sqlite_inverter(row)?;
            let trackers = sqlx::query(
                "SELECT id,inverter_id,tracker_number FROM inverter_trackers \
                 WHERE inverter_id=? ORDER BY tracker_number",
            )
            .bind(blob(inverter.id.as_uuid()))
            .fetch_all(&mut *connection)
            .await?;
            inverter.trackers = trackers
                .iter()
                .map(sqlite_tracker)
                .collect::<Result<_, _>>()?;
            let strings = sqlx::query("SELECT id,inverter_id,name,tracker_number,panel_count,panel_manufacturer,panel_model,rated_power_watts,module_catalog_entry_id,module_catalog_revision,value_provenance,module_specification_snapshot_json,module_peak_power_watts,total_peak_power_watts,orientation_degrees,tilt_degrees,temperature_coefficient_ppm_per_celsius,shading_json,effective_from,effective_to,created_at,updated_at FROM pv_strings WHERE inverter_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>?) ORDER BY effective_from,id")
                .bind(blob(inverter.id.as_uuid())).bind(at).bind(at).fetch_all(&mut *connection).await?;
            inverter.strings = strings
                .iter()
                .map(sqlite_pv_string)
                .collect::<Result<_, _>>()?;
            records.push(inverter);
        }
        Ok(records)
    }
    async fn delete_inverter_aggregate(
        &self,
        system_id: SystemId,
        inverter_id: InverterId,
    ) -> Result<bool, AccountRepositoryError> {
        let mut writer = self.account.acquire_writer().await?;
        let result = sqlx::query("DELETE FROM inverters WHERE id=? AND system_id=?")
            .bind(blob(inverter_id.as_uuid()))
            .bind(blob(system_id.as_uuid()))
            .execute(writer.connection())
            .await?;
        Ok(result.rows_affected() == 1)
    }
    async fn inverter_string_ids(
        &self,
        inverter_id: InverterId,
    ) -> Result<Vec<StringId>, AccountRepositoryError> {
        let mut connection = self.account.acquire().await?;
        sqlx::query_scalar::<_, Vec<u8>>("SELECT id FROM pv_strings WHERE inverter_id=?")
            .bind(blob(inverter_id.as_uuid()))
            .fetch_all(&mut *connection)
            .await?
            .into_iter()
            .map(|id| sqlite_id(id, StringId::from_uuid))
            .collect()
    }
    async fn ensure_inverter_tracker(
        &self,
        inverter_id: InverterId,
        tracker_number: u8,
        now: i64,
    ) -> Result<InverterTrackerRecord, AccountRepositoryError> {
        let mut writer = self.account.acquire_writer().await?;
        let mut transaction = writer.connection().begin().await?;
        let inserted = sqlx::query("INSERT INTO inverter_trackers (id,inverter_id,tracker_number) VALUES (?,?,?) ON CONFLICT(inverter_id,tracker_number) DO NOTHING")
            .bind(blob(Uuid::now_v7())).bind(blob(inverter_id.as_uuid())).bind(i64::from(tracker_number))
            .execute(&mut *transaction).await?;
        if inserted.rows_affected() > 0 {
            sqlx::query("UPDATE inverters SET version=version+1,updated_at=? WHERE id=?")
                .bind(now)
                .bind(blob(inverter_id.as_uuid()))
                .execute(&mut *transaction)
                .await?;
        }
        let raw: Vec<u8> = sqlx::query_scalar(
            "SELECT id FROM inverter_trackers WHERE inverter_id=? AND tracker_number=?",
        )
        .bind(blob(inverter_id.as_uuid()))
        .bind(i64::from(tracker_number))
        .fetch_one(&mut *transaction)
        .await?;
        transaction.commit().await?;
        let id = Uuid::from_slice(&raw).map_err(|_| AccountRepositoryError::InvalidStoredValue)?;
        Ok(InverterTrackerRecord {
            id,
            inverter_id,
            tracker_number,
        })
    }

    async fn save_equipment(&self, r: &EquipmentRecord) -> Result<(), AccountRepositoryError> {
        validate_range(r.effective_from, r.effective_to)?;
        let mut writer = self.account.acquire_writer().await?;
        sqlx::query("INSERT INTO equipment (id,system_id,equipment_kind,name,manufacturer,model,serial_reference,capacity_watts,meter_role,battery_capacity_wh,effective_from,effective_to,configuration_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,manufacturer=excluded.manufacturer,model=excluded.model,serial_reference=excluded.serial_reference,capacity_watts=excluded.capacity_watts,meter_role=excluded.meter_role,battery_capacity_wh=excluded.battery_capacity_wh,effective_from=excluded.effective_from,effective_to=excluded.effective_to,configuration_json=excluded.configuration_json,updated_at=excluded.updated_at,version=version+1")
            .bind(blob(r.id.as_uuid())).bind(blob(r.system_id.as_uuid())).bind(&r.equipment_kind)
            .bind(&r.name).bind(&r.manufacturer).bind(&r.model).bind(&r.serial_reference)
            .bind(r.capacity_watts).bind(&r.meter_role).bind(r.battery_capacity_wh)
            .bind(r.effective_from).bind(r.effective_to).bind(serde_json::to_string(&r.configuration)?)
            .bind(r.created_at).bind(r.updated_at).execute(writer.connection()).await?;
        Ok(())
    }
    async fn effective_equipment(
        &self,
        system_id: SystemId,
        at: i64,
    ) -> Result<Vec<EquipmentRecord>, AccountRepositoryError> {
        let mut connection = self.account.acquire().await?;
        let rows=sqlx::query("SELECT id,system_id,equipment_kind,name,manufacturer,model,serial_reference,capacity_watts,meter_role,battery_capacity_wh,effective_from,effective_to,configuration_json,created_at,updated_at FROM equipment WHERE system_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>?) ORDER BY effective_from,id").bind(blob(system_id.as_uuid())).bind(at).bind(at).fetch_all(&mut *connection).await?;
        rows.iter().map(sqlite_equipment).collect()
    }
    async fn delete_equipment(
        &self,
        system_id: SystemId,
        equipment_id: EquipmentId,
    ) -> Result<bool, AccountRepositoryError> {
        let mut writer = self.account.acquire_writer().await?;
        sqlx::query(
            "UPDATE channel_definitions SET target_kind='unassigned',target_id=NULL \
             WHERE target_id=? AND system_id=?",
        )
        .bind(blob(equipment_id.as_uuid()))
        .bind(blob(system_id.as_uuid()))
        .execute(writer.connection())
        .await?;
        let deleted = sqlx::query("DELETE FROM equipment WHERE id=? AND system_id=?")
            .bind(blob(equipment_id.as_uuid()))
            .bind(blob(system_id.as_uuid()))
            .execute(writer.connection())
            .await?
            .rows_affected();
        Ok(deleted == 1)
    }
    async fn save_tariff(&self, r: &TariffRecord) -> Result<(), AccountRepositoryError> {
        validate_range(r.effective_from, r.effective_to)?;
        let mut writer = self.account.acquire_writer().await?;
        sqlx::query("INSERT INTO tariffs (id,system_id,name,direction,currency_code,minor_units_per_kwh,schedule_json,effective_from,effective_to,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,direction=excluded.direction,currency_code=excluded.currency_code,minor_units_per_kwh=excluded.minor_units_per_kwh,schedule_json=excluded.schedule_json,effective_from=excluded.effective_from,effective_to=excluded.effective_to,updated_at=excluded.updated_at,version=version+1").bind(blob(r.id.as_uuid())).bind(blob(r.system_id.as_uuid())).bind(&r.name).bind(&r.direction).bind(&r.currency_code).bind(r.minor_units_per_kwh).bind(serde_json::to_string(&r.schedule)?).bind(r.effective_from).bind(r.effective_to).bind(r.created_at).bind(r.updated_at).execute(writer.connection()).await?;
        Ok(())
    }
    async fn effective_tariff(
        &self,
        system_id: SystemId,
        direction: &str,
        at: i64,
    ) -> Result<Option<TariffRecord>, AccountRepositoryError> {
        let mut connection = self.account.acquire().await?;
        let row=sqlx::query("SELECT id,system_id,name,direction,currency_code,minor_units_per_kwh,schedule_json,effective_from,effective_to,created_at,updated_at FROM tariffs WHERE system_id=? AND direction=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>?) ORDER BY effective_from DESC,id DESC LIMIT 1").bind(blob(system_id.as_uuid())).bind(direction).bind(at).bind(at).fetch_optional(&mut *connection).await?;
        row.map(|row| sqlite_tariff(&row)).transpose()
    }
    async fn save_channel(
        &self,
        r: &ChannelDefinitionRecord,
    ) -> Result<(), AccountRepositoryError> {
        validate_range(r.effective_from, r.effective_to)?;
        let mut writer = self.account.acquire_writer().await?;
        sqlx::query("INSERT INTO channel_definitions (id,system_id,channel_key,display_name,data_type,unit,scale,minimum_value,maximum_value,lifecycle,effective_from,effective_to,display_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name,data_type=excluded.data_type,unit=excluded.unit,scale=excluded.scale,minimum_value=excluded.minimum_value,maximum_value=excluded.maximum_value,lifecycle=excluded.lifecycle,effective_from=excluded.effective_from,effective_to=excluded.effective_to,display_json=excluded.display_json,updated_at=excluded.updated_at,version=version+1").bind(blob(r.id.as_uuid())).bind(blob(r.system_id.as_uuid())).bind(&r.channel_key).bind(&r.display_name).bind(&r.data_type).bind(&r.unit).bind(r.scale).bind(r.minimum_value).bind(r.maximum_value).bind(&r.lifecycle).bind(r.effective_from).bind(r.effective_to).bind(serde_json::to_string(&r.display)?).bind(r.created_at).bind(r.updated_at).execute(writer.connection()).await?;
        Ok(())
    }
    async fn effective_channel(
        &self,
        system_id: SystemId,
        key: &str,
        at: i64,
    ) -> Result<Option<ChannelDefinitionRecord>, AccountRepositoryError> {
        let mut connection = self.account.acquire().await?;
        let row=sqlx::query("SELECT id,system_id,channel_key,display_name,data_type,unit,scale,minimum_value,maximum_value,lifecycle,effective_from,effective_to,display_json,created_at,updated_at FROM channel_definitions WHERE system_id=? AND channel_key=? AND lifecycle='active' AND effective_from<=? AND (effective_to IS NULL OR effective_to>?) LIMIT 1").bind(blob(system_id.as_uuid())).bind(key).bind(at).bind(at).fetch_optional(&mut *connection).await?;
        row.map(|row| sqlite_channel(&row)).transpose()
    }
    async fn append_audit(&self, r: &AccountAuditRecord) -> Result<(), AccountRepositoryError> {
        validate_audit(r)?;
        // The audit trail is account-wide and lives in management.
        let mut management = self.account.management().await?;
        sqlx::query("INSERT INTO account_audit_events (id,account_id,occurred_at,request_id,actor_type,actor_id,action,target_type,target_id,outcome,previous_event_hash,event_hash,safe_metadata_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(blob(r.id.as_uuid())).bind(blob(self.account.account_id().as_uuid())).bind(r.occurred_at).bind(r.request_id.map(blob)).bind(&r.actor_type).bind(r.actor_id.map(blob)).bind(&r.action).bind(&r.target_type).bind(r.target_id.map(blob)).bind(&r.outcome).bind(r.previous_event_hash.map(|h|h.to_vec())).bind(r.event_hash.as_slice()).bind(serde_json::to_string(&r.safe_metadata)?).execute(&mut *management).await?;
        Ok(())
    }
    async fn audit(&self, limit: u32) -> Result<Vec<AccountAuditRecord>, AccountRepositoryError> {
        let mut management = self.account.management().await?;
        let rows=sqlx::query("SELECT id,occurred_at,request_id,actor_type,actor_id,action,target_type,target_id,outcome,previous_event_hash,event_hash,safe_metadata_json FROM account_audit_events WHERE account_id=? ORDER BY occurred_at DESC,id DESC LIMIT ?").bind(blob(self.account.account_id().as_uuid())).bind(limit).fetch_all(&mut *management).await?;
        rows.iter().map(sqlite_audit).collect()
    }
}

#[cfg(feature = "postgres")]
#[async_trait]
impl AccountConfigurationRepository for PostgresAccountConfigurationRepository {
    fn account_id(&self) -> AccountId {
        self.account_id
    }
    async fn save_system(
        &self,
        r: &SystemConfigurationRecord,
    ) -> Result<(), AccountRepositoryError> {
        validate_system(r)?;
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO account_data.systems (account_id,id,name,description,timezone,visibility,lifecycle,status_interval_seconds,power_calculation_mode,net_calculation_mode,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name,description=excluded.description,timezone=excluded.timezone,visibility=excluded.visibility,lifecycle=excluded.lifecycle,status_interval_seconds=excluded.status_interval_seconds,power_calculation_mode=excluded.power_calculation_mode,net_calculation_mode=excluded.net_calculation_mode,updated_at=excluded.updated_at,version=account_data.systems.version+1").bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(&r.name).bind(&r.description).bind(&r.timezone).bind(&r.visibility).bind(&r.lifecycle).bind(r.status_interval_seconds).bind(&r.power_calculation_mode).bind(&r.net_calculation_mode).bind(r.created_at).bind(r.updated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn system(
        &self,
        id: SystemId,
    ) -> Result<Option<SystemConfigurationRecord>, AccountRepositoryError> {
        let mut c = self.connection().await?;
        let row=sqlx::query("SELECT id,name,description,timezone,visibility,lifecycle,status_interval_seconds,power_calculation_mode,net_calculation_mode,created_at,updated_at FROM account_data.systems WHERE account_id=$1 AND id=$2").bind(self.account_id.as_uuid()).bind(id.as_uuid()).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|row| pg_system(&row)).transpose()
    }
    #[allow(clippy::too_many_lines)]
    async fn save_inverter_aggregate(
        &self,
        record: &InverterRecord,
    ) -> Result<(), AccountRepositoryError> {
        validate_inverter(record)?;
        let mut connection = self.connection().await?;
        let mut transaction = connection.begin().await?;
        sqlx::query("INSERT INTO account_data.inverters (account_id,id,system_id,name,manufacturer,model,serial_reference,rated_power_watts,catalog_entry_id,catalog_revision,value_provenance,specification_snapshot,effective_from,effective_to,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT(account_id,id) DO UPDATE SET system_id=excluded.system_id,name=excluded.name,manufacturer=excluded.manufacturer,model=excluded.model,serial_reference=excluded.serial_reference,rated_power_watts=excluded.rated_power_watts,catalog_entry_id=excluded.catalog_entry_id,catalog_revision=excluded.catalog_revision,value_provenance=excluded.value_provenance,specification_snapshot=excluded.specification_snapshot,effective_from=excluded.effective_from,effective_to=excluded.effective_to,updated_at=excluded.updated_at,version=account_data.inverters.version+1")
            .bind(self.account_id.as_uuid()).bind(record.id.as_uuid()).bind(record.system_id.as_uuid())
            .bind(&record.name).bind(&record.manufacturer).bind(&record.model).bind(&record.serial_reference)
            .bind(record.rated_power_watts).bind(&record.catalog_entry_id).bind(&record.catalog_revision)
            .bind(provenance_name(record.value_provenance))
            .bind(record.specification_snapshot.as_ref().map(sqlx::types::Json))
            .bind(record.effective_from).bind(record.effective_to)
            .bind(record.created_at).bind(record.updated_at).execute(&mut *transaction).await?;
        // Strings keep their identifier across saves: channels and forecast
        // settings refer to it. Only strings left out of the save are removed.
        let stored: Vec<Uuid> = sqlx::query_scalar(
            "SELECT id FROM account_data.pv_strings WHERE account_id=$1 AND inverter_id=$2",
        )
        .bind(self.account_id.as_uuid())
        .bind(record.id.as_uuid())
        .fetch_all(&mut *transaction)
        .await?;
        for string in &record.strings {
            let foreign: Option<i32> = sqlx::query_scalar(
                "SELECT 1 FROM account_data.pv_strings \
                 WHERE account_id=$1 AND id=$2 AND inverter_id<>$3",
            )
            .bind(self.account_id.as_uuid())
            .bind(string.id.as_uuid())
            .bind(record.id.as_uuid())
            .fetch_optional(&mut *transaction)
            .await?;
            if foreign.is_some() {
                return Err(AccountRepositoryError::InvalidRecord("PV string"));
            }
        }
        for removed in stored.iter().filter(|id| {
            !record
                .strings
                .iter()
                .any(|string| string.id.as_uuid() == **id)
        }) {
            sqlx::query(
                "UPDATE account_data.channel_definitions \
                 SET target_kind='unassigned',target_id=NULL \
                 WHERE account_id=$1 AND target_kind='string' AND target_id=$2",
            )
            .bind(self.account_id.as_uuid())
            .bind(removed)
            .execute(&mut *transaction)
            .await?;
            sqlx::query("DELETE FROM account_data.pv_strings WHERE account_id=$1 AND id=$2")
                .bind(self.account_id.as_uuid())
                .bind(removed)
                .execute(&mut *transaction)
                .await?;
        }
        let retained_trackers: BTreeSet<i32> = record
            .trackers
            .iter()
            .map(|tracker| i32::from(tracker.tracker_number))
            .chain(
                record
                    .strings
                    .iter()
                    .filter_map(|string| string.tracker_number.map(i32::from)),
            )
            .collect();
        let stored_trackers: Vec<(Uuid, i32)> = sqlx::query_as(
            "SELECT id,tracker_number FROM account_data.inverter_trackers \
             WHERE account_id=$1 AND inverter_id=$2",
        )
        .bind(self.account_id.as_uuid())
        .bind(record.id.as_uuid())
        .fetch_all(&mut *transaction)
        .await?;
        for (id, number) in &stored_trackers {
            if !retained_trackers.contains(number) {
                sqlx::query(
                    "DELETE FROM account_data.inverter_trackers \
                     WHERE account_id=$1 AND id=$2",
                )
                .bind(self.account_id.as_uuid())
                .bind(id)
                .execute(&mut *transaction)
                .await?;
            }
        }
        for tracker in &record.trackers {
            if stored_trackers
                .iter()
                .any(|(_, number)| *number == i32::from(tracker.tracker_number))
            {
                continue;
            }
            sqlx::query(
                "INSERT INTO account_data.inverter_trackers (account_id,id,inverter_id,tracker_number) \
                 VALUES ($1,$2,$3,$4) \
                 ON CONFLICT(account_id,inverter_id,tracker_number) DO NOTHING",
            )
            .bind(self.account_id.as_uuid())
            .bind(tracker.id)
            .bind(record.id.as_uuid())
            .bind(i32::from(tracker.tracker_number))
            .execute(&mut *transaction)
            .await?;
        }
        for number in &retained_trackers {
            if stored_trackers.iter().any(|(_, stored)| stored == number) {
                continue;
            }
            sqlx::query(
                "INSERT INTO account_data.inverter_trackers (account_id,id,inverter_id,tracker_number) \
                 VALUES ($1,$2,$3,$4) \
                 ON CONFLICT(account_id,inverter_id,tracker_number) DO NOTHING",
            )
            .bind(self.account_id.as_uuid())
            .bind(Uuid::now_v7())
            .bind(record.id.as_uuid())
            .bind(number)
            .execute(&mut *transaction)
            .await?;
        }
        for string in &record.strings {
            sqlx::query("INSERT INTO account_data.pv_strings (account_id,id,inverter_id,name,tracker_number,panel_count,panel_manufacturer,panel_model,rated_power_watts,module_catalog_entry_id,module_catalog_revision,value_provenance,module_specification_snapshot,module_peak_power_watts,total_peak_power_watts,orientation_degrees,tilt_degrees,temperature_coefficient_ppm_per_celsius,shading,effective_from,effective_to,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name,tracker_number=excluded.tracker_number,panel_count=excluded.panel_count,panel_manufacturer=excluded.panel_manufacturer,panel_model=excluded.panel_model,rated_power_watts=excluded.rated_power_watts,module_catalog_entry_id=excluded.module_catalog_entry_id,module_catalog_revision=excluded.module_catalog_revision,value_provenance=excluded.value_provenance,module_specification_snapshot=excluded.module_specification_snapshot,module_peak_power_watts=excluded.module_peak_power_watts,total_peak_power_watts=excluded.total_peak_power_watts,orientation_degrees=excluded.orientation_degrees,tilt_degrees=excluded.tilt_degrees,temperature_coefficient_ppm_per_celsius=excluded.temperature_coefficient_ppm_per_celsius,shading=excluded.shading,effective_from=excluded.effective_from,effective_to=excluded.effective_to,updated_at=excluded.updated_at,version=account_data.pv_strings.version+1")
                .bind(self.account_id.as_uuid()).bind(string.id.as_uuid()).bind(string.inverter_id.as_uuid())
                .bind(&string.name).bind(string.tracker_number.map(i32::from))
                .bind(string.panel_count.map(i32::try_from).transpose().map_err(|_| AccountRepositoryError::InvalidRecord("PV string"))?)
                .bind(&string.panel_manufacturer).bind(&string.panel_model).bind(string.rated_power_watts)
                .bind(&string.module_catalog_entry_id).bind(&string.module_catalog_revision)
                .bind(provenance_name(string.value_provenance))
                .bind(string.module_specification_snapshot.as_ref().map(sqlx::types::Json))
                .bind(string.module_peak_power_watts).bind(string.total_peak_power_watts)
                .bind(string.orientation_degrees.map(i32::from)).bind(string.tilt_degrees.map(i32::from))
                .bind(string.temperature_coefficient_ppm_per_celsius)
                .bind(sqlx::types::Json(&string.shading))
                .bind(string.effective_from).bind(string.effective_to).bind(string.created_at)
                .bind(string.updated_at).execute(&mut *transaction).await?;
        }
        transaction.commit().await?;
        Ok(())
    }
    async fn effective_inverters(
        &self,
        system_id: SystemId,
        at: i64,
    ) -> Result<Vec<InverterRecord>, AccountRepositoryError> {
        let mut connection = self.connection().await?;
        let rows = sqlx::query("SELECT id,system_id,name,manufacturer,model,serial_reference,rated_power_watts,catalog_entry_id,catalog_revision,value_provenance,specification_snapshot,effective_from,effective_to,created_at,updated_at,firmware_version,firmware_changed_at FROM account_data.inverters WHERE account_id=$1 AND system_id=$2 AND effective_from<=$3 AND (effective_to IS NULL OR effective_to>$3) ORDER BY effective_from,id")
            .bind(self.account_id.as_uuid()).bind(system_id.as_uuid()).bind(at).fetch_all(&mut *connection).await?;
        let mut records = Vec::with_capacity(rows.len());
        for row in &rows {
            let mut inverter = pg_inverter(row)?;
            let trackers = sqlx::query(
                "SELECT id,inverter_id,tracker_number FROM account_data.inverter_trackers \
                 WHERE account_id=$1 AND inverter_id=$2 ORDER BY tracker_number",
            )
            .bind(self.account_id.as_uuid())
            .bind(inverter.id.as_uuid())
            .fetch_all(&mut *connection)
            .await?;
            inverter.trackers = trackers.iter().map(pg_tracker).collect::<Result<_, _>>()?;
            let strings = sqlx::query("SELECT id,inverter_id,name,tracker_number,panel_count,panel_manufacturer,panel_model,rated_power_watts,module_catalog_entry_id,module_catalog_revision,value_provenance,module_specification_snapshot,module_peak_power_watts,total_peak_power_watts,orientation_degrees,tilt_degrees,temperature_coefficient_ppm_per_celsius,shading,effective_from,effective_to,created_at,updated_at FROM account_data.pv_strings WHERE account_id=$1 AND inverter_id=$2 AND effective_from<=$3 AND (effective_to IS NULL OR effective_to>$3) ORDER BY effective_from,id")
                .bind(self.account_id.as_uuid()).bind(inverter.id.as_uuid()).bind(at).fetch_all(&mut *connection).await?;
            inverter.strings = strings.iter().map(pg_pv_string).collect::<Result<_, _>>()?;
            records.push(inverter);
        }
        connection.close().await?;
        Ok(records)
    }
    async fn delete_inverter_aggregate(
        &self,
        system_id: SystemId,
        inverter_id: InverterId,
    ) -> Result<bool, AccountRepositoryError> {
        let mut connection = self.connection().await?;
        let result = sqlx::query(
            "DELETE FROM account_data.inverters WHERE account_id=$1 AND id=$2 AND system_id=$3",
        )
        .bind(self.account_id.as_uuid())
        .bind(inverter_id.as_uuid())
        .bind(system_id.as_uuid())
        .execute(&mut *connection)
        .await?;
        connection.close().await?;
        Ok(result.rows_affected() == 1)
    }
    async fn inverter_string_ids(
        &self,
        inverter_id: InverterId,
    ) -> Result<Vec<StringId>, AccountRepositoryError> {
        let mut connection = self.connection().await?;
        let ids = sqlx::query_scalar::<_, Uuid>(
            "SELECT id FROM account_data.pv_strings WHERE account_id=$1 AND inverter_id=$2",
        )
        .bind(self.account_id.as_uuid())
        .bind(inverter_id.as_uuid())
        .fetch_all(&mut *connection)
        .await?;
        connection.close().await?;
        ids.into_iter()
            .map(|id| pg_id(id, StringId::from_uuid))
            .collect()
    }
    async fn ensure_inverter_tracker(
        &self,
        inverter_id: InverterId,
        tracker_number: u8,
        now: i64,
    ) -> Result<InverterTrackerRecord, AccountRepositoryError> {
        let mut connection = self.connection().await?;
        let mut transaction = connection.begin().await?;
        let inserted = sqlx::query("INSERT INTO account_data.inverter_trackers (account_id,id,inverter_id,tracker_number) VALUES ($1,$2,$3,$4) ON CONFLICT(account_id,inverter_id,tracker_number) DO NOTHING")
            .bind(self.account_id.as_uuid()).bind(Uuid::now_v7()).bind(inverter_id.as_uuid()).bind(i32::from(tracker_number))
            .execute(&mut *transaction).await?;
        if inserted.rows_affected() > 0 {
            sqlx::query("UPDATE account_data.inverters SET version=version+1,updated_at=$3 WHERE account_id=$1 AND id=$2")
                .bind(self.account_id.as_uuid()).bind(inverter_id.as_uuid()).bind(now).execute(&mut *transaction).await?;
        }
        let id: Uuid = sqlx::query_scalar("SELECT id FROM account_data.inverter_trackers WHERE account_id=$1 AND inverter_id=$2 AND tracker_number=$3")
            .bind(self.account_id.as_uuid()).bind(inverter_id.as_uuid()).bind(i32::from(tracker_number)).fetch_one(&mut *transaction).await?;
        transaction.commit().await?;
        connection.close().await?;
        Ok(InverterTrackerRecord {
            id,
            inverter_id,
            tracker_number,
        })
    }

    async fn save_equipment(&self, r: &EquipmentRecord) -> Result<(), AccountRepositoryError> {
        validate_range(r.effective_from, r.effective_to)?;
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO account_data.equipment (account_id,id,system_id,equipment_kind,name,manufacturer,model,serial_reference,capacity_watts,meter_role,battery_capacity_wh,effective_from,effective_to,configuration,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name,manufacturer=excluded.manufacturer,model=excluded.model,serial_reference=excluded.serial_reference,capacity_watts=excluded.capacity_watts,meter_role=excluded.meter_role,battery_capacity_wh=excluded.battery_capacity_wh,effective_from=excluded.effective_from,effective_to=excluded.effective_to,configuration=excluded.configuration,updated_at=excluded.updated_at,version=account_data.equipment.version+1")
            .bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(r.system_id.as_uuid())
            .bind(&r.equipment_kind).bind(&r.name).bind(&r.manufacturer).bind(&r.model)
            .bind(&r.serial_reference).bind(r.capacity_watts).bind(&r.meter_role)
            .bind(r.battery_capacity_wh).bind(r.effective_from).bind(r.effective_to)
            .bind(&r.configuration).bind(r.created_at).bind(r.updated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn effective_equipment(
        &self,
        s: SystemId,
        at: i64,
    ) -> Result<Vec<EquipmentRecord>, AccountRepositoryError> {
        let mut c = self.connection().await?;
        let rows=sqlx::query("SELECT id,system_id,equipment_kind,name,manufacturer,model,serial_reference,capacity_watts,meter_role,battery_capacity_wh,effective_from,effective_to,configuration,created_at,updated_at FROM account_data.equipment WHERE account_id=$1 AND system_id=$2 AND effective_from<=$3 AND (effective_to IS NULL OR effective_to>$3) ORDER BY effective_from,id").bind(self.account_id.as_uuid()).bind(s.as_uuid()).bind(at).fetch_all(&mut *c).await?;
        c.close().await?;
        rows.iter().map(pg_equipment).collect()
    }
    async fn delete_equipment(
        &self,
        system_id: SystemId,
        equipment_id: EquipmentId,
    ) -> Result<bool, AccountRepositoryError> {
        let mut connection = self.connection().await?;
        sqlx::query(
            "UPDATE account_data.channel_definitions SET target_kind='unassigned',target_id=NULL \
             WHERE account_id=$1 AND system_id=$2 AND target_id=$3",
        )
        .bind(self.account_id.as_uuid())
        .bind(system_id.as_uuid())
        .bind(equipment_id.as_uuid())
        .execute(&mut *connection)
        .await?;
        let deleted = sqlx::query(
            "DELETE FROM account_data.equipment WHERE account_id=$1 AND id=$2 AND system_id=$3",
        )
        .bind(self.account_id.as_uuid())
        .bind(equipment_id.as_uuid())
        .bind(system_id.as_uuid())
        .execute(&mut *connection)
        .await?
        .rows_affected();
        connection.close().await?;
        Ok(deleted == 1)
    }
    async fn save_tariff(&self, r: &TariffRecord) -> Result<(), AccountRepositoryError> {
        validate_range(r.effective_from, r.effective_to)?;
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO account_data.tariffs (account_id,id,system_id,name,direction,currency_code,minor_units_per_kwh,schedule,effective_from,effective_to,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name,direction=excluded.direction,currency_code=excluded.currency_code,minor_units_per_kwh=excluded.minor_units_per_kwh,schedule=excluded.schedule,effective_from=excluded.effective_from,effective_to=excluded.effective_to,updated_at=excluded.updated_at,version=account_data.tariffs.version+1").bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(r.system_id.as_uuid()).bind(&r.name).bind(&r.direction).bind(&r.currency_code).bind(r.minor_units_per_kwh).bind(&r.schedule).bind(r.effective_from).bind(r.effective_to).bind(r.created_at).bind(r.updated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn effective_tariff(
        &self,
        s: SystemId,
        direction: &str,
        at: i64,
    ) -> Result<Option<TariffRecord>, AccountRepositoryError> {
        let mut c = self.connection().await?;
        let row=sqlx::query("SELECT id,system_id,name,direction,currency_code,minor_units_per_kwh,schedule,effective_from,effective_to,created_at,updated_at FROM account_data.tariffs WHERE account_id=$1 AND system_id=$2 AND direction=$3 AND effective_from<=$4 AND (effective_to IS NULL OR effective_to>$4) ORDER BY effective_from DESC,id DESC LIMIT 1").bind(self.account_id.as_uuid()).bind(s.as_uuid()).bind(direction).bind(at).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|row| pg_tariff(&row)).transpose()
    }
    async fn save_channel(
        &self,
        r: &ChannelDefinitionRecord,
    ) -> Result<(), AccountRepositoryError> {
        validate_range(r.effective_from, r.effective_to)?;
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO account_data.channel_definitions (account_id,id,system_id,channel_key,display_name,data_type,unit,scale,minimum_value,maximum_value,lifecycle,effective_from,effective_to,display,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT(account_id,id) DO UPDATE SET display_name=excluded.display_name,data_type=excluded.data_type,unit=excluded.unit,scale=excluded.scale,minimum_value=excluded.minimum_value,maximum_value=excluded.maximum_value,lifecycle=excluded.lifecycle,effective_from=excluded.effective_from,effective_to=excluded.effective_to,display=excluded.display,updated_at=excluded.updated_at,version=account_data.channel_definitions.version+1").bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(r.system_id.as_uuid()).bind(&r.channel_key).bind(&r.display_name).bind(&r.data_type).bind(&r.unit).bind(r.scale).bind(r.minimum_value).bind(r.maximum_value).bind(&r.lifecycle).bind(r.effective_from).bind(r.effective_to).bind(&r.display).bind(r.created_at).bind(r.updated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn effective_channel(
        &self,
        s: SystemId,
        key: &str,
        at: i64,
    ) -> Result<Option<ChannelDefinitionRecord>, AccountRepositoryError> {
        let mut c = self.connection().await?;
        let row=sqlx::query("SELECT id,system_id,channel_key,display_name,data_type,unit,scale,minimum_value,maximum_value,lifecycle,effective_from,effective_to,display,created_at,updated_at FROM account_data.channel_definitions WHERE account_id=$1 AND system_id=$2 AND channel_key=$3 AND lifecycle='active' AND effective_from<=$4 AND (effective_to IS NULL OR effective_to>$4) LIMIT 1").bind(self.account_id.as_uuid()).bind(s.as_uuid()).bind(key).bind(at).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|row| pg_channel(&row)).transpose()
    }
    async fn append_audit(&self, r: &AccountAuditRecord) -> Result<(), AccountRepositoryError> {
        validate_audit(r)?;
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO account_data.audit_events (account_id,id,occurred_at,request_id,actor_type,actor_id,action,target_type,target_id,outcome,previous_event_hash,event_hash,safe_metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)").bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(r.occurred_at).bind(r.request_id).bind(&r.actor_type).bind(r.actor_id).bind(&r.action).bind(&r.target_type).bind(r.target_id).bind(&r.outcome).bind(r.previous_event_hash.map(|h|h.to_vec())).bind(r.event_hash.as_slice()).bind(&r.safe_metadata).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn audit(&self, limit: u32) -> Result<Vec<AccountAuditRecord>, AccountRepositoryError> {
        let mut c = self.connection().await?;
        let rows=sqlx::query("SELECT id,occurred_at,request_id,actor_type,actor_id,action,target_type,target_id,outcome,previous_event_hash,event_hash,safe_metadata FROM account_data.audit_events WHERE account_id=$1 ORDER BY occurred_at DESC,id DESC LIMIT $2").bind(self.account_id.as_uuid()).bind(i64::from(limit)).fetch_all(&mut *c).await?;
        c.close().await?;
        rows.iter().map(pg_audit).collect()
    }
}

fn validate_range(from: i64, to: Option<i64>) -> Result<(), AccountRepositoryError> {
    if to.is_some_and(|to| to <= from) {
        Err(AccountRepositoryError::InvalidEffectiveRange)
    } else {
        Ok(())
    }
}
fn validate_system(r: &SystemConfigurationRecord) -> Result<(), AccountRepositoryError> {
    if r.name.trim().is_empty() || r.timezone.trim().is_empty() {
        return Err(AccountRepositoryError::InvalidRecord("system"));
    }
    Ok(())
}
fn validate_inverter(r: &InverterRecord) -> Result<(), AccountRepositoryError> {
    validate_range(r.effective_from, r.effective_to)?;
    if r.name.trim().is_empty() {
        return Err(AccountRepositoryError::InvalidRecord("inverter"));
    }
    if r.trackers
        .iter()
        .any(|tracker| tracker.inverter_id != r.id || tracker.tracker_number == 0)
    {
        return Err(AccountRepositoryError::InvalidRecord("inverter tracker"));
    }
    validate_template_provenance(
        r.value_provenance,
        r.catalog_entry_id.as_deref(),
        r.catalog_revision.as_deref(),
    )?;
    for string in &r.strings {
        validate_range(string.effective_from, string.effective_to)?;
        if string.inverter_id != r.id
            || string.name.trim().is_empty()
            || string.tracker_number.is_some_and(|number| number == 0)
            || string.panel_count == Some(0)
            || string.rated_power_watts.is_some_and(|watts| watts <= 0)
            || string.orientation_degrees.is_some_and(|value| value > 359)
            || string.tilt_degrees.is_some_and(|value| value > 90)
            || string
                .temperature_coefficient_ppm_per_celsius
                .is_some_and(|value| !TEMPERATURE_COEFFICIENT_PPM_RANGE.contains(&value))
            || string.shading.len() > StringShading::MAXIMUM_ENTRIES
            || string.shading.iter().any(|entry| !entry.is_valid())
        {
            return Err(AccountRepositoryError::InvalidRecord("PV string"));
        }
        validate_template_provenance(
            string.value_provenance,
            string.module_catalog_entry_id.as_deref(),
            string.module_catalog_revision.as_deref(),
        )?;
        let derived = match (string.panel_count, string.module_peak_power_watts) {
            (Some(count), Some(module_power)) => {
                if module_power <= 0 {
                    return Err(AccountRepositoryError::InvalidRecord("PV string power"));
                }
                let derived = i64::from(count)
                    .checked_mul(module_power)
                    .ok_or(AccountRepositoryError::InvalidRecord("PV string power"))?;
                Some(derived)
            }
            _ => None,
        };
        if let Some(derived) = derived {
            if string.total_peak_power_watts != Some(derived)
                || string.rated_power_watts != Some(derived)
            {
                return Err(AccountRepositoryError::InvalidRecord("PV string power"));
            }
        } else if string.total_peak_power_watts.is_some() || string.rated_power_watts.is_some() {
            // Without both module count and module peak power no capacity can
            // be derived; a stored total must stay unknown.
            return Err(AccountRepositoryError::InvalidRecord("PV string power"));
        }
    }
    Ok(())
}

fn validate_template_provenance(
    provenance: EquipmentValueProvenance,
    entry_id: Option<&str>,
    revision: Option<&str>,
) -> Result<(), AccountRepositoryError> {
    let reference_present = entry_id.is_some_and(|value| !value.trim().is_empty())
        && revision.is_some_and(|value| !value.trim().is_empty());
    if provenance == EquipmentValueProvenance::Manual {
        if entry_id.is_some() || revision.is_some() {
            return Err(AccountRepositoryError::InvalidRecord("catalog provenance"));
        }
    } else if !reference_present {
        return Err(AccountRepositoryError::InvalidRecord("catalog provenance"));
    }
    Ok(())
}

const fn provenance_name(value: EquipmentValueProvenance) -> &'static str {
    match value {
        EquipmentValueProvenance::Manual => "manual",
        EquipmentValueProvenance::CatalogCopied => "catalog_copied",
        EquipmentValueProvenance::CatalogCustomized => "catalog_customized",
    }
}

fn parse_provenance(value: &str) -> Result<EquipmentValueProvenance, AccountRepositoryError> {
    match value {
        "manual" => Ok(EquipmentValueProvenance::Manual),
        "catalog_copied" => Ok(EquipmentValueProvenance::CatalogCopied),
        "catalog_customized" => Ok(EquipmentValueProvenance::CatalogCustomized),
        _ => Err(AccountRepositoryError::InvalidStoredValue),
    }
}
fn validate_audit(r: &AccountAuditRecord) -> Result<(), AccountRepositoryError> {
    if r.action.trim().is_empty() || r.target_type.trim().is_empty() {
        return Err(AccountRepositoryError::InvalidRecord("audit"));
    }
    Ok(())
}
fn digest(v: Vec<u8>) -> Result<[u8; 32], AccountRepositoryError> {
    v.try_into()
        .map_err(|_| AccountRepositoryError::InvalidStoredValue)
}

#[cfg(feature = "sqlite")]
fn blob(id: Uuid) -> Vec<u8> {
    id.as_bytes().to_vec()
}
#[cfg(feature = "sqlite")]
#[allow(clippy::needless_pass_by_value)]
fn sqlite_id<T>(
    v: Vec<u8>,
    f: impl FnOnce(Uuid) -> Result<T, pvlog_domain::IdentifierError>,
) -> Result<T, AccountRepositoryError> {
    let id = Uuid::from_slice(&v).map_err(|_| AccountRepositoryError::InvalidStoredValue)?;
    f(id).map_err(|_| AccountRepositoryError::InvalidStoredValue)
}
#[cfg(feature = "postgres")]
fn pg_id<T>(
    v: Uuid,
    f: impl FnOnce(Uuid) -> Result<T, pvlog_domain::IdentifierError>,
) -> Result<T, AccountRepositoryError> {
    f(v).map_err(|_| AccountRepositoryError::InvalidStoredValue)
}

#[cfg(feature = "sqlite")]
fn sqlite_system(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<SystemConfigurationRecord, AccountRepositoryError> {
    Ok(SystemConfigurationRecord {
        id: sqlite_id(r.get("id"), SystemId::from_uuid)?,
        name: r.get("name"),
        description: r.get("description"),
        timezone: r.get("timezone"),
        visibility: r.get("visibility"),
        lifecycle: r.get("lifecycle"),
        status_interval_seconds: r.get("status_interval_seconds"),
        power_calculation_mode: r.get("power_calculation_mode"),
        net_calculation_mode: r.get("net_calculation_mode"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_equipment(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<EquipmentRecord, AccountRepositoryError> {
    Ok(EquipmentRecord {
        id: sqlite_id(r.get("id"), EquipmentId::from_uuid)?,
        system_id: sqlite_id(r.get("system_id"), SystemId::from_uuid)?,
        equipment_kind: r.get("equipment_kind"),
        name: r.get("name"),
        manufacturer: r.get("manufacturer"),
        model: r.get("model"),
        serial_reference: r.get("serial_reference"),
        capacity_watts: r.get("capacity_watts"),
        meter_role: r.get("meter_role"),
        battery_capacity_wh: r.get("battery_capacity_wh"),
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        configuration: serde_json::from_str(&r.get::<String, _>("configuration_json"))?,
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_inverter(r: &sqlx::sqlite::SqliteRow) -> Result<InverterRecord, AccountRepositoryError> {
    Ok(InverterRecord {
        id: sqlite_id(r.get("id"), InverterId::from_uuid)?,
        system_id: sqlite_id(r.get("system_id"), SystemId::from_uuid)?,
        name: r.get("name"),
        manufacturer: r.get("manufacturer"),
        model: r.get("model"),
        serial_reference: r.get("serial_reference"),
        rated_power_watts: r.get("rated_power_watts"),
        catalog_entry_id: r.get("catalog_entry_id"),
        catalog_revision: r.get("catalog_revision"),
        value_provenance: parse_provenance(r.get::<String, _>("value_provenance").as_str())?,
        specification_snapshot: r
            .get::<Option<String>, _>("specification_snapshot_json")
            .map(|value| serde_json::from_str(&value))
            .transpose()?,
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
        firmware_version: r.get("firmware_version"),
        firmware_changed_at: r.get("firmware_changed_at"),
        trackers: Vec::new(),
        strings: Vec::new(),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_tracker(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<InverterTrackerRecord, AccountRepositoryError> {
    let id = Uuid::from_slice(&r.get::<Vec<u8>, _>("id"))
        .map_err(|_| AccountRepositoryError::InvalidStoredValue)?;
    Ok(InverterTrackerRecord {
        id,
        inverter_id: sqlite_id(r.get("inverter_id"), InverterId::from_uuid)?,
        tracker_number: u8::try_from(r.get::<i64, _>("tracker_number"))
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_pv_string(r: &sqlx::sqlite::SqliteRow) -> Result<PvStringRecord, AccountRepositoryError> {
    Ok(PvStringRecord {
        id: sqlite_id(r.get("id"), StringId::from_uuid)?,
        inverter_id: sqlite_id(r.get("inverter_id"), InverterId::from_uuid)?,
        name: r.get("name"),
        tracker_number: r
            .get::<Option<i64>, _>("tracker_number")
            .map(u8::try_from)
            .transpose()
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        panel_count: r
            .get::<Option<i64>, _>("panel_count")
            .map(u32::try_from)
            .transpose()
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        panel_manufacturer: r.get("panel_manufacturer"),
        panel_model: r.get("panel_model"),
        rated_power_watts: r.get("rated_power_watts"),
        module_catalog_entry_id: r.get("module_catalog_entry_id"),
        module_catalog_revision: r.get("module_catalog_revision"),
        value_provenance: parse_provenance(r.get::<String, _>("value_provenance").as_str())?,
        module_specification_snapshot: r
            .get::<Option<String>, _>("module_specification_snapshot_json")
            .map(|value| serde_json::from_str(&value))
            .transpose()?,
        module_peak_power_watts: r.get("module_peak_power_watts"),
        total_peak_power_watts: r.get("total_peak_power_watts"),
        orientation_degrees: r
            .get::<Option<i64>, _>("orientation_degrees")
            .map(u16::try_from)
            .transpose()
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        tilt_degrees: r
            .get::<Option<i64>, _>("tilt_degrees")
            .map(u8::try_from)
            .transpose()
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        temperature_coefficient_ppm_per_celsius: r
            .get::<Option<i64>, _>("temperature_coefficient_ppm_per_celsius")
            .map(i32::try_from)
            .transpose()
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        shading: serde_json::from_str(&r.get::<String, _>("shading_json"))?,
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_tariff(r: &sqlx::sqlite::SqliteRow) -> Result<TariffRecord, AccountRepositoryError> {
    Ok(TariffRecord {
        id: sqlite_id(r.get("id"), TariffId::from_uuid)?,
        system_id: sqlite_id(r.get("system_id"), SystemId::from_uuid)?,
        name: r.get("name"),
        direction: r.get("direction"),
        currency_code: r.get("currency_code"),
        minor_units_per_kwh: r.get("minor_units_per_kwh"),
        schedule: serde_json::from_str(&r.get::<String, _>("schedule_json"))?,
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_channel(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<ChannelDefinitionRecord, AccountRepositoryError> {
    Ok(ChannelDefinitionRecord {
        id: sqlite_id(r.get("id"), ChannelId::from_uuid)?,
        system_id: sqlite_id(r.get("system_id"), SystemId::from_uuid)?,
        channel_key: r.get("channel_key"),
        display_name: r.get("display_name"),
        data_type: r.get("data_type"),
        unit: r.get("unit"),
        scale: r.get("scale"),
        minimum_value: r.get("minimum_value"),
        maximum_value: r.get("maximum_value"),
        lifecycle: r.get("lifecycle"),
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        display: serde_json::from_str(&r.get::<String, _>("display_json"))?,
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_audit(r: &sqlx::sqlite::SqliteRow) -> Result<AccountAuditRecord, AccountRepositoryError> {
    Ok(AccountAuditRecord {
        id: sqlite_id(r.get("id"), AuditEventId::from_uuid)?,
        occurred_at: r.get("occurred_at"),
        request_id: r
            .get::<Option<Vec<u8>>, _>("request_id")
            .map(|v| Uuid::from_slice(&v).map_err(|_| AccountRepositoryError::InvalidStoredValue))
            .transpose()?,
        actor_type: r.get("actor_type"),
        actor_id: r
            .get::<Option<Vec<u8>>, _>("actor_id")
            .map(|v| Uuid::from_slice(&v).map_err(|_| AccountRepositoryError::InvalidStoredValue))
            .transpose()?,
        action: r.get("action"),
        target_type: r.get("target_type"),
        target_id: r
            .get::<Option<Vec<u8>>, _>("target_id")
            .map(|v| Uuid::from_slice(&v).map_err(|_| AccountRepositoryError::InvalidStoredValue))
            .transpose()?,
        outcome: r.get("outcome"),
        previous_event_hash: r
            .get::<Option<Vec<u8>>, _>("previous_event_hash")
            .map(digest)
            .transpose()?,
        event_hash: digest(r.get("event_hash"))?,
        safe_metadata: serde_json::from_str(&r.get::<String, _>("safe_metadata_json"))?,
    })
}

#[cfg(feature = "postgres")]
fn pg_system(
    r: &sqlx::postgres::PgRow,
) -> Result<SystemConfigurationRecord, AccountRepositoryError> {
    Ok(SystemConfigurationRecord {
        id: pg_id(r.get("id"), SystemId::from_uuid)?,
        name: r.get("name"),
        description: r.get("description"),
        timezone: r.get("timezone"),
        visibility: r.get("visibility"),
        lifecycle: r.get("lifecycle"),
        status_interval_seconds: i64::from(r.get::<i32, _>("status_interval_seconds")),
        power_calculation_mode: r.get("power_calculation_mode"),
        net_calculation_mode: r.get("net_calculation_mode"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "postgres")]
fn pg_equipment(r: &sqlx::postgres::PgRow) -> Result<EquipmentRecord, AccountRepositoryError> {
    Ok(EquipmentRecord {
        id: pg_id(r.get("id"), EquipmentId::from_uuid)?,
        system_id: pg_id(r.get("system_id"), SystemId::from_uuid)?,
        equipment_kind: r.get("equipment_kind"),
        name: r.get("name"),
        manufacturer: r.get("manufacturer"),
        model: r.get("model"),
        serial_reference: r.get("serial_reference"),
        capacity_watts: r.get("capacity_watts"),
        meter_role: r.get("meter_role"),
        battery_capacity_wh: r.get("battery_capacity_wh"),
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        configuration: r.get("configuration"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "postgres")]
fn pg_inverter(r: &sqlx::postgres::PgRow) -> Result<InverterRecord, AccountRepositoryError> {
    Ok(InverterRecord {
        id: pg_id(r.get("id"), InverterId::from_uuid)?,
        system_id: pg_id(r.get("system_id"), SystemId::from_uuid)?,
        name: r.get("name"),
        manufacturer: r.get("manufacturer"),
        model: r.get("model"),
        serial_reference: r.get("serial_reference"),
        rated_power_watts: r.get("rated_power_watts"),
        catalog_entry_id: r.get("catalog_entry_id"),
        catalog_revision: r.get("catalog_revision"),
        value_provenance: parse_provenance(r.get::<String, _>("value_provenance").as_str())?,
        specification_snapshot: r
            .get::<Option<sqlx::types::Json<InverterSpecificationSnapshot>>, _>(
                "specification_snapshot",
            )
            .map(|value| value.0),
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
        firmware_version: r.get("firmware_version"),
        firmware_changed_at: r.get("firmware_changed_at"),
        trackers: Vec::new(),
        strings: Vec::new(),
    })
}
#[cfg(feature = "postgres")]
fn pg_tracker(r: &sqlx::postgres::PgRow) -> Result<InverterTrackerRecord, AccountRepositoryError> {
    Ok(InverterTrackerRecord {
        id: r.get("id"),
        inverter_id: pg_id(r.get("inverter_id"), InverterId::from_uuid)?,
        tracker_number: u8::try_from(r.get::<i32, _>("tracker_number"))
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
    })
}
#[cfg(feature = "postgres")]
fn pg_pv_string(r: &sqlx::postgres::PgRow) -> Result<PvStringRecord, AccountRepositoryError> {
    Ok(PvStringRecord {
        id: pg_id(r.get("id"), StringId::from_uuid)?,
        inverter_id: pg_id(r.get("inverter_id"), InverterId::from_uuid)?,
        name: r.get("name"),
        tracker_number: r
            .get::<Option<i32>, _>("tracker_number")
            .map(u8::try_from)
            .transpose()
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        panel_count: r
            .get::<Option<i32>, _>("panel_count")
            .map(u32::try_from)
            .transpose()
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        panel_manufacturer: r.get("panel_manufacturer"),
        panel_model: r.get("panel_model"),
        rated_power_watts: r.get("rated_power_watts"),
        module_catalog_entry_id: r.get("module_catalog_entry_id"),
        module_catalog_revision: r.get("module_catalog_revision"),
        value_provenance: parse_provenance(r.get::<String, _>("value_provenance").as_str())?,
        module_specification_snapshot: r
            .get::<Option<sqlx::types::Json<SolarModuleSpecificationSnapshot>>, _>(
                "module_specification_snapshot",
            )
            .map(|value| value.0),
        module_peak_power_watts: r.get("module_peak_power_watts"),
        total_peak_power_watts: r.get("total_peak_power_watts"),
        orientation_degrees: r
            .get::<Option<i32>, _>("orientation_degrees")
            .map(u16::try_from)
            .transpose()
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        tilt_degrees: r
            .get::<Option<i32>, _>("tilt_degrees")
            .map(u8::try_from)
            .transpose()
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        temperature_coefficient_ppm_per_celsius: r.get("temperature_coefficient_ppm_per_celsius"),
        shading: r
            .get::<sqlx::types::Json<Vec<StringShading>>, _>("shading")
            .0,
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "postgres")]
fn pg_tariff(r: &sqlx::postgres::PgRow) -> Result<TariffRecord, AccountRepositoryError> {
    Ok(TariffRecord {
        id: pg_id(r.get("id"), TariffId::from_uuid)?,
        system_id: pg_id(r.get("system_id"), SystemId::from_uuid)?,
        name: r.get("name"),
        direction: r.get("direction"),
        currency_code: r.get("currency_code"),
        minor_units_per_kwh: r.get("minor_units_per_kwh"),
        schedule: r.get("schedule"),
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "postgres")]
fn pg_channel(
    r: &sqlx::postgres::PgRow,
) -> Result<ChannelDefinitionRecord, AccountRepositoryError> {
    Ok(ChannelDefinitionRecord {
        id: pg_id(r.get("id"), ChannelId::from_uuid)?,
        system_id: pg_id(r.get("system_id"), SystemId::from_uuid)?,
        channel_key: r.get("channel_key"),
        display_name: r.get("display_name"),
        data_type: r.get("data_type"),
        unit: r.get("unit"),
        scale: r.get("scale"),
        minimum_value: r.get("minimum_value"),
        maximum_value: r.get("maximum_value"),
        lifecycle: r.get("lifecycle"),
        effective_from: r.get("effective_from"),
        effective_to: r.get("effective_to"),
        display: r.get("display"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "postgres")]
fn pg_audit(r: &sqlx::postgres::PgRow) -> Result<AccountAuditRecord, AccountRepositoryError> {
    Ok(AccountAuditRecord {
        id: pg_id(r.get("id"), AuditEventId::from_uuid)?,
        occurred_at: r.get("occurred_at"),
        request_id: r.get("request_id"),
        actor_type: r.get("actor_type"),
        actor_id: r.get("actor_id"),
        action: r.get("action"),
        target_type: r.get("target_type"),
        target_id: r.get("target_id"),
        outcome: r.get("outcome"),
        previous_event_hash: r
            .get::<Option<Vec<u8>>, _>("previous_event_hash")
            .map(digest)
            .transpose()?,
        event_hash: digest(r.get("event_hash"))?,
        safe_metadata: r.get("safe_metadata"),
    })
}

#[derive(Debug, Error)]
pub enum AccountRepositoryError {
    #[error("account database operation failed: {0}")]
    Sqlx(#[from] sqlx::Error),
    #[cfg(feature = "sqlite")]
    #[error(transparent)]
    Routing(#[from] crate::SqliteRoutingError),
    #[error("account JSON value is invalid: {0}")]
    Json(#[from] serde_json::Error),
    #[error("invalid {0} account record")]
    InvalidRecord(&'static str),
    #[error("effective_to must be greater than effective_from")]
    InvalidEffectiveRange,
    #[error("account storage contains an invalid value")]
    InvalidStoredValue,
}
