//! Persistence of user-defined device schemas for one system.

use std::fmt;

use async_trait::async_trait;
use pvlog_domain::{AccountId, SystemId};
use serde_json::Value;
use sqlx::Row as _;

use crate::AccountRepositoryError;
#[cfg(feature = "sqlite")]
use crate::RoutedSqliteSystem;

/// A user-defined device schema as stored for one system.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeviceSchemaRecord {
    pub system_id: SystemId,
    pub id: String,
    /// Device kind: `inverter`, `meter`, `battery`, `sensor` or `solar_module`.
    pub kind: String,
    pub manufacturer: String,
    pub model: String,
    /// Revision number of the stored definition.
    pub revision: i64,
    /// The schema definition as JSON.
    pub document: Value,
    pub created_at: i64,
    pub updated_at: i64,
    pub version: i64,
}

/// Persistence of user-defined device schemas within one account.
#[async_trait]
pub trait DeviceSchemaRepository: Send + Sync {
    /// Lists every user schema of a system, ordered by identifier.
    async fn device_schemas(
        &self,
        system_id: SystemId,
    ) -> Result<Vec<DeviceSchemaRecord>, AccountRepositoryError>;
    /// Reads one user schema by identifier.
    async fn device_schema(
        &self,
        system_id: SystemId,
        id: &str,
    ) -> Result<Option<DeviceSchemaRecord>, AccountRepositoryError>;
    /// Inserts or replaces a user schema and returns the stored record.
    async fn save_device_schema(
        &self,
        record: &DeviceSchemaRecord,
    ) -> Result<DeviceSchemaRecord, AccountRepositoryError>;
    /// Deletes a user schema and reports whether it existed.
    async fn delete_device_schema(
        &self,
        system_id: SystemId,
        id: &str,
    ) -> Result<bool, AccountRepositoryError>;
}

fn validate(record: &DeviceSchemaRecord) -> Result<(), AccountRepositoryError> {
    let valid_kind = matches!(
        record.kind.as_str(),
        "inverter" | "meter" | "battery" | "sensor" | "solar_module"
    );
    if record.id.trim().is_empty()
        || record.id.chars().count() > 80
        || !valid_kind
        || record.manufacturer.trim().is_empty()
        || record.model.trim().is_empty()
        || record.revision <= 0
        || record.created_at < 0
        || record.updated_at < record.created_at
        || !record.document.is_object()
    {
        return Err(AccountRepositoryError::InvalidRecord("device schema"));
    }
    Ok(())
}

/// `SQLite` device-schema repository for one routed system database.
#[cfg(feature = "sqlite")]
#[derive(Clone)]
pub struct SqliteDeviceSchemaRepository {
    account: RoutedSqliteSystem,
}

#[cfg(feature = "sqlite")]
impl SqliteDeviceSchemaRepository {
    #[must_use]
    pub fn new(account: RoutedSqliteSystem) -> Self {
        Self { account }
    }
}

#[cfg(feature = "sqlite")]
fn blob(id: uuid::Uuid) -> Vec<u8> {
    id.as_bytes().to_vec()
}

#[cfg(feature = "sqlite")]
fn sqlite_record(
    row: &sqlx::sqlite::SqliteRow,
) -> Result<DeviceSchemaRecord, AccountRepositoryError> {
    let system_bytes: Vec<u8> = row.get("system_id");
    let system_id = uuid::Uuid::from_slice(&system_bytes)
        .map_err(|_| AccountRepositoryError::InvalidStoredValue)?;
    Ok(DeviceSchemaRecord {
        system_id: SystemId::from_uuid(system_id)
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        id: row.get("id"),
        kind: row.get("kind"),
        manufacturer: row.get("manufacturer"),
        model: row.get("model"),
        revision: row.get("revision"),
        document: serde_json::from_str(&row.get::<String, _>("document"))
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
        version: row.get("version"),
    })
}

#[cfg(feature = "sqlite")]
#[async_trait]
impl DeviceSchemaRepository for SqliteDeviceSchemaRepository {
    async fn device_schemas(
        &self,
        system_id: SystemId,
    ) -> Result<Vec<DeviceSchemaRecord>, AccountRepositoryError> {
        let mut connection = self.account.acquire().await?;
        sqlx::query(
            "SELECT system_id,id,kind,manufacturer,model,revision,document_json AS document,\
             created_at,updated_at,version FROM device_schemas \
             WHERE system_id=? ORDER BY id",
        )
        .bind(blob(system_id.as_uuid()))
        .fetch_all(&mut *connection)
        .await?
        .iter()
        .map(sqlite_record)
        .collect()
    }

    async fn device_schema(
        &self,
        system_id: SystemId,
        id: &str,
    ) -> Result<Option<DeviceSchemaRecord>, AccountRepositoryError> {
        let mut connection = self.account.acquire().await?;
        sqlx::query(
            "SELECT system_id,id,kind,manufacturer,model,revision,document_json AS document,\
             created_at,updated_at,version FROM device_schemas \
             WHERE system_id=? AND id=?",
        )
        .bind(blob(system_id.as_uuid()))
        .bind(id)
        .fetch_optional(&mut *connection)
        .await?
        .as_ref()
        .map(sqlite_record)
        .transpose()
    }

    async fn save_device_schema(
        &self,
        record: &DeviceSchemaRecord,
    ) -> Result<DeviceSchemaRecord, AccountRepositoryError> {
        validate(record)?;
        let mut writer = self.account.acquire_writer().await?;
        sqlx::query(
            "INSERT INTO device_schemas \
             (system_id,id,kind,manufacturer,model,revision,document_json,created_at,updated_at,version) \
             VALUES (?,?,?,?,?,?,?,?,?,1) \
             ON CONFLICT(system_id,id) DO UPDATE SET \
             kind=excluded.kind,manufacturer=excluded.manufacturer,model=excluded.model,\
             revision=excluded.revision,document_json=excluded.document_json,\
             updated_at=excluded.updated_at,version=device_schemas.version+1",
        )
        .bind(blob(record.system_id.as_uuid()))
        .bind(&record.id)
        .bind(&record.kind)
        .bind(&record.manufacturer)
        .bind(&record.model)
        .bind(record.revision)
        .bind(record.document.to_string())
        .bind(record.created_at)
        .bind(record.updated_at)
        .execute(writer.connection())
        .await?;
        let row = sqlx::query(
            "SELECT system_id,id,kind,manufacturer,model,revision,document_json AS document,\
             created_at,updated_at,version FROM device_schemas WHERE system_id=? AND id=?",
        )
        .bind(blob(record.system_id.as_uuid()))
        .bind(&record.id)
        .fetch_one(writer.connection())
        .await?;
        sqlite_record(&row)
    }

    async fn delete_device_schema(
        &self,
        system_id: SystemId,
        id: &str,
    ) -> Result<bool, AccountRepositoryError> {
        let mut writer = self.account.acquire_writer().await?;
        Ok(
            sqlx::query("DELETE FROM device_schemas WHERE system_id=? AND id=?")
                .bind(blob(system_id.as_uuid()))
                .bind(id)
                .execute(writer.connection())
                .await?
                .rows_affected()
                > 0,
        )
    }
}

/// `PostgreSQL` device-schema repository scoped to one account.
#[cfg(feature = "postgres")]
#[derive(Clone)]
pub struct PostgresDeviceSchemaRepository {
    url: String,
    account_id: AccountId,
}

#[cfg(feature = "postgres")]
impl PostgresDeviceSchemaRepository {
    #[must_use]
    pub fn new(url: String, account_id: AccountId) -> Self {
        Self { url, account_id }
    }

    async fn connection(&self) -> Result<crate::PostgresConnection, sqlx::Error> {
        crate::postgres_connection(&self.url).await
    }
}

#[cfg(feature = "postgres")]
impl fmt::Debug for PostgresDeviceSchemaRepository {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("PostgresDeviceSchemaRepository")
            .field("url", &"[REDACTED]")
            .field("account_id", &self.account_id)
            .finish()
    }
}

#[cfg(feature = "postgres")]
fn postgres_record(
    row: &sqlx::postgres::PgRow,
) -> Result<DeviceSchemaRecord, AccountRepositoryError> {
    Ok(DeviceSchemaRecord {
        system_id: SystemId::from_uuid(row.get("system_id"))
            .map_err(|_| AccountRepositoryError::InvalidStoredValue)?,
        id: row.get("id"),
        kind: row.get("kind"),
        manufacturer: row.get("manufacturer"),
        model: row.get("model"),
        revision: row.get("revision"),
        document: row.get("document"),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
        version: row.get("version"),
    })
}

#[cfg(feature = "postgres")]
#[async_trait]
impl DeviceSchemaRepository for PostgresDeviceSchemaRepository {
    async fn device_schemas(
        &self,
        system_id: SystemId,
    ) -> Result<Vec<DeviceSchemaRecord>, AccountRepositoryError> {
        let mut connection = self.connection().await?;
        let rows = sqlx::query(
            "SELECT system_id,id,kind,manufacturer,model,revision,document,\
             created_at,updated_at,version FROM account_data.device_schemas \
             WHERE account_id=$1 AND system_id=$2 ORDER BY id",
        )
        .bind(self.account_id.as_uuid())
        .bind(system_id.as_uuid())
        .fetch_all(&mut *connection)
        .await?;
        connection.close().await?;
        rows.iter().map(postgres_record).collect()
    }

    async fn device_schema(
        &self,
        system_id: SystemId,
        id: &str,
    ) -> Result<Option<DeviceSchemaRecord>, AccountRepositoryError> {
        let mut connection = self.connection().await?;
        let row = sqlx::query(
            "SELECT system_id,id,kind,manufacturer,model,revision,document,\
             created_at,updated_at,version FROM account_data.device_schemas \
             WHERE account_id=$1 AND system_id=$2 AND id=$3",
        )
        .bind(self.account_id.as_uuid())
        .bind(system_id.as_uuid())
        .bind(id)
        .fetch_optional(&mut *connection)
        .await?;
        connection.close().await?;
        row.as_ref().map(postgres_record).transpose()
    }

    async fn save_device_schema(
        &self,
        record: &DeviceSchemaRecord,
    ) -> Result<DeviceSchemaRecord, AccountRepositoryError> {
        validate(record)?;
        let mut connection = self.connection().await?;
        sqlx::query(
            "INSERT INTO account_data.device_schemas \
             (account_id,system_id,id,kind,manufacturer,model,revision,document,\
              created_at,updated_at,version) \
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1) \
             ON CONFLICT(account_id,system_id,id) DO UPDATE SET \
             kind=excluded.kind,manufacturer=excluded.manufacturer,model=excluded.model,\
             revision=excluded.revision,document=excluded.document,\
             updated_at=excluded.updated_at,\
             version=account_data.device_schemas.version+1",
        )
        .bind(self.account_id.as_uuid())
        .bind(record.system_id.as_uuid())
        .bind(&record.id)
        .bind(&record.kind)
        .bind(&record.manufacturer)
        .bind(&record.model)
        .bind(record.revision)
        .bind(&record.document)
        .bind(record.created_at)
        .bind(record.updated_at)
        .execute(&mut *connection)
        .await?;
        let row = sqlx::query(
            "SELECT system_id,id,kind,manufacturer,model,revision,document,\
             created_at,updated_at,version FROM account_data.device_schemas \
             WHERE account_id=$1 AND system_id=$2 AND id=$3",
        )
        .bind(self.account_id.as_uuid())
        .bind(record.system_id.as_uuid())
        .bind(&record.id)
        .fetch_one(&mut *connection)
        .await?;
        connection.close().await?;
        postgres_record(&row)
    }

    async fn delete_device_schema(
        &self,
        system_id: SystemId,
        id: &str,
    ) -> Result<bool, AccountRepositoryError> {
        let mut connection = self.connection().await?;
        let deleted = sqlx::query(
            "DELETE FROM account_data.device_schemas \
             WHERE account_id=$1 AND system_id=$2 AND id=$3",
        )
        .bind(self.account_id.as_uuid())
        .bind(system_id.as_uuid())
        .bind(id)
        .execute(&mut *connection)
        .await?
        .rows_affected();
        connection.close().await?;
        Ok(deleted > 0)
    }
}
