//! Storage-backed first-class meter, battery and sensor equipment.

use async_trait::async_trait;
use pvlog_api::{EquipmentApiError, EquipmentApiUseCases, EquipmentInput, EquipmentResponse};
use pvlog_domain::{AccountId, EquipmentId, MeterRole, SystemId, UserId};
use pvlog_storage::{
    AccountConfigurationRepository, DatabaseTarget, EquipmentRecord,
    PostgresAccountConfigurationRepository, SqliteAccountConfigurationRepository,
    SqliteSystemPoolRouter,
};
use serde_json::Value;

#[derive(Clone, Debug)]
pub struct ManagementEquipmentApi {
    target: DatabaseTarget,
}

impl ManagementEquipmentApi {
    #[must_use]
    pub const fn new(target: DatabaseTarget) -> Self {
        Self { target }
    }

    async fn repository(
        &self,
        account_id: AccountId,
        system_id: SystemId,
    ) -> Result<Box<dyn AccountConfigurationRepository>, EquipmentApiError> {
        match &self.target {
            DatabaseTarget::Sqlite {
                management_path,
                systems_dir,
            } => {
                #[cfg(feature = "sqlite")]
                {
                    let router = SqliteSystemPoolRouter::shared(
                        management_path.clone(),
                        systems_dir.clone(),
                    )
                    .map_err(|_| EquipmentApiError::Unavailable)?;
                    let account = router.route(system_id).await.map_err(|error| {
                        if error.is_missing_system() {
                            EquipmentApiError::NotFound
                        } else {
                            EquipmentApiError::Unavailable
                        }
                    })?;
                    Ok(Box::new(SqliteAccountConfigurationRepository::new(account)))
                }
                #[cfg(not(feature = "sqlite"))]
                {
                    let _ = (management_path, systems_dir);
                    Err(EquipmentApiError::Unavailable)
                }
            }
            DatabaseTarget::Postgres { url } => {
                #[cfg(feature = "postgres")]
                {
                    Ok(Box::new(PostgresAccountConfigurationRepository::new(
                        url.clone(),
                        account_id,
                    )))
                }
                #[cfg(not(feature = "postgres"))]
                {
                    let _ = url;
                    Err(EquipmentApiError::Unavailable)
                }
            }
        }
    }

    fn prepare(
        system_id: SystemId,
        id: EquipmentId,
        input: EquipmentInput,
        now: i64,
    ) -> Result<EquipmentRecord, EquipmentApiError> {
        let kind = match input.kind.as_str() {
            "meter" => "meter",
            "battery" => "battery",
            "sensor" => "sensor",
            _ => return Err(EquipmentApiError::InvalidInput("kind")),
        };
        if input.name.trim().is_empty() {
            return Err(EquipmentApiError::InvalidInput("name"));
        }
        if input
            .effective_to
            .is_some_and(|to| to <= input.effective_from)
        {
            return Err(EquipmentApiError::InvalidInput("effectiveTo"));
        }
        if input.meter_role.is_some() && kind != "meter" {
            return Err(EquipmentApiError::InvalidInput("meterRole"));
        }
        if input.capacity_wh.is_some_and(|value| value < 0) {
            return Err(EquipmentApiError::InvalidInput("capacityWh"));
        }
        if input.capacity_wh.is_some() && kind != "battery" {
            return Err(EquipmentApiError::InvalidInput("capacityWh"));
        }
        Ok(EquipmentRecord {
            id,
            system_id,
            equipment_kind: kind.to_owned(),
            name: input.name,
            manufacturer: input.manufacturer.filter(|value| !value.trim().is_empty()),
            model: input.model.filter(|value| !value.trim().is_empty()),
            serial_reference: input
                .serial_reference
                .filter(|value| !value.trim().is_empty()),
            capacity_watts: None,
            meter_role: input.meter_role.map(|role| role.as_str().to_owned()),
            battery_capacity_wh: input.capacity_wh,
            effective_from: input.effective_from,
            effective_to: input.effective_to,
            configuration: Value::Object(serde_json::Map::new()),
            created_at: now,
            updated_at: now,
        })
    }

    async fn save(
        &self,
        account_id: AccountId,
        system_id: SystemId,
        equipment_id: Option<EquipmentId>,
        input: EquipmentInput,
    ) -> Result<EquipmentResponse, EquipmentApiError> {
        let now = now();
        let id = equipment_id.unwrap_or_default();
        let repository = self.repository(account_id, system_id).await?;
        let existing = if equipment_id.is_some() {
            repository
                .effective_equipment(system_id, now)
                .await
                .map_err(|_| EquipmentApiError::Unavailable)?
                .into_iter()
                .find(|record| record.id == id)
        } else {
            None
        };
        if equipment_id.is_some() && existing.is_none() {
            return Err(EquipmentApiError::NotFound);
        }
        if let Some(existing) = &existing
            && !matches!(
                existing.equipment_kind.as_str(),
                "meter" | "battery" | "sensor"
            )
        {
            return Err(EquipmentApiError::InvalidInput("kind"));
        }
        let record = Self::prepare(system_id, id, input, now)?;
        repository
            .save_equipment(&record)
            .await
            .map_err(|error| match error {
                pvlog_storage::AccountRepositoryError::InvalidEffectiveRange => {
                    EquipmentApiError::InvalidInput("effectiveTo")
                }
                pvlog_storage::AccountRepositoryError::InvalidRecord(_) => {
                    EquipmentApiError::InvalidInput("equipment")
                }
                _ => EquipmentApiError::Unavailable,
            })?;
        Ok(response(record))
    }
}

fn response(record: EquipmentRecord) -> EquipmentResponse {
    EquipmentResponse {
        id: record.id,
        system_id: record.system_id,
        kind: record.equipment_kind,
        name: record.name,
        manufacturer: record.manufacturer,
        model: record.model,
        serial_reference: record.serial_reference,
        meter_role: record.meter_role.as_deref().and_then(MeterRole::parse),
        capacity_wh: record.battery_capacity_wh,
        effective_from: record.effective_from,
        effective_to: record.effective_to,
        version: 1,
    }
}

fn now() -> i64 {
    let value = time::OffsetDateTime::now_utc();
    value.unix_timestamp() * 1_000 + i64::from(value.nanosecond() / 1_000_000)
}

#[async_trait]
impl EquipmentApiUseCases for ManagementEquipmentApi {
    fn validate(&self, input: &EquipmentInput) -> Result<(), EquipmentApiError> {
        Self::prepare(SystemId::new(), EquipmentId::new(), input.clone(), now()).map(|_| ())
    }

    async fn list(
        &self,
        account_id: AccountId,
        system_id: SystemId,
        at: i64,
    ) -> Result<Vec<EquipmentResponse>, EquipmentApiError> {
        let records = self
            .repository(account_id, system_id)
            .await?
            .effective_equipment(system_id, at)
            .await
            .map_err(|_| EquipmentApiError::Unavailable)?;
        Ok(records
            .into_iter()
            .filter(|record| {
                matches!(
                    record.equipment_kind.as_str(),
                    "meter" | "battery" | "sensor"
                )
            })
            .map(response)
            .collect())
    }

    async fn create(
        &self,
        _actor: UserId,
        account_id: AccountId,
        system_id: SystemId,
        input: EquipmentInput,
    ) -> Result<EquipmentResponse, EquipmentApiError> {
        self.save(account_id, system_id, None, input).await
    }

    async fn update(
        &self,
        _actor: UserId,
        account_id: AccountId,
        system_id: SystemId,
        equipment_id: EquipmentId,
        input: EquipmentInput,
    ) -> Result<EquipmentResponse, EquipmentApiError> {
        self.save(account_id, system_id, Some(equipment_id), input)
            .await
    }

    async fn delete(
        &self,
        _actor: UserId,
        account_id: AccountId,
        system_id: SystemId,
        equipment_id: EquipmentId,
    ) -> Result<(), EquipmentApiError> {
        if self
            .repository(account_id, system_id)
            .await?
            .delete_equipment(system_id, equipment_id)
            .await
            .map_err(|_| EquipmentApiError::Unavailable)?
        {
            Ok(())
        } else {
            Err(EquipmentApiError::NotFound)
        }
    }
}
