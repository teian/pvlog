//! Concrete storage adapter for the audited system lifecycle service.

use std::sync::Arc;

use async_trait::async_trait;
use pvlog_application::{PortError, SystemLifecycleRecord, SystemLifecycleRepository};
use pvlog_domain::{AccountId, AuditEventId, SystemId, SystemLifecycle, UserId, Visibility};
use sqlx::Row as _;
#[cfg(feature = "sqlite")]
use uuid::Uuid;

#[cfg(feature = "sqlite")]
use crate::SqliteSystemPoolRouter;
use crate::{AuditRecord, ManagementRepository, SystemRegistryRecord};

#[cfg(feature = "sqlite")]
#[derive(Clone)]
pub struct SqliteSystemLifecycleRepository {
    router: SqliteSystemPoolRouter,
    management: Arc<dyn ManagementRepository>,
}

#[cfg(feature = "sqlite")]
impl SqliteSystemLifecycleRepository {
    #[must_use]
    pub fn new(router: SqliteSystemPoolRouter, management: Arc<dyn ManagementRepository>) -> Self {
        Self { router, management }
    }

    async fn account_for(&self, system_id: SystemId) -> Result<AccountId, PortError> {
        self.management
            .system_registry(system_id)
            .await
            .map_err(|_| PortError::Unavailable)?
            .map(|record| record.account_id)
            .ok_or(PortError::NotFound)
    }
}

#[cfg(feature = "sqlite")]
#[async_trait]
impl SystemLifecycleRepository for SqliteSystemLifecycleRepository {
    async fn system(&self, id: SystemId) -> Result<Option<SystemLifecycleRecord>, PortError> {
        let account_id = match self.account_for(id).await {
            Ok(account_id) => account_id,
            Err(PortError::NotFound) => return Ok(None),
            Err(error) => return Err(error),
        };
        let system = self
            .router
            .route(id)
            .await
            .map_err(|error| route_error(&error))?;
        let mut connection = system
            .acquire()
            .await
            .map_err(|error| route_error(&error))?;
        let row = sqlx::query(
            "SELECT id,name,description,commissioning_date,timezone,location_label,country_code,\
             latitude_e6,longitude_e6,status_interval_seconds,declared_capacity_watts,visibility,\
             lifecycle,version,created_at,updated_at,\
             (SELECT SUM(p.rated_power_watts) FROM pv_strings p \
              JOIN inverters i ON i.id=p.inverter_id WHERE i.system_id=systems.id) \
             AS derived_capacity_watts FROM systems WHERE id=?",
        )
        .bind(blob(id.as_uuid()))
        .fetch_optional(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        row.map(|row| sqlite_record(account_id, &row)).transpose()
    }

    /// Provisions the system's own database first, then stores the system in
    /// it and finally routes to it. A process stopping in between leaves a
    /// provisioned database without a registered system, which creating the
    /// system again completes.
    async fn create(&self, record: SystemLifecycleRecord) -> Result<(), PortError> {
        let provisioner = self.router.provisioner();
        provisioner
            .provision(record.id, record.account_id)
            .await
            .map_err(|_| PortError::Unavailable)?;
        let system = self
            .router
            .route(record.id)
            .await
            .map_err(|error| route_error(&error))?;
        let mut writer = system
            .acquire_writer()
            .await
            .map_err(|error| route_error(&error))?;
        sqlx::query(
            "INSERT INTO systems \
             (id,name,description,commissioning_date,timezone,location_label,country_code, \
              latitude_e6,longitude_e6,status_interval_seconds,declared_capacity_watts, \
              visibility,lifecycle,power_calculation_mode,net_calculation_mode,created_at, \
              updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'reported','separate_flows',?,?) \
             ON CONFLICT(id) DO NOTHING",
        )
        .bind(blob(record.id.as_uuid()))
        .bind(&record.name)
        .bind(&record.description)
        .bind(record.commissioning_date.as_deref())
        .bind(&record.timezone)
        .bind(record.location_label.as_deref())
        .bind(record.country_code.as_deref())
        .bind(record.latitude_microdegrees)
        .bind(record.longitude_microdegrees)
        .bind(i64::from(record.status_interval_seconds))
        .bind(record.declared_capacity_watts)
        .bind(visibility_name(record.visibility))
        .bind(lifecycle_name(record.lifecycle))
        .bind(record.created_at)
        .bind(record.updated_at)
        .execute(writer.connection())
        .await
        .map_err(|_| PortError::Unavailable)?;
        self.management
            .save_system_registry(&SystemRegistryRecord {
                system_id: record.id,
                account_id: record.account_id,
                created_at: record.created_at,
                updated_at: record.updated_at,
            })
            .await
            .map_err(|_| PortError::Unavailable)
    }

    async fn save(
        &self,
        record: SystemLifecycleRecord,
        expected_version: u64,
    ) -> Result<bool, PortError> {
        let account_id = self.account_for(record.id).await?;
        if account_id != record.account_id {
            return Err(PortError::Conflict);
        }
        let system = self
            .router
            .route(record.id)
            .await
            .map_err(|error| route_error(&error))?;
        let mut writer = system
            .acquire_writer()
            .await
            .map_err(|error| route_error(&error))?;
        let changed = sqlx::query(
            "UPDATE systems SET name=?,description=?,commissioning_date=?,timezone=?,\
             location_label=?,country_code=?,latitude_e6=?,longitude_e6=?,status_interval_seconds=?,\
             declared_capacity_watts=?,visibility=?,lifecycle=?,updated_at=?,version=version+1 \
             WHERE id=? AND version=?",
        )
        .bind(&record.name)
        .bind(&record.description)
        .bind(record.commissioning_date.as_deref())
        .bind(&record.timezone)
        .bind(record.location_label.as_deref())
        .bind(record.country_code.as_deref())
        .bind(record.latitude_microdegrees)
        .bind(record.longitude_microdegrees)
        .bind(i64::from(record.status_interval_seconds))
        .bind(record.declared_capacity_watts)
        .bind(visibility_name(record.visibility))
        .bind(lifecycle_name(record.lifecycle))
        .bind(record.updated_at)
        .bind(blob(record.id.as_uuid()))
        .bind(i64::try_from(expected_version).map_err(|_| PortError::Conflict)?)
        .execute(writer.connection())
        .await
        .map_err(|_| PortError::Unavailable)?
        .rows_affected()
            == 1;
        if changed {
            self.management
                .save_system_registry(&SystemRegistryRecord {
                    system_id: record.id,
                    account_id,
                    created_at: record.created_at,
                    updated_at: record.updated_at,
                })
                .await
                .map_err(|_| PortError::Unavailable)?;
        }
        Ok(changed)
    }

    /// Moves the system's database to quarantine, unchanged, and removes the
    /// system from routing. The version is checked under the writer lane, so
    /// no write slips in between.
    async fn delete(&self, id: SystemId, expected_version: u64) -> Result<bool, PortError> {
        self.account_for(id).await?;
        let system = self
            .router
            .route(id)
            .await
            .map_err(|error| route_error(&error))?;
        let mut writer = system
            .acquire_writer()
            .await
            .map_err(|error| route_error(&error))?;
        let version: Option<i64> = sqlx::query_scalar("SELECT version FROM systems WHERE id=?")
            .bind(blob(id.as_uuid()))
            .fetch_optional(writer.connection())
            .await
            .map_err(|_| PortError::Unavailable)?;
        if version != Some(i64::try_from(expected_version).map_err(|_| PortError::Conflict)?) {
            return Ok(false);
        }
        let provisioner = self.router.provisioner();
        provisioner
            .deprovision(id)
            .await
            .map_err(|_| PortError::Unavailable)?;
        drop(writer);
        self.router.forget(id).await;
        self.management
            .delete_system_registry(id)
            .await
            .map_err(|_| PortError::Unavailable)?;
        Ok(true)
    }

    async fn audit(
        &self,
        actor: UserId,
        id: SystemId,
        action: &'static str,
        outcome: &'static str,
        now: i64,
    ) -> Result<(), PortError> {
        // A deleted system has left the registry, but its quarantined database
        // still names the account the deletion is audited for.
        let account_id = match self
            .management
            .system_registry(id)
            .await
            .map_err(|_| PortError::Unavailable)?
        {
            Some(record) => record.account_id,
            None => self
                .router
                .provisioner()
                .account_of(id)
                .await
                .map_err(|_| PortError::NotFound)?,
        };
        append_management_audit(
            &*self.management,
            account_id,
            actor,
            id,
            action,
            outcome,
            now,
        )
        .await
    }
}

#[cfg(feature = "postgres")]
#[derive(Clone)]
pub struct PostgresSystemLifecycleRepository {
    url: String,
    management: Arc<dyn ManagementRepository>,
}

#[cfg(feature = "postgres")]
impl PostgresSystemLifecycleRepository {
    #[must_use]
    pub fn new(url: String, management: Arc<dyn ManagementRepository>) -> Self {
        Self { url, management }
    }

    async fn account_for(&self, system_id: SystemId) -> Result<AccountId, PortError> {
        self.management
            .system_registry(system_id)
            .await
            .map_err(|_| PortError::Unavailable)?
            .map(|record| record.account_id)
            .ok_or(PortError::NotFound)
    }
}

#[cfg(feature = "postgres")]
#[async_trait]
impl SystemLifecycleRepository for PostgresSystemLifecycleRepository {
    async fn system(&self, id: SystemId) -> Result<Option<SystemLifecycleRecord>, PortError> {
        let account_id = match self.account_for(id).await {
            Ok(account_id) => account_id,
            Err(PortError::NotFound) => return Ok(None),
            Err(error) => return Err(error),
        };
        let mut connection = crate::postgres_connection(&self.url)
            .await
            .map_err(|_| PortError::Unavailable)?;
        let row = sqlx::query("SELECT id,name,description,commissioning_date::TEXT AS commissioning_date,timezone,location_label,country_code,latitude_e6,longitude_e6,status_interval_seconds,declared_capacity_watts,visibility,lifecycle,version,created_at,updated_at,(SELECT SUM(p.rated_power_watts)::BIGINT FROM account_data.pv_strings p JOIN account_data.inverters i ON i.account_id=p.account_id AND i.id=p.inverter_id WHERE i.account_id=account_data.systems.account_id AND i.system_id=account_data.systems.id) AS derived_capacity_watts FROM account_data.systems WHERE account_id=$1 AND id=$2")
            .bind(account_id.as_uuid()).bind(id.as_uuid()).fetch_optional(&mut *connection).await
            .map_err(|_| PortError::Unavailable)?;
        connection
            .close()
            .await
            .map_err(|_| PortError::Unavailable)?;
        row.map(|row| postgres_record(account_id, &row)).transpose()
    }

    async fn create(&self, record: SystemLifecycleRecord) -> Result<(), PortError> {
        let mut connection = crate::postgres_connection(&self.url)
            .await
            .map_err(|_| PortError::Unavailable)?;
        sqlx::query("INSERT INTO account_data.systems (account_id,id,name,description,commissioning_date,timezone,location_label,country_code,latitude_e6,longitude_e6,status_interval_seconds,declared_capacity_watts,visibility,lifecycle,power_calculation_mode,net_calculation_mode,created_at,updated_at) VALUES ($1,$2,$3,$4,$5::DATE,$6,$7,$8,$9,$10,$11,$12,$13,$14,'reported','separate_flows',$15,$16)")
            .bind(record.account_id.as_uuid()).bind(record.id.as_uuid()).bind(&record.name).bind(&record.description).bind(record.commissioning_date.as_deref()).bind(&record.timezone).bind(record.location_label.as_deref()).bind(record.country_code.as_deref()).bind(record.latitude_microdegrees).bind(record.longitude_microdegrees).bind(i32::try_from(record.status_interval_seconds).map_err(|_| PortError::Unavailable)?).bind(record.declared_capacity_watts).bind(visibility_name(record.visibility)).bind(lifecycle_name(record.lifecycle)).bind(record.created_at).bind(record.updated_at).execute(&mut *connection).await.map_err(|_| PortError::Unavailable)?;
        connection
            .close()
            .await
            .map_err(|_| PortError::Unavailable)?;
        self.management
            .save_system_registry(&SystemRegistryRecord {
                system_id: record.id,
                account_id: record.account_id,
                created_at: record.created_at,
                updated_at: record.updated_at,
            })
            .await
            .map_err(|_| PortError::Unavailable)
    }

    async fn save(
        &self,
        record: SystemLifecycleRecord,
        expected_version: u64,
    ) -> Result<bool, PortError> {
        let account_id = self.account_for(record.id).await?;
        if account_id != record.account_id {
            return Err(PortError::Conflict);
        }
        let mut connection = crate::postgres_connection(&self.url)
            .await
            .map_err(|_| PortError::Unavailable)?;
        let changed = sqlx::query("UPDATE account_data.systems SET name=$1,description=$2,commissioning_date=$3::DATE,timezone=$4,location_label=$5,country_code=$6,latitude_e6=$7,longitude_e6=$8,status_interval_seconds=$9,declared_capacity_watts=$10,visibility=$11,lifecycle=$12,updated_at=$13,version=version+1 WHERE account_id=$14 AND id=$15 AND version=$16")
            .bind(&record.name).bind(&record.description).bind(record.commissioning_date.as_deref()).bind(&record.timezone).bind(record.location_label.as_deref()).bind(record.country_code.as_deref()).bind(record.latitude_microdegrees).bind(record.longitude_microdegrees).bind(i32::try_from(record.status_interval_seconds).map_err(|_| PortError::Unavailable)?).bind(record.declared_capacity_watts).bind(visibility_name(record.visibility)).bind(lifecycle_name(record.lifecycle)).bind(record.updated_at).bind(account_id.as_uuid()).bind(record.id.as_uuid()).bind(i64::try_from(expected_version).map_err(|_| PortError::Conflict)?).execute(&mut *connection).await.map_err(|_| PortError::Unavailable)?.rows_affected() == 1;
        connection
            .close()
            .await
            .map_err(|_| PortError::Unavailable)?;
        if changed {
            self.management
                .save_system_registry(&SystemRegistryRecord {
                    system_id: record.id,
                    account_id,
                    created_at: record.created_at,
                    updated_at: record.updated_at,
                })
                .await
                .map_err(|_| PortError::Unavailable)?;
        }
        Ok(changed)
    }

    async fn delete(&self, id: SystemId, expected_version: u64) -> Result<bool, PortError> {
        let account_id = self.account_for(id).await?;
        let mut connection = crate::postgres_connection(&self.url)
            .await
            .map_err(|_| PortError::Unavailable)?;
        let deleted = sqlx::query(
            "DELETE FROM account_data.systems WHERE account_id=$1 AND id=$2 AND version=$3",
        )
        .bind(account_id.as_uuid())
        .bind(id.as_uuid())
        .bind(i64::try_from(expected_version).map_err(|_| PortError::Conflict)?)
        .execute(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?
        .rows_affected()
            == 1;
        connection
            .close()
            .await
            .map_err(|_| PortError::Unavailable)?;
        Ok(deleted)
    }

    async fn audit(
        &self,
        actor: UserId,
        id: SystemId,
        action: &'static str,
        outcome: &'static str,
        now: i64,
    ) -> Result<(), PortError> {
        let account_id = self.account_for(id).await?;
        append_management_audit(
            &*self.management,
            account_id,
            actor,
            id,
            action,
            outcome,
            now,
        )
        .await
    }
}

async fn append_management_audit(
    management: &dyn ManagementRepository,
    account_id: AccountId,
    actor: UserId,
    system_id: SystemId,
    action: &'static str,
    outcome: &'static str,
    now: i64,
) -> Result<(), PortError> {
    let id = AuditEventId::new();
    let mut event_hash = [0; 32];
    event_hash[..16].copy_from_slice(id.as_uuid().as_bytes());
    event_hash[16..].copy_from_slice(id.as_uuid().as_bytes());
    management
        .append_audit(&AuditRecord {
            id,
            occurred_at: now,
            request_id: None,
            actor_type: "user".to_owned(),
            actor_id: Some(actor.as_uuid()),
            account_id: Some(account_id),
            action: action.to_owned(),
            target_type: "system".to_owned(),
            target_id: Some(system_id.as_uuid()),
            outcome: outcome.to_owned(),
            previous_event_hash: None,
            event_hash,
            safe_metadata: serde_json::json!({}),
        })
        .await
        .map_err(|_| PortError::Unavailable)
}

fn visibility_name(visibility: Visibility) -> &'static str {
    match visibility {
        Visibility::Private => "private",
        Visibility::Account => "account",
        Visibility::Unlisted => "unlisted",
        Visibility::Public => "public",
    }
}

fn lifecycle_name(lifecycle: SystemLifecycle) -> &'static str {
    match lifecycle {
        SystemLifecycle::Active => "active",
        SystemLifecycle::Archived => "archived",
        SystemLifecycle::PendingDeletion => "deleting",
    }
}

fn parse_visibility(value: &str) -> Result<Visibility, PortError> {
    match value {
        "private" => Ok(Visibility::Private),
        "account" => Ok(Visibility::Account),
        "unlisted" => Ok(Visibility::Unlisted),
        "public" => Ok(Visibility::Public),
        _ => Err(PortError::Unavailable),
    }
}

fn parse_lifecycle(value: &str) -> Result<SystemLifecycle, PortError> {
    match value {
        "active" => Ok(SystemLifecycle::Active),
        "archived" => Ok(SystemLifecycle::Archived),
        "deleting" => Ok(SystemLifecycle::PendingDeletion),
        _ => Err(PortError::Unavailable),
    }
}

/// Narrows a stored coordinate to the microdegree range the schema enforces.
#[cfg(feature = "sqlite")]
fn coordinate(value: Option<i64>) -> Result<Option<i32>, PortError> {
    value
        .map(i32::try_from)
        .transpose()
        .map_err(|_| PortError::Unavailable)
}

#[cfg(feature = "sqlite")]
fn blob(id: Uuid) -> Vec<u8> {
    id.as_bytes().to_vec()
}

#[cfg(feature = "sqlite")]
fn sqlite_record(
    account_id: AccountId,
    row: &sqlx::sqlite::SqliteRow,
) -> Result<SystemLifecycleRecord, PortError> {
    let id = Uuid::from_slice(&row.get::<Vec<u8>, _>("id")).map_err(|_| PortError::Unavailable)?;
    Ok(SystemLifecycleRecord {
        id: SystemId::from_uuid(id).map_err(|_| PortError::Unavailable)?,
        account_id,
        name: row.get("name"),
        description: row.get("description"),
        commissioning_date: row.get("commissioning_date"),
        timezone: row.get("timezone"),
        location_label: row.get("location_label"),
        country_code: row.get("country_code"),
        latitude_microdegrees: coordinate(row.get("latitude_e6"))?,
        longitude_microdegrees: coordinate(row.get("longitude_e6"))?,
        status_interval_seconds: u32::try_from(row.get::<i64, _>("status_interval_seconds"))
            .map_err(|_| PortError::Unavailable)?,
        declared_capacity_watts: row.get("declared_capacity_watts"),
        derived_capacity_watts: row.get("derived_capacity_watts"),
        visibility: parse_visibility(&row.get::<String, _>("visibility"))?,
        lifecycle: parse_lifecycle(&row.get::<String, _>("lifecycle"))?,
        version: u64::try_from(row.get::<i64, _>("version")).map_err(|_| PortError::Unavailable)?,
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    })
}

#[cfg(feature = "postgres")]
fn postgres_record(
    account_id: AccountId,
    row: &sqlx::postgres::PgRow,
) -> Result<SystemLifecycleRecord, PortError> {
    Ok(SystemLifecycleRecord {
        id: SystemId::from_uuid(row.get("id")).map_err(|_| PortError::Unavailable)?,
        account_id,
        name: row.get("name"),
        description: row.try_get("description").unwrap_or_default(),
        commissioning_date: row.try_get("commissioning_date").ok().flatten(),
        timezone: row.get("timezone"),
        location_label: row.get("location_label"),
        country_code: row.get("country_code"),
        latitude_microdegrees: row.get("latitude_e6"),
        longitude_microdegrees: row.get("longitude_e6"),
        status_interval_seconds: u32::try_from(row.get::<i32, _>("status_interval_seconds"))
            .map_err(|_| PortError::Unavailable)?,
        declared_capacity_watts: row.get("declared_capacity_watts"),
        derived_capacity_watts: row.get("derived_capacity_watts"),
        visibility: parse_visibility(&row.get::<String, _>("visibility"))?,
        lifecycle: parse_lifecycle(&row.get::<String, _>("lifecycle"))?,
        version: u64::try_from(row.get::<i64, _>("version")).map_err(|_| PortError::Unavailable)?,
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
    })
}

#[cfg(feature = "sqlite")]
fn route_error(error: &crate::SqliteRoutingError) -> PortError {
    if error.is_missing_system() {
        PortError::NotFound
    } else {
        PortError::Unavailable
    }
}
