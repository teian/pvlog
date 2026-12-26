//! Storage-backed device schemas: bundled system schemas merged with
//! user-defined schemas stored per system.

use std::{
    collections::BTreeSet,
    sync::{Arc, OnceLock},
};

use async_trait::async_trait;
use pvlog_api::{
    DeviceSchemaApiError, DeviceSchemaApiUseCases, DeviceSchemaInput, DeviceSchemaListResponse,
};
use pvlog_application::{
    Clock, DeviceSchemaQuery, DeviceSchemaRegistry, DeviceSchemaRegistryError, device_channel,
    merge_and_page_device_schemas, validate_device_schema_with_scheme,
};
use pvlog_domain::{
    AccountId, DeviceSchema, DeviceSchemaId, DeviceSchemaKind, DeviceSchemaSource, SystemId,
    UserId, valid_device_schema_id,
};
use pvlog_storage::{
    AccountRepositoryError, DatabaseTarget, DeviceSchemaRecord, DeviceSchemaRepository,
    ManagementRepository,
};

static BUNDLED_SCHEMAS: OnceLock<Option<DeviceSchemaRegistry>> = OnceLock::new();

/// The schemas compiled into this release, parsed once on first use.
///
/// # Errors
/// Returns a safe error when the embedded document cannot be parsed or fails
/// validation.
pub fn bundled_device_schemas() -> Result<&'static DeviceSchemaRegistry, DeviceSchemaRegistryError>
{
    BUNDLED_SCHEMAS
        .get_or_init(|| DeviceSchemaRegistry::bundled().ok())
        .as_ref()
        .ok_or(DeviceSchemaRegistryError::InvalidDocument)
}

/// Opens the user device-schema repository of the account owning a system.
///
/// Returns `None` when the system is unknown or its storage cannot be reached.
pub async fn device_schema_repository(
    target: &DatabaseTarget,
    management: &dyn ManagementRepository,
    system_id: SystemId,
) -> Option<Box<dyn DeviceSchemaRepository>> {
    let account_id = management
        .system_registry(system_id)
        .await
        .ok()??
        .account_id;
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
                Some(Box::new(pvlog_storage::SqliteDeviceSchemaRepository::new(
                    account,
                )))
            }
            #[cfg(not(feature = "sqlite"))]
            {
                let _ = (management_path, systems_dir, account_id);
                None
            }
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            {
                Some(Box::new(
                    pvlog_storage::PostgresDeviceSchemaRepository::new(url.clone(), account_id),
                ))
            }
            #[cfg(not(feature = "postgres"))]
            {
                let _ = (url, account_id);
                None
            }
        }
    }
}

/// Converts a stored user schema back into its domain representation.
fn record_to_schema(record: &DeviceSchemaRecord) -> Result<DeviceSchema, DeviceSchemaApiError> {
    let mut schema: DeviceSchema = serde_json::from_value(record.document.clone())
        .map_err(|_| DeviceSchemaApiError::Unavailable)?;
    schema.id = DeviceSchemaId(record.id.clone());
    schema.kind = DeviceSchemaKind::parse(&record.kind).ok_or(DeviceSchemaApiError::Unavailable)?;
    schema.manufacturer.clone_from(&record.manufacturer);
    schema.model.clone_from(&record.model);
    schema.revision = record.revision.to_string();
    schema.source = DeviceSchemaSource::User;
    schema.created_at_epoch_millis = Some(record.created_at);
    schema.updated_at_epoch_millis = Some(record.updated_at);
    schema.version =
        u64::try_from(record.version).map_err(|_| DeviceSchemaApiError::Unavailable)?;
    Ok(schema)
}

/// Loads all user schemas of a system, or `None` when the system is unknown.
///
/// # Errors
/// Returns [`DeviceSchemaApiError::Unavailable`] when storage cannot be reached
/// or a stored schema cannot be read.
pub async fn load_user_device_schemas(
    target: &DatabaseTarget,
    management: &dyn ManagementRepository,
    system_id: SystemId,
) -> Result<Option<Vec<DeviceSchema>>, DeviceSchemaApiError> {
    let Some(repository) = device_schema_repository(target, management, system_id).await else {
        return Ok(None);
    };
    let records = repository
        .device_schemas(system_id)
        .await
        .map_err(|_| DeviceSchemaApiError::Unavailable)?;
    records
        .iter()
        .map(record_to_schema)
        .collect::<Result<Vec<_>, _>>()
        .map(Some)
}

/// Serves the device-schema endpoints from bundled and account storage.
pub struct StorageDeviceSchemaApi {
    target: DatabaseTarget,
    management: Arc<dyn ManagementRepository>,
    clock: Arc<dyn Clock>,
}

impl StorageDeviceSchemaApi {
    /// Creates the device-schema API over the given database target,
    /// management repository and clock.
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

    fn now(&self) -> i64 {
        i64::try_from(self.clock.now().epoch_millis()).unwrap_or_default()
    }

    /// Applies saved schemas to pristine unassigned channels already stored
    /// for the system, so a new schema takes effect without another delivery.
    async fn assign_matching_channels(&self, system_id: SystemId) {
        let Some(channel_repository) =
            crate::channels::channel_repository(&self.target, self.management.as_ref(), system_id)
                .await
        else {
            return;
        };
        let Ok(channels) = channel_repository.channels(system_id).await else {
            return;
        };
        let serials: BTreeSet<String> = channels
            .iter()
            .filter(|channel| {
                channel.version == 1
                    && channel.lifecycle == "active"
                    && channel.target_kind == "unassigned"
            })
            .filter_map(|channel| {
                device_channel(&channel.channel_key).map(|device| device.target.serial().to_owned())
            })
            .collect();
        if serials.is_empty() {
            return;
        }
        let _ = crate::discovery::StorageDiscoveryApi::new(
            self.target.clone(),
            self.management.clone(),
            self.clock.clone(),
        )
        .assign_standard_devices(system_id, &serials, self.now())
        .await;
    }

    async fn repository(
        &self,
        system_id: SystemId,
    ) -> Result<Box<dyn DeviceSchemaRepository>, DeviceSchemaApiError> {
        self.management
            .system_registry(system_id)
            .await
            .map_err(|_| DeviceSchemaApiError::Unavailable)?
            .ok_or(DeviceSchemaApiError::NotFound)?;
        device_schema_repository(&self.target, self.management.as_ref(), system_id)
            .await
            .ok_or(DeviceSchemaApiError::Unavailable)
    }
}

fn unavailable(_: AccountRepositoryError) -> DeviceSchemaApiError {
    DeviceSchemaApiError::Unavailable
}

#[async_trait]
impl DeviceSchemaApiUseCases for StorageDeviceSchemaApi {
    async fn list(
        &self,
        system_id: SystemId,
        query: DeviceSchemaQuery,
    ) -> Result<DeviceSchemaListResponse, DeviceSchemaApiError> {
        let registry = bundled_device_schemas().map_err(|_| DeviceSchemaApiError::Unavailable)?;
        let repository = self.repository(system_id).await?;
        let user: Vec<DeviceSchema> = repository
            .device_schemas(system_id)
            .await
            .map_err(unavailable)?
            .iter()
            .map(record_to_schema)
            .collect::<Result<_, _>>()?;
        let page = merge_and_page_device_schemas(registry, &user, &query);
        Ok(DeviceSchemaListResponse {
            revision: page.revision,
            total: page.total,
            offset: page.offset,
            limit: page.limit,
            items: page.items,
        })
    }

    async fn read(
        &self,
        system_id: SystemId,
        schema_id: &str,
    ) -> Result<DeviceSchema, DeviceSchemaApiError> {
        let repository = self.repository(system_id).await?;
        if let Some(record) = repository
            .device_schema(system_id, schema_id)
            .await
            .map_err(unavailable)?
        {
            return record_to_schema(&record);
        }
        let registry = bundled_device_schemas().map_err(|_| DeviceSchemaApiError::Unavailable)?;
        registry
            .get(&DeviceSchemaId(schema_id.to_owned()))
            .cloned()
            .ok_or(DeviceSchemaApiError::NotFound)
    }

    async fn save(
        &self,
        _actor: UserId,
        system_id: SystemId,
        schema_id: &str,
        input: DeviceSchemaInput,
    ) -> Result<DeviceSchema, DeviceSchemaApiError> {
        if !valid_device_schema_id(schema_id) {
            return Err(DeviceSchemaApiError::InvalidInput("invalid_id"));
        }
        let mut schema = DeviceSchema::from(input);
        schema.id = DeviceSchemaId(schema_id.to_owned());
        validate_device_schema_with_scheme(&schema)
            .map_err(|violation| DeviceSchemaApiError::InvalidInput(violation.reason))?;
        let repository = self.repository(system_id).await?;
        let existing = repository
            .device_schema(system_id, schema_id)
            .await
            .map_err(unavailable)?;
        let created_at = existing
            .as_ref()
            .map_or_else(|| self.now(), |record| record.created_at);
        let revision = existing
            .as_ref()
            .map_or(1, |record| record.revision.saturating_add(1));
        schema.revision = revision.to_string();
        let document = serde_json::to_value(&schema)
            .map_err(|_| DeviceSchemaApiError::InvalidInput("invalid_schema"))?;
        let record = repository
            .save_device_schema(&DeviceSchemaRecord {
                system_id,
                id: schema.id.0.clone(),
                kind: schema.kind.as_str().to_owned(),
                manufacturer: schema.manufacturer.clone(),
                model: schema.model.clone(),
                revision,
                document,
                created_at,
                updated_at: self.now(),
                version: 1,
            })
            .await
            .map_err(unavailable)?;
        let stored = record_to_schema(&record)?;
        self.assign_matching_channels(system_id).await;
        Ok(stored)
    }

    async fn delete(
        &self,
        system_id: SystemId,
        schema_id: &str,
    ) -> Result<(), DeviceSchemaApiError> {
        let repository = self.repository(system_id).await?;
        let deleted = repository
            .delete_device_schema(system_id, schema_id)
            .await
            .map_err(unavailable)?;
        if deleted {
            Ok(())
        } else {
            Err(DeviceSchemaApiError::NotFound)
        }
    }
}

/// The account identifier behind a registered system, when known.
pub async fn registered_account(
    management: &dyn ManagementRepository,
    system_id: SystemId,
) -> Option<AccountId> {
    management
        .system_registry(system_id)
        .await
        .ok()?
        .map(|record| record.account_id)
}
