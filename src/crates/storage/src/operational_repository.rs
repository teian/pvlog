//! Rollup, integration, and job repositories shared by storage engines.

#[cfg(feature = "postgres")]
use std::fmt;
#[cfg(feature = "sqlite")]
use std::path::PathBuf;

use async_trait::async_trait;
use pvlog_domain::{AccountId, AlertRuleId, JobId, ProviderId, SystemId, WebhookSubscriptionId};
use serde_json::Value;
use sqlx::Row as _;
use thiserror::Error;
use uuid::Uuid;

#[cfg(feature = "sqlite")]
use crate::RoutedSqliteSystem;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RollupRecord {
    pub system_id: SystemId,
    /// Equipment level the bucket describes; `scope_id` carries the system
    /// identifier when the scope is the system itself.
    pub scope_kind: String,
    pub scope_id: Uuid,
    pub resolution: String,
    pub bucket_start: i64,
    pub bucket_end: i64,
    pub timezone: String,
    pub generation: i64,
    pub point_count: i64,
    pub expected_count: i64,
    pub generation_energy_wh: Option<i64>,
    pub consumption_energy_wh: Option<i64>,
    pub generation_power_min_watts: Option<i64>,
    pub generation_power_max_watts: Option<i64>,
    pub generation_power_first_watts: Option<i64>,
    pub generation_power_last_watts: Option<i64>,
    pub quality_flags: i32,
    pub coverage_basis_points: i32,
    pub calculated_at: i64,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DailySummaryRecord {
    pub system_id: SystemId,
    pub local_date: String,
    pub timezone: String,
    pub generation: i64,
    pub generation_energy_wh: Option<i64>,
    pub consumption_energy_wh: Option<i64>,
    pub coverage_basis_points: i32,
    pub quality_flags: i32,
    pub calculated_at: i64,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LifetimeSummaryRecord {
    pub system_id: SystemId,
    pub generation: i64,
    pub first_observation_at: Option<i64>,
    pub last_observation_at: Option<i64>,
    pub generation_energy_wh: Option<i64>,
    pub consumption_energy_wh: Option<i64>,
    pub coverage_basis_points: i32,
    pub calculated_at: i64,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AlertRuleRecord {
    pub id: AlertRuleId,
    pub system_id: SystemId,
    pub name: String,
    pub alert_kind: String,
    pub enabled: bool,
    pub condition: Value,
    pub schedule: Value,
    pub debounce_seconds: i64,
    pub cooldown_seconds: i64,
    pub created_at: i64,
    pub updated_at: i64,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WebhookSubscriptionRecord {
    pub id: WebhookSubscriptionId,
    pub name: String,
    pub endpoint_url: String,
    pub state: String,
    pub event_types: Value,
    pub encryption_key_id: String,
    pub encrypted_signing_secret: Vec<u8>,
    /// Challenge digest while the endpoint awaits verification.
    pub verification_digest: Option<Vec<u8>>,
    pub created_at: i64,
    pub updated_at: i64,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProviderRecord {
    pub id: ProviderId,
    pub provider_kind: String,
    pub name: String,
    pub enabled: bool,
    pub endpoint_url: Option<String>,
    pub credential_secret_ref: Option<String>,
    pub configuration: Value,
    pub license_metadata: Value,
    pub circuit_state: String,
    pub created_at: i64,
    pub updated_at: i64,
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobRecord {
    pub id: JobId,
    pub job_kind: String,
    pub state: String,
    pub payload: Value,
    pub idempotency_key: Option<String>,
    pub priority: i32,
    pub attempt_count: i32,
    pub max_attempts: i32,
    pub available_at: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobLease {
    pub job: JobRecord,
    pub owner: String,
    pub expires_at: i64,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum JobRetryDisposition {
    RetryAt(i64),
    DeadLetter,
}

#[async_trait]
pub trait OperationalRepository: Send + Sync {
    fn account_id(&self) -> AccountId;
    async fn save_rollup(&self, r: &RollupRecord) -> Result<(), OperationalRepositoryError>;
    async fn rollups(
        &self,
        system_id: SystemId,
        start: i64,
        end: i64,
    ) -> Result<Vec<RollupRecord>, OperationalRepositoryError>;
    async fn save_daily_summary(
        &self,
        r: &DailySummaryRecord,
    ) -> Result<(), OperationalRepositoryError>;
    async fn daily_summary(
        &self,
        system_id: SystemId,
        date: &str,
    ) -> Result<Option<DailySummaryRecord>, OperationalRepositoryError>;
    async fn save_lifetime_summary(
        &self,
        r: &LifetimeSummaryRecord,
    ) -> Result<(), OperationalRepositoryError>;
    async fn lifetime_summary(
        &self,
        system_id: SystemId,
    ) -> Result<Option<LifetimeSummaryRecord>, OperationalRepositoryError>;
    async fn save_alert(&self, r: &AlertRuleRecord) -> Result<(), OperationalRepositoryError>;
    async fn alert(
        &self,
        id: AlertRuleId,
    ) -> Result<Option<AlertRuleRecord>, OperationalRepositoryError>;
    async fn alerts(&self) -> Result<Vec<AlertRuleRecord>, OperationalRepositoryError>;
    async fn delete_alert(&self, id: AlertRuleId) -> Result<bool, OperationalRepositoryError>;
    async fn save_webhook(
        &self,
        r: &WebhookSubscriptionRecord,
    ) -> Result<(), OperationalRepositoryError>;
    async fn webhook(
        &self,
        id: WebhookSubscriptionId,
    ) -> Result<Option<WebhookSubscriptionRecord>, OperationalRepositoryError>;
    async fn webhooks(&self) -> Result<Vec<WebhookSubscriptionRecord>, OperationalRepositoryError>;
    async fn delete_webhook(
        &self,
        id: WebhookSubscriptionId,
    ) -> Result<bool, OperationalRepositoryError>;
    async fn save_provider(&self, r: &ProviderRecord) -> Result<(), OperationalRepositoryError>;
    async fn provider(
        &self,
        id: ProviderId,
    ) -> Result<Option<ProviderRecord>, OperationalRepositoryError>;
    async fn save_job(&self, r: &JobRecord) -> Result<(), OperationalRepositoryError>;
    async fn job(&self, id: JobId) -> Result<Option<JobRecord>, OperationalRepositoryError>;
    async fn lease_job(
        &self,
        owner: &str,
        now: i64,
        lease_expires_at: i64,
    ) -> Result<Option<JobLease>, OperationalRepositoryError>;
    async fn heartbeat_job(
        &self,
        id: JobId,
        owner: &str,
        now: i64,
        lease_expires_at: i64,
    ) -> Result<bool, OperationalRepositoryError>;
    async fn complete_job(
        &self,
        id: JobId,
        owner: &str,
        now: i64,
    ) -> Result<bool, OperationalRepositoryError>;
    async fn retry_job(
        &self,
        id: JobId,
        owner: &str,
        now: i64,
        base_delay_millis: i64,
        max_delay_millis: i64,
        safe_error_code: &str,
    ) -> Result<JobRetryDisposition, OperationalRepositoryError>;
    async fn dead_letter_jobs(
        &self,
        limit: u32,
    ) -> Result<Vec<JobRecord>, OperationalRepositoryError>;
    async fn cancel_job(&self, id: JobId, now: i64) -> Result<bool, OperationalRepositoryError>;
    async fn requeue_job(&self, id: JobId, now: i64) -> Result<bool, OperationalRepositoryError>;
}

/// Operational state of one account on `SQLite`.
///
/// Webhooks, provider configurations and jobs are account-wide and live in the
/// management database. Rollups, summaries and alert rules belong to a system
/// and are read from and written to that system's own database.
#[cfg(feature = "sqlite")]
#[derive(Clone, Debug)]
pub struct SqliteOperationalRepository {
    management_path: PathBuf,
    systems_dir: PathBuf,
    account_id: AccountId,
}
#[cfg(feature = "sqlite")]
impl SqliteOperationalRepository {
    #[must_use]
    pub const fn new(
        management_path: PathBuf,
        systems_dir: PathBuf,
        account_id: AccountId,
    ) -> Self {
        Self {
            management_path,
            systems_dir,
            account_id,
        }
    }

    /// Borrows a connection to the management database.
    async fn management(
        &self,
    ) -> Result<crate::management_pool::ManagementConnection, OperationalRepositoryError> {
        Ok(crate::management_pool::management_connection(&self.management_path).await?)
    }

    /// Routes to the database of a system of this account.
    async fn system(
        &self,
        system_id: SystemId,
    ) -> Result<RoutedSqliteSystem, OperationalRepositoryError> {
        let routed = crate::SqliteSystemPoolRouter::shared(
            self.management_path.clone(),
            self.systems_dir.clone(),
        )?
        .route(system_id)
        .await?;
        if routed.account_id() != self.account_id {
            return Err(OperationalRepositoryError::AccountMismatch);
        }
        Ok(routed)
    }

    /// Routes to a system for reading; a system of another account holds nothing for this one.
    async fn readable_system(
        &self,
        system_id: SystemId,
    ) -> Result<Option<RoutedSqliteSystem>, OperationalRepositoryError> {
        match self.system(system_id).await {
            Ok(system) => Ok(Some(system)),
            Err(
                OperationalRepositoryError::AccountMismatch
                | OperationalRepositoryError::Routing(crate::SqliteRoutingError::RouteNotFound(_)),
            ) => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// Lists the routable systems of this account.
    async fn systems(&self) -> Result<Vec<RoutedSqliteSystem>, OperationalRepositoryError> {
        let ids: Vec<Vec<u8>> = {
            let mut management = self.management().await?;
            sqlx::query_scalar(
                "SELECT system_id FROM system_database_registry \
                 WHERE account_id=? AND lifecycle_state='active' ORDER BY system_id",
            )
            .bind(blob(self.account_id.as_uuid()))
            .fetch_all(&mut *management)
            .await?
        };
        let mut systems = Vec::with_capacity(ids.len());
        for id in ids {
            systems.push(self.system(sid(id, SystemId::from_uuid)?).await?);
        }
        Ok(systems)
    }

    /// Finds the system database that holds an alert rule.
    async fn alert_system(
        &self,
        id: AlertRuleId,
    ) -> Result<Option<RoutedSqliteSystem>, OperationalRepositoryError> {
        for system in self.systems().await? {
            let mut c = system.acquire().await?;
            let found: Option<i64> = sqlx::query_scalar("SELECT 1 FROM alert_rules WHERE id=?")
                .bind(blob(id.as_uuid()))
                .fetch_optional(&mut *c)
                .await?;
            drop(c);
            if found.is_some() {
                return Ok(Some(system));
            }
        }
        Ok(None)
    }
}

#[cfg(feature = "postgres")]
#[derive(Clone)]
pub struct PostgresOperationalRepository {
    url: String,
    account_id: AccountId,
}
#[cfg(feature = "postgres")]
impl PostgresOperationalRepository {
    #[must_use]
    pub fn new(url: String, account_id: AccountId) -> Self {
        Self { url, account_id }
    }
    async fn connection(&self) -> Result<crate::PostgresConnection, sqlx::Error> {
        crate::postgres_connection(&self.url).await
    }
}
#[cfg(feature = "postgres")]
impl fmt::Debug for PostgresOperationalRepository {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PostgresOperationalRepository")
            .field("url", &"[REDACTED]")
            .field("account_id", &self.account_id)
            .finish()
    }
}

#[cfg(feature = "sqlite")]
#[async_trait]
impl OperationalRepository for SqliteOperationalRepository {
    fn account_id(&self) -> AccountId {
        self.account_id
    }
    async fn save_rollup(&self, r: &RollupRecord) -> Result<(), OperationalRepositoryError> {
        validate_period(r.bucket_start, r.bucket_end)?;
        let mut w = self.system(r.system_id).await?.acquire_writer().await?;
        sqlx::query("INSERT INTO telemetry_rollups (system_id,scope_kind,scope_id,resolution,bucket_start,bucket_end,timezone,generation,source_generation,point_count,expected_count,generation_energy_sum_wh,consumption_energy_sum_wh,generation_power_min_watts,generation_power_max_watts,generation_power_first_watts,generation_power_last_watts,quality_flags,coverage_basis_points,calculated_at) VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(system_id,scope_kind,scope_id,resolution,bucket_start,generation) DO UPDATE SET bucket_end=excluded.bucket_end,point_count=excluded.point_count,expected_count=excluded.expected_count,generation_energy_sum_wh=excluded.generation_energy_sum_wh,consumption_energy_sum_wh=excluded.consumption_energy_sum_wh,generation_power_min_watts=excluded.generation_power_min_watts,generation_power_max_watts=excluded.generation_power_max_watts,generation_power_first_watts=excluded.generation_power_first_watts,generation_power_last_watts=excluded.generation_power_last_watts,quality_flags=excluded.quality_flags,coverage_basis_points=excluded.coverage_basis_points,calculated_at=excluded.calculated_at").bind(blob(r.system_id.as_uuid())).bind(&r.scope_kind).bind(blob(r.scope_id)).bind(&r.resolution).bind(r.bucket_start).bind(r.bucket_end).bind(&r.timezone).bind(r.generation).bind(r.point_count).bind(r.expected_count).bind(r.generation_energy_wh).bind(r.consumption_energy_wh).bind(r.generation_power_min_watts).bind(r.generation_power_max_watts).bind(r.generation_power_first_watts).bind(r.generation_power_last_watts).bind(r.quality_flags).bind(r.coverage_basis_points).bind(r.calculated_at).execute(w.connection()).await?;
        Ok(())
    }
    async fn rollups(
        &self,
        s: SystemId,
        start: i64,
        end: i64,
    ) -> Result<Vec<RollupRecord>, OperationalRepositoryError> {
        validate_period(start, end)?;
        let Some(system) = self.readable_system(s).await? else {
            return Ok(Vec::new());
        };
        let mut c = system.acquire().await?;
        let rows=sqlx::query("SELECT system_id,scope_kind,scope_id,resolution,bucket_start,bucket_end,timezone,generation,point_count,expected_count,generation_energy_sum_wh,consumption_energy_sum_wh,generation_power_min_watts,generation_power_max_watts,generation_power_first_watts,generation_power_last_watts,quality_flags,coverage_basis_points,calculated_at FROM telemetry_rollups WHERE system_id=? AND bucket_start>=? AND bucket_start<? ORDER BY bucket_start,resolution,generation").bind(blob(s.as_uuid())).bind(start).bind(end).fetch_all(&mut *c).await?;
        rows.iter().map(sqlite_rollup).collect()
    }
    async fn save_daily_summary(
        &self,
        r: &DailySummaryRecord,
    ) -> Result<(), OperationalRepositoryError> {
        let mut w = self.system(r.system_id).await?.acquire_writer().await?;
        sqlx::query("INSERT INTO system_daily_summaries (system_id,local_date,timezone,generation,generation_energy_wh,consumption_energy_wh,coverage_basis_points,quality_flags,calculated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(system_id,local_date,generation) DO UPDATE SET generation_energy_wh=excluded.generation_energy_wh,consumption_energy_wh=excluded.consumption_energy_wh,coverage_basis_points=excluded.coverage_basis_points,quality_flags=excluded.quality_flags,calculated_at=excluded.calculated_at").bind(blob(r.system_id.as_uuid())).bind(&r.local_date).bind(&r.timezone).bind(r.generation).bind(r.generation_energy_wh).bind(r.consumption_energy_wh).bind(r.coverage_basis_points).bind(r.quality_flags).bind(r.calculated_at).execute(w.connection()).await?;
        Ok(())
    }
    async fn daily_summary(
        &self,
        s: SystemId,
        date: &str,
    ) -> Result<Option<DailySummaryRecord>, OperationalRepositoryError> {
        let Some(system) = self.readable_system(s).await? else {
            return Ok(None);
        };
        let mut c = system.acquire().await?;
        let row=sqlx::query("SELECT system_id,local_date,timezone,generation,generation_energy_wh,consumption_energy_wh,coverage_basis_points,quality_flags,calculated_at FROM system_daily_summaries WHERE system_id=? AND local_date=? ORDER BY generation DESC LIMIT 1").bind(blob(s.as_uuid())).bind(date).fetch_optional(&mut *c).await?;
        row.map(|r| sqlite_daily(&r)).transpose()
    }
    async fn save_lifetime_summary(
        &self,
        r: &LifetimeSummaryRecord,
    ) -> Result<(), OperationalRepositoryError> {
        let mut w = self.system(r.system_id).await?.acquire_writer().await?;
        sqlx::query("INSERT INTO system_lifetime_summaries (system_id,generation,first_observation_at,last_observation_at,generation_energy_wh,consumption_energy_wh,coverage_basis_points,calculated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(system_id) DO UPDATE SET generation=excluded.generation,first_observation_at=excluded.first_observation_at,last_observation_at=excluded.last_observation_at,generation_energy_wh=excluded.generation_energy_wh,consumption_energy_wh=excluded.consumption_energy_wh,coverage_basis_points=excluded.coverage_basis_points,calculated_at=excluded.calculated_at")
            .bind(blob(r.system_id.as_uuid()))
            .bind(r.generation)
            .bind(r.first_observation_at)
            .bind(r.last_observation_at)
            .bind(r.generation_energy_wh)
            .bind(r.consumption_energy_wh)
            .bind(r.coverage_basis_points)
            .bind(r.calculated_at)
            .execute(w.connection())
            .await?;
        Ok(())
    }
    async fn lifetime_summary(
        &self,
        s: SystemId,
    ) -> Result<Option<LifetimeSummaryRecord>, OperationalRepositoryError> {
        let Some(system) = self.readable_system(s).await? else {
            return Ok(None);
        };
        let mut c = system.acquire().await?;
        let row = sqlx::query("SELECT system_id,generation,first_observation_at,last_observation_at,generation_energy_wh,consumption_energy_wh,coverage_basis_points,calculated_at FROM system_lifetime_summaries WHERE system_id=?")
            .bind(blob(s.as_uuid()))
            .fetch_optional(&mut *c)
            .await?;
        row.map(|r| sqlite_lifetime(&r)).transpose()
    }
    async fn save_alert(&self, r: &AlertRuleRecord) -> Result<(), OperationalRepositoryError> {
        // A saved rule keeps its system, as on PostgreSQL: an update is written
        // to the system that holds the rule, never copied into another one.
        let system = match self.alert_system(r.id).await? {
            Some(existing) => existing,
            None => self.system(r.system_id).await?,
        };
        let mut w = system.acquire_writer().await?;
        sqlx::query("INSERT INTO alert_rules (id,system_id,name,alert_kind,enabled,condition_json,schedule_json,debounce_seconds,cooldown_seconds,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,alert_kind=excluded.alert_kind,enabled=excluded.enabled,condition_json=excluded.condition_json,schedule_json=excluded.schedule_json,debounce_seconds=excluded.debounce_seconds,cooldown_seconds=excluded.cooldown_seconds,updated_at=excluded.updated_at,version=version+1").bind(blob(r.id.as_uuid())).bind(blob(r.system_id.as_uuid())).bind(&r.name).bind(&r.alert_kind).bind(r.enabled).bind(serde_json::to_string(&r.condition)?).bind(serde_json::to_string(&r.schedule)?).bind(r.debounce_seconds).bind(r.cooldown_seconds).bind(r.created_at).bind(r.updated_at).execute(w.connection()).await?;
        Ok(())
    }
    async fn alert(
        &self,
        id: AlertRuleId,
    ) -> Result<Option<AlertRuleRecord>, OperationalRepositoryError> {
        let Some(system) = self.alert_system(id).await? else {
            return Ok(None);
        };
        let mut c = system.acquire().await?;
        let row=sqlx::query("SELECT id,system_id,name,alert_kind,enabled,condition_json,schedule_json,debounce_seconds,cooldown_seconds,created_at,updated_at FROM alert_rules WHERE id=?").bind(blob(id.as_uuid())).fetch_optional(&mut *c).await?;
        row.map(|r| sqlite_alert(&r)).transpose()
    }
    async fn alerts(&self) -> Result<Vec<AlertRuleRecord>, OperationalRepositoryError> {
        let mut alerts = Vec::new();
        for system in self.systems().await? {
            let mut c = system.acquire().await?;
            let rows = sqlx::query("SELECT id,system_id,name,alert_kind,enabled,condition_json,schedule_json,debounce_seconds,cooldown_seconds,created_at,updated_at FROM alert_rules").fetch_all(&mut *c).await?;
            for row in &rows {
                alerts.push(sqlite_alert(row)?);
            }
        }
        alerts.sort_by(|a, b| {
            a.name
                .cmp(&b.name)
                .then(a.id.as_uuid().cmp(&b.id.as_uuid()))
        });
        Ok(alerts)
    }
    async fn delete_alert(&self, id: AlertRuleId) -> Result<bool, OperationalRepositoryError> {
        let Some(system) = self.alert_system(id).await? else {
            return Ok(false);
        };
        let mut w = system.acquire_writer().await?;
        let result = sqlx::query("DELETE FROM alert_rules WHERE id=?")
            .bind(blob(id.as_uuid()))
            .execute(w.connection())
            .await?;
        Ok(result.rows_affected() == 1)
    }
    async fn save_webhook(
        &self,
        r: &WebhookSubscriptionRecord,
    ) -> Result<(), OperationalRepositoryError> {
        let mut m = self.management().await?;
        sqlx::query("INSERT INTO account_webhook_subscriptions (id,account_id,name,endpoint_url,state,event_types_json,encryption_key_id,encrypted_signing_secret,verification_digest,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,endpoint_url=excluded.endpoint_url,state=excluded.state,event_types_json=excluded.event_types_json,encryption_key_id=excluded.encryption_key_id,encrypted_signing_secret=excluded.encrypted_signing_secret,verification_digest=excluded.verification_digest,updated_at=excluded.updated_at,version=version+1 WHERE account_webhook_subscriptions.account_id=excluded.account_id").bind(blob(r.id.as_uuid())).bind(blob(self.account_id.as_uuid())).bind(&r.name).bind(&r.endpoint_url).bind(&r.state).bind(serde_json::to_string(&r.event_types)?).bind(&r.encryption_key_id).bind(&r.encrypted_signing_secret).bind(r.verification_digest.as_deref()).bind(r.created_at).bind(r.updated_at).execute(&mut *m).await?;
        Ok(())
    }
    async fn webhook(
        &self,
        id: WebhookSubscriptionId,
    ) -> Result<Option<WebhookSubscriptionRecord>, OperationalRepositoryError> {
        let mut m = self.management().await?;
        let row=sqlx::query("SELECT id,name,endpoint_url,state,event_types_json,encryption_key_id,encrypted_signing_secret,verification_digest,created_at,updated_at FROM account_webhook_subscriptions WHERE id=? AND account_id=?").bind(blob(id.as_uuid())).bind(blob(self.account_id.as_uuid())).fetch_optional(&mut *m).await?;
        row.map(|r| sqlite_webhook(&r)).transpose()
    }
    async fn webhooks(&self) -> Result<Vec<WebhookSubscriptionRecord>, OperationalRepositoryError> {
        let mut m = self.management().await?;
        let rows = sqlx::query("SELECT id,name,endpoint_url,state,event_types_json,encryption_key_id,encrypted_signing_secret,verification_digest,created_at,updated_at FROM account_webhook_subscriptions WHERE account_id=? AND state<>'deleted' ORDER BY name,id").bind(blob(self.account_id.as_uuid())).fetch_all(&mut *m).await?;
        rows.iter().map(sqlite_webhook).collect()
    }
    async fn delete_webhook(
        &self,
        id: WebhookSubscriptionId,
    ) -> Result<bool, OperationalRepositoryError> {
        let mut m = self.management().await?;
        let result = sqlx::query("UPDATE account_webhook_subscriptions SET state='deleted',updated_at=updated_at+1,version=version+1 WHERE id=? AND account_id=? AND state<>'deleted'")
            .bind(blob(id.as_uuid()))
            .bind(blob(self.account_id.as_uuid()))
            .execute(&mut *m)
            .await?;
        Ok(result.rows_affected() == 1)
    }
    async fn save_provider(&self, r: &ProviderRecord) -> Result<(), OperationalRepositoryError> {
        let mut m = self.management().await?;
        sqlx::query("INSERT INTO account_provider_configurations (id,account_id,provider_kind,name,enabled,endpoint_url,credential_secret_ref,configuration_json,license_metadata_json,circuit_state,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,enabled=excluded.enabled,endpoint_url=excluded.endpoint_url,credential_secret_ref=excluded.credential_secret_ref,configuration_json=excluded.configuration_json,license_metadata_json=excluded.license_metadata_json,circuit_state=excluded.circuit_state,updated_at=excluded.updated_at WHERE account_provider_configurations.account_id=excluded.account_id").bind(blob(r.id.as_uuid())).bind(blob(self.account_id.as_uuid())).bind(&r.provider_kind).bind(&r.name).bind(r.enabled).bind(&r.endpoint_url).bind(&r.credential_secret_ref).bind(serde_json::to_string(&r.configuration)?).bind(serde_json::to_string(&r.license_metadata)?).bind(&r.circuit_state).bind(r.created_at).bind(r.updated_at).execute(&mut *m).await?;
        Ok(())
    }
    async fn provider(
        &self,
        id: ProviderId,
    ) -> Result<Option<ProviderRecord>, OperationalRepositoryError> {
        let mut m = self.management().await?;
        let row=sqlx::query("SELECT id,provider_kind,name,enabled,endpoint_url,credential_secret_ref,configuration_json,license_metadata_json,circuit_state,created_at,updated_at FROM account_provider_configurations WHERE id=? AND account_id=?").bind(blob(id.as_uuid())).bind(blob(self.account_id.as_uuid())).fetch_optional(&mut *m).await?;
        row.map(|r| sqlite_provider(&r)).transpose()
    }
    async fn save_job(&self, r: &JobRecord) -> Result<(), OperationalRepositoryError> {
        let mut m = self.management().await?;
        sqlx::query("INSERT INTO account_jobs (id,account_id,job_kind,state,payload_json,idempotency_key,priority,attempt_count,max_attempts,available_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,payload_json=excluded.payload_json,priority=excluded.priority,attempt_count=excluded.attempt_count,max_attempts=excluded.max_attempts,available_at=excluded.available_at,updated_at=excluded.updated_at WHERE account_jobs.account_id=excluded.account_id").bind(blob(r.id.as_uuid())).bind(blob(self.account_id.as_uuid())).bind(&r.job_kind).bind(&r.state).bind(serde_json::to_string(&r.payload)?).bind(&r.idempotency_key).bind(r.priority).bind(r.attempt_count).bind(r.max_attempts).bind(r.available_at).bind(r.created_at).bind(r.updated_at).execute(&mut *m).await?;
        Ok(())
    }
    async fn job(&self, id: JobId) -> Result<Option<JobRecord>, OperationalRepositoryError> {
        let mut m = self.management().await?;
        let row=sqlx::query("SELECT id,job_kind,state,payload_json,idempotency_key,priority,attempt_count,max_attempts,available_at,created_at,updated_at FROM account_jobs WHERE id=? AND account_id=?").bind(blob(id.as_uuid())).bind(blob(self.account_id.as_uuid())).fetch_optional(&mut *m).await?;
        row.map(|r| sqlite_job(&r)).transpose()
    }
    async fn lease_job(
        &self,
        owner: &str,
        now: i64,
        lease_expires_at: i64,
    ) -> Result<Option<JobLease>, OperationalRepositoryError> {
        validate_lease(owner, now, lease_expires_at)?;
        let mut m = self.management().await?;
        let row = sqlx::query("UPDATE account_jobs SET state='leased',lease_owner=?,lease_expires_at=?,last_heartbeat_at=?,attempt_count=attempt_count+1,updated_at=? WHERE id=(SELECT id FROM account_jobs WHERE account_id=? AND available_at<=? AND (state IN ('pending','retry_wait') OR (state='leased' AND lease_expires_at<=?)) ORDER BY priority DESC,available_at,id LIMIT 1) RETURNING id,job_kind,state,payload_json,idempotency_key,priority,attempt_count,max_attempts,available_at,created_at,updated_at")
            .bind(owner).bind(lease_expires_at).bind(now).bind(now).bind(blob(self.account_id.as_uuid())).bind(now).bind(now)
            .fetch_optional(&mut *m).await?;
        row.map(|row| {
            sqlite_job(&row).map(|job| JobLease {
                job,
                owner: owner.to_owned(),
                expires_at: lease_expires_at,
            })
        })
        .transpose()
    }
    async fn heartbeat_job(
        &self,
        id: JobId,
        owner: &str,
        now: i64,
        lease_expires_at: i64,
    ) -> Result<bool, OperationalRepositoryError> {
        validate_lease(owner, now, lease_expires_at)?;
        let mut m = self.management().await?;
        let result = sqlx::query("UPDATE account_jobs SET lease_expires_at=?,last_heartbeat_at=?,updated_at=? WHERE id=? AND account_id=? AND state='leased' AND lease_owner=? AND lease_expires_at>?")
            .bind(lease_expires_at).bind(now).bind(now).bind(blob(id.as_uuid())).bind(blob(self.account_id.as_uuid())).bind(owner).bind(now).execute(&mut *m).await?;
        Ok(result.rows_affected() == 1)
    }
    async fn complete_job(
        &self,
        id: JobId,
        owner: &str,
        now: i64,
    ) -> Result<bool, OperationalRepositoryError> {
        let mut m = self.management().await?;
        let result = sqlx::query("UPDATE account_jobs SET state='completed',lease_owner=NULL,lease_expires_at=NULL,last_heartbeat_at=NULL,completed_at=?,updated_at=? WHERE id=? AND account_id=? AND ((state='leased' AND lease_owner=?) OR state='completed')")
            .bind(now).bind(now).bind(blob(id.as_uuid())).bind(blob(self.account_id.as_uuid())).bind(owner).execute(&mut *m).await?;
        Ok(result.rows_affected() == 1)
    }
    async fn retry_job(
        &self,
        id: JobId,
        owner: &str,
        now: i64,
        base_delay_millis: i64,
        max_delay_millis: i64,
        safe_error_code: &str,
    ) -> Result<JobRetryDisposition, OperationalRepositoryError> {
        let job = self
            .job(id)
            .await?
            .ok_or(OperationalRepositoryError::JobNotFound)?;
        let disposition = retry_disposition(&job, now, base_delay_millis, max_delay_millis)?;
        let (state, available_at) = match disposition {
            JobRetryDisposition::RetryAt(at) => ("retry_wait", at),
            JobRetryDisposition::DeadLetter => ("dead_letter", now),
        };
        let mut m = self.management().await?;
        let result = sqlx::query("UPDATE account_jobs SET state=?,available_at=?,lease_owner=NULL,lease_expires_at=NULL,last_heartbeat_at=NULL,safe_error_code=?,updated_at=? WHERE id=? AND account_id=? AND state='leased' AND lease_owner=?")
            .bind(state).bind(available_at).bind(safe_error_code).bind(now).bind(blob(id.as_uuid())).bind(blob(self.account_id.as_uuid())).bind(owner).execute(&mut *m).await?;
        if result.rows_affected() == 1 {
            Ok(disposition)
        } else {
            Err(OperationalRepositoryError::LeaseLost)
        }
    }
    async fn dead_letter_jobs(
        &self,
        limit: u32,
    ) -> Result<Vec<JobRecord>, OperationalRepositoryError> {
        let mut m = self.management().await?;
        let rows = sqlx::query("SELECT id,job_kind,state,payload_json,idempotency_key,priority,attempt_count,max_attempts,available_at,created_at,updated_at FROM account_jobs WHERE account_id=? AND state='dead_letter' ORDER BY updated_at DESC,id LIMIT ?")
            .bind(blob(self.account_id.as_uuid())).bind(i64::from(limit.min(1_000))).fetch_all(&mut *m).await?;
        rows.iter().map(sqlite_job).collect()
    }
    async fn cancel_job(&self, id: JobId, now: i64) -> Result<bool, OperationalRepositoryError> {
        let mut m = self.management().await?;
        let result = sqlx::query("UPDATE account_jobs SET state='cancelled',lease_owner=NULL,lease_expires_at=NULL,last_heartbeat_at=NULL,completed_at=?,updated_at=? WHERE id=? AND account_id=? AND state NOT IN ('completed','cancelled')")
            .bind(now).bind(now).bind(blob(id.as_uuid())).bind(blob(self.account_id.as_uuid())).execute(&mut *m).await?;
        Ok(result.rows_affected() == 1)
    }
    async fn requeue_job(&self, id: JobId, now: i64) -> Result<bool, OperationalRepositoryError> {
        let mut m = self.management().await?;
        let result = sqlx::query("UPDATE account_jobs SET state='pending',attempt_count=0,available_at=?,lease_owner=NULL,lease_expires_at=NULL,last_heartbeat_at=NULL,safe_error_code=NULL,safe_error_detail=NULL,completed_at=NULL,updated_at=? WHERE id=? AND account_id=? AND state IN ('dead_letter','failed','cancelled')")
            .bind(now).bind(now).bind(blob(id.as_uuid())).bind(blob(self.account_id.as_uuid())).execute(&mut *m).await?;
        Ok(result.rows_affected() == 1)
    }
}

#[cfg(feature = "postgres")]
#[async_trait]
impl OperationalRepository for PostgresOperationalRepository {
    fn account_id(&self) -> AccountId {
        self.account_id
    }
    async fn save_rollup(&self, r: &RollupRecord) -> Result<(), OperationalRepositoryError> {
        validate_period(r.bucket_start, r.bucket_end)?;
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO telemetry.rollups (account_id,system_id,scope_kind,scope_id,resolution,bucket_start,bucket_end,timezone,generation,source_generation,point_count,expected_count,generation_energy_sum_wh,consumption_energy_sum_wh,generation_power_min_watts,generation_power_max_watts,generation_power_first_watts,generation_power_last_watts,quality_flags,coverage_basis_points,calculated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,1,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT(account_id,system_id,scope_kind,scope_id,resolution,bucket_start,generation) DO UPDATE SET bucket_end=excluded.bucket_end,point_count=excluded.point_count,expected_count=excluded.expected_count,generation_energy_sum_wh=excluded.generation_energy_sum_wh,consumption_energy_sum_wh=excluded.consumption_energy_sum_wh,generation_power_min_watts=excluded.generation_power_min_watts,generation_power_max_watts=excluded.generation_power_max_watts,generation_power_first_watts=excluded.generation_power_first_watts,generation_power_last_watts=excluded.generation_power_last_watts,quality_flags=excluded.quality_flags,coverage_basis_points=excluded.coverage_basis_points,calculated_at=excluded.calculated_at").bind(self.account_id.as_uuid()).bind(r.system_id.as_uuid()).bind(&r.scope_kind).bind(r.scope_id).bind(&r.resolution).bind(r.bucket_start).bind(r.bucket_end).bind(&r.timezone).bind(r.generation).bind(r.point_count).bind(r.expected_count).bind(r.generation_energy_wh).bind(r.consumption_energy_wh).bind(r.generation_power_min_watts).bind(r.generation_power_max_watts).bind(r.generation_power_first_watts).bind(r.generation_power_last_watts).bind(r.quality_flags).bind(r.coverage_basis_points).bind(r.calculated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn rollups(
        &self,
        s: SystemId,
        start: i64,
        end: i64,
    ) -> Result<Vec<RollupRecord>, OperationalRepositoryError> {
        validate_period(start, end)?;
        let mut c = self.connection().await?;
        let rows=sqlx::query("SELECT system_id,scope_kind,scope_id,resolution,bucket_start,bucket_end,timezone,generation,point_count,expected_count,generation_energy_sum_wh,consumption_energy_sum_wh,generation_power_min_watts,generation_power_max_watts,generation_power_first_watts,generation_power_last_watts,quality_flags,coverage_basis_points,calculated_at FROM telemetry.rollups WHERE account_id=$1 AND system_id=$2 AND bucket_start>=$3 AND bucket_start<$4 ORDER BY bucket_start,resolution,generation").bind(self.account_id.as_uuid()).bind(s.as_uuid()).bind(start).bind(end).fetch_all(&mut *c).await?;
        c.close().await?;
        rows.iter().map(pg_rollup).collect()
    }
    async fn save_daily_summary(
        &self,
        r: &DailySummaryRecord,
    ) -> Result<(), OperationalRepositoryError> {
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO telemetry.daily_summaries (account_id,system_id,local_date,timezone,generation,generation_energy_wh,consumption_energy_wh,coverage_basis_points,quality_flags,calculated_at) VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(account_id,system_id,local_date,generation) DO UPDATE SET generation_energy_wh=excluded.generation_energy_wh,consumption_energy_wh=excluded.consumption_energy_wh,coverage_basis_points=excluded.coverage_basis_points,quality_flags=excluded.quality_flags,calculated_at=excluded.calculated_at").bind(self.account_id.as_uuid()).bind(r.system_id.as_uuid()).bind(&r.local_date).bind(&r.timezone).bind(r.generation).bind(r.generation_energy_wh).bind(r.consumption_energy_wh).bind(r.coverage_basis_points).bind(r.quality_flags).bind(r.calculated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn daily_summary(
        &self,
        s: SystemId,
        date: &str,
    ) -> Result<Option<DailySummaryRecord>, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let row=sqlx::query("SELECT system_id,local_date::text AS local_date,timezone,generation,generation_energy_wh,consumption_energy_wh,coverage_basis_points,quality_flags,calculated_at FROM telemetry.daily_summaries WHERE account_id=$1 AND system_id=$2 AND local_date=$3::date ORDER BY generation DESC LIMIT 1").bind(self.account_id.as_uuid()).bind(s.as_uuid()).bind(date).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|r| pg_daily(&r)).transpose()
    }
    async fn save_lifetime_summary(
        &self,
        r: &LifetimeSummaryRecord,
    ) -> Result<(), OperationalRepositoryError> {
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO telemetry.lifetime_summaries (account_id,system_id,generation,first_observation_at,last_observation_at,generation_energy_wh,consumption_energy_wh,coverage_basis_points,calculated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(account_id,system_id) DO UPDATE SET generation=excluded.generation,first_observation_at=excluded.first_observation_at,last_observation_at=excluded.last_observation_at,generation_energy_wh=excluded.generation_energy_wh,consumption_energy_wh=excluded.consumption_energy_wh,coverage_basis_points=excluded.coverage_basis_points,calculated_at=excluded.calculated_at").bind(self.account_id.as_uuid()).bind(r.system_id.as_uuid()).bind(r.generation).bind(r.first_observation_at).bind(r.last_observation_at).bind(r.generation_energy_wh).bind(r.consumption_energy_wh).bind(r.coverage_basis_points).bind(r.calculated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn lifetime_summary(
        &self,
        s: SystemId,
    ) -> Result<Option<LifetimeSummaryRecord>, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let row=sqlx::query("SELECT system_id,generation,first_observation_at,last_observation_at,generation_energy_wh,consumption_energy_wh,coverage_basis_points,calculated_at FROM telemetry.lifetime_summaries WHERE account_id=$1 AND system_id=$2").bind(self.account_id.as_uuid()).bind(s.as_uuid()).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|r| pg_lifetime(&r)).transpose()
    }
    async fn save_alert(&self, r: &AlertRuleRecord) -> Result<(), OperationalRepositoryError> {
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO account_data.alert_rules (account_id,id,system_id,name,alert_kind,enabled,condition,schedule,debounce_seconds,cooldown_seconds,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name,alert_kind=excluded.alert_kind,enabled=excluded.enabled,condition=excluded.condition,schedule=excluded.schedule,debounce_seconds=excluded.debounce_seconds,cooldown_seconds=excluded.cooldown_seconds,updated_at=excluded.updated_at,version=account_data.alert_rules.version+1").bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(r.system_id.as_uuid()).bind(&r.name).bind(&r.alert_kind).bind(r.enabled).bind(&r.condition).bind(&r.schedule).bind(r.debounce_seconds).bind(r.cooldown_seconds).bind(r.created_at).bind(r.updated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn alert(
        &self,
        id: AlertRuleId,
    ) -> Result<Option<AlertRuleRecord>, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let row=sqlx::query("SELECT id,system_id,name,alert_kind,enabled,condition,schedule,debounce_seconds,cooldown_seconds,created_at,updated_at FROM account_data.alert_rules WHERE account_id=$1 AND id=$2").bind(self.account_id.as_uuid()).bind(id.as_uuid()).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|r| pg_alert(&r)).transpose()
    }
    async fn alerts(&self) -> Result<Vec<AlertRuleRecord>, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let rows = sqlx::query("SELECT id,system_id,name,alert_kind,enabled,condition,schedule,debounce_seconds,cooldown_seconds,created_at,updated_at FROM account_data.alert_rules WHERE account_id=$1 ORDER BY name,id")
            .bind(self.account_id.as_uuid()).fetch_all(&mut *c).await?;
        c.close().await?;
        rows.iter().map(pg_alert).collect()
    }
    async fn delete_alert(&self, id: AlertRuleId) -> Result<bool, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let result =
            sqlx::query("DELETE FROM account_data.alert_rules WHERE account_id=$1 AND id=$2")
                .bind(self.account_id.as_uuid())
                .bind(id.as_uuid())
                .execute(&mut *c)
                .await?;
        c.close().await?;
        Ok(result.rows_affected() == 1)
    }
    async fn save_webhook(
        &self,
        r: &WebhookSubscriptionRecord,
    ) -> Result<(), OperationalRepositoryError> {
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO integrations.webhook_subscriptions (account_id,id,name,endpoint_url,state,event_types,encryption_key_id,encrypted_signing_secret,verification_digest,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name,endpoint_url=excluded.endpoint_url,state=excluded.state,event_types=excluded.event_types,encryption_key_id=excluded.encryption_key_id,encrypted_signing_secret=excluded.encrypted_signing_secret,verification_digest=excluded.verification_digest,updated_at=excluded.updated_at").bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(&r.name).bind(&r.endpoint_url).bind(&r.state).bind(&r.event_types).bind(&r.encryption_key_id).bind(&r.encrypted_signing_secret).bind(r.verification_digest.as_deref()).bind(r.created_at).bind(r.updated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn webhook(
        &self,
        id: WebhookSubscriptionId,
    ) -> Result<Option<WebhookSubscriptionRecord>, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let row=sqlx::query("SELECT id,name,endpoint_url,state,event_types,encryption_key_id,encrypted_signing_secret,verification_digest,created_at,updated_at FROM integrations.webhook_subscriptions WHERE account_id=$1 AND id=$2").bind(self.account_id.as_uuid()).bind(id.as_uuid()).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|r| pg_webhook(&r)).transpose()
    }
    async fn webhooks(&self) -> Result<Vec<WebhookSubscriptionRecord>, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let rows = sqlx::query("SELECT id,name,endpoint_url,state,event_types,encryption_key_id,encrypted_signing_secret,verification_digest,created_at,updated_at FROM integrations.webhook_subscriptions WHERE account_id=$1 AND state<>'deleted' ORDER BY name,id")
            .bind(self.account_id.as_uuid()).fetch_all(&mut *c).await?;
        c.close().await?;
        rows.iter().map(pg_webhook).collect()
    }
    async fn delete_webhook(
        &self,
        id: WebhookSubscriptionId,
    ) -> Result<bool, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let result = sqlx::query("UPDATE integrations.webhook_subscriptions SET state='deleted',updated_at=updated_at+1 WHERE account_id=$1 AND id=$2 AND state<>'deleted'")
            .bind(self.account_id.as_uuid()).bind(id.as_uuid()).execute(&mut *c).await?;
        c.close().await?;
        Ok(result.rows_affected() == 1)
    }
    async fn save_provider(&self, r: &ProviderRecord) -> Result<(), OperationalRepositoryError> {
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO integrations.providers (account_id,id,provider_kind,name,enabled,endpoint_url,credential_secret_ref,configuration,license_metadata,circuit_state,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(account_id,id) DO UPDATE SET name=excluded.name,enabled=excluded.enabled,endpoint_url=excluded.endpoint_url,credential_secret_ref=excluded.credential_secret_ref,configuration=excluded.configuration,license_metadata=excluded.license_metadata,circuit_state=excluded.circuit_state,updated_at=excluded.updated_at").bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(&r.provider_kind).bind(&r.name).bind(r.enabled).bind(&r.endpoint_url).bind(&r.credential_secret_ref).bind(&r.configuration).bind(&r.license_metadata).bind(&r.circuit_state).bind(r.created_at).bind(r.updated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn provider(
        &self,
        id: ProviderId,
    ) -> Result<Option<ProviderRecord>, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let row=sqlx::query("SELECT id,provider_kind,name,enabled,endpoint_url,credential_secret_ref,configuration,license_metadata,circuit_state,created_at,updated_at FROM integrations.providers WHERE account_id=$1 AND id=$2").bind(self.account_id.as_uuid()).bind(id.as_uuid()).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|r| pg_provider(&r)).transpose()
    }
    async fn save_job(&self, r: &JobRecord) -> Result<(), OperationalRepositoryError> {
        let mut c = self.connection().await?;
        sqlx::query("INSERT INTO jobs.account_jobs (account_id,id,job_kind,state,payload,idempotency_key,priority,attempt_count,max_attempts,available_at,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(account_id,id) DO UPDATE SET state=excluded.state,payload=excluded.payload,priority=excluded.priority,attempt_count=excluded.attempt_count,max_attempts=excluded.max_attempts,available_at=excluded.available_at,updated_at=excluded.updated_at").bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(&r.job_kind).bind(&r.state).bind(&r.payload).bind(&r.idempotency_key).bind(r.priority).bind(r.attempt_count).bind(r.max_attempts).bind(r.available_at).bind(r.created_at).bind(r.updated_at).execute(&mut *c).await?;
        c.close().await?;
        Ok(())
    }
    async fn job(&self, id: JobId) -> Result<Option<JobRecord>, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let row=sqlx::query("SELECT id,job_kind,state,payload,idempotency_key,priority,attempt_count,max_attempts,available_at,created_at,updated_at FROM jobs.account_jobs WHERE account_id=$1 AND id=$2").bind(self.account_id.as_uuid()).bind(id.as_uuid()).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|r| pg_job(&r)).transpose()
    }
    async fn lease_job(
        &self,
        owner: &str,
        now: i64,
        lease_expires_at: i64,
    ) -> Result<Option<JobLease>, OperationalRepositoryError> {
        validate_lease(owner, now, lease_expires_at)?;
        let mut c = self.connection().await?;
        let row = sqlx::query("WITH candidate AS (SELECT id FROM jobs.account_jobs WHERE account_id=$1 AND available_at<=$2 AND (state IN ('pending','retry_wait') OR (state='leased' AND lease_expires_at<=$2)) ORDER BY priority DESC,available_at,id FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE jobs.account_jobs j SET state='leased',lease_owner=$3,lease_expires_at=$4,last_heartbeat_at=$2,attempt_count=j.attempt_count+1,updated_at=$2 FROM candidate WHERE j.account_id=$1 AND j.id=candidate.id RETURNING j.id,j.job_kind,j.state,j.payload,j.idempotency_key,j.priority,j.attempt_count,j.max_attempts,j.available_at,j.created_at,j.updated_at")
            .bind(self.account_id.as_uuid()).bind(now).bind(owner).bind(lease_expires_at).fetch_optional(&mut *c).await?;
        c.close().await?;
        row.map(|row| {
            pg_job(&row).map(|job| JobLease {
                job,
                owner: owner.to_owned(),
                expires_at: lease_expires_at,
            })
        })
        .transpose()
    }
    async fn heartbeat_job(
        &self,
        id: JobId,
        owner: &str,
        now: i64,
        lease_expires_at: i64,
    ) -> Result<bool, OperationalRepositoryError> {
        validate_lease(owner, now, lease_expires_at)?;
        let mut c = self.connection().await?;
        let result = sqlx::query("UPDATE jobs.account_jobs SET lease_expires_at=$1,last_heartbeat_at=$2,updated_at=$2 WHERE account_id=$3 AND id=$4 AND state='leased' AND lease_owner=$5 AND lease_expires_at>$2")
            .bind(lease_expires_at).bind(now).bind(self.account_id.as_uuid()).bind(id.as_uuid()).bind(owner).execute(&mut *c).await?;
        c.close().await?;
        Ok(result.rows_affected() == 1)
    }
    async fn complete_job(
        &self,
        id: JobId,
        owner: &str,
        now: i64,
    ) -> Result<bool, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let result = sqlx::query("UPDATE jobs.account_jobs SET state='completed',lease_owner=NULL,lease_expires_at=NULL,last_heartbeat_at=NULL,completed_at=$1,updated_at=$1 WHERE account_id=$2 AND id=$3 AND ((state='leased' AND lease_owner=$4) OR state='completed')")
            .bind(now).bind(self.account_id.as_uuid()).bind(id.as_uuid()).bind(owner).execute(&mut *c).await?;
        c.close().await?;
        Ok(result.rows_affected() == 1)
    }
    async fn retry_job(
        &self,
        id: JobId,
        owner: &str,
        now: i64,
        base_delay_millis: i64,
        max_delay_millis: i64,
        safe_error_code: &str,
    ) -> Result<JobRetryDisposition, OperationalRepositoryError> {
        let job = self
            .job(id)
            .await?
            .ok_or(OperationalRepositoryError::JobNotFound)?;
        let disposition = retry_disposition(&job, now, base_delay_millis, max_delay_millis)?;
        let (state, available_at) = match disposition {
            JobRetryDisposition::RetryAt(at) => ("retry_wait", at),
            JobRetryDisposition::DeadLetter => ("dead_letter", now),
        };
        let mut c = self.connection().await?;
        let result = sqlx::query("UPDATE jobs.account_jobs SET state=$1,available_at=$2,lease_owner=NULL,lease_expires_at=NULL,last_heartbeat_at=NULL,safe_error_code=$3,updated_at=$4 WHERE account_id=$5 AND id=$6 AND state='leased' AND lease_owner=$7")
            .bind(state).bind(available_at).bind(safe_error_code).bind(now).bind(self.account_id.as_uuid()).bind(id.as_uuid()).bind(owner).execute(&mut *c).await?;
        c.close().await?;
        if result.rows_affected() == 1 {
            Ok(disposition)
        } else {
            Err(OperationalRepositoryError::LeaseLost)
        }
    }
    async fn dead_letter_jobs(
        &self,
        limit: u32,
    ) -> Result<Vec<JobRecord>, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let rows = sqlx::query("SELECT id,job_kind,state,payload,idempotency_key,priority,attempt_count,max_attempts,available_at,created_at,updated_at FROM jobs.account_jobs WHERE account_id=$1 AND state='dead_letter' ORDER BY updated_at DESC,id LIMIT $2")
            .bind(self.account_id.as_uuid()).bind(i64::from(limit.min(1_000))).fetch_all(&mut *c).await?;
        c.close().await?;
        rows.iter().map(pg_job).collect()
    }
    async fn cancel_job(&self, id: JobId, now: i64) -> Result<bool, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let result = sqlx::query("UPDATE jobs.account_jobs SET state='cancelled',lease_owner=NULL,lease_expires_at=NULL,last_heartbeat_at=NULL,completed_at=$1,updated_at=$1 WHERE account_id=$2 AND id=$3 AND state NOT IN ('completed','cancelled')")
            .bind(now).bind(self.account_id.as_uuid()).bind(id.as_uuid()).execute(&mut *c).await?;
        c.close().await?;
        Ok(result.rows_affected() == 1)
    }
    async fn requeue_job(&self, id: JobId, now: i64) -> Result<bool, OperationalRepositoryError> {
        let mut c = self.connection().await?;
        let result = sqlx::query("UPDATE jobs.account_jobs SET state='pending',attempt_count=0,available_at=$1,lease_owner=NULL,lease_expires_at=NULL,last_heartbeat_at=NULL,safe_error_code=NULL,safe_error_detail=NULL,completed_at=NULL,updated_at=$1 WHERE account_id=$2 AND id=$3 AND state IN ('dead_letter','failed','cancelled')")
            .bind(now).bind(self.account_id.as_uuid()).bind(id.as_uuid()).execute(&mut *c).await?;
        c.close().await?;
        Ok(result.rows_affected() == 1)
    }
}

fn validate_lease(
    owner: &str,
    now: i64,
    expires_at: i64,
) -> Result<(), OperationalRepositoryError> {
    if owner.trim().is_empty() || expires_at <= now {
        Err(OperationalRepositoryError::InvalidLease)
    } else {
        Ok(())
    }
}

fn retry_disposition(
    job: &JobRecord,
    now: i64,
    base: i64,
    maximum: i64,
) -> Result<JobRetryDisposition, OperationalRepositoryError> {
    if base <= 0 || maximum < base {
        return Err(OperationalRepositoryError::InvalidRetryPolicy);
    }
    if job.attempt_count >= job.max_attempts {
        return Ok(JobRetryDisposition::DeadLetter);
    }
    let exponent = u32::try_from(job.attempt_count.saturating_sub(1))
        .unwrap_or(62)
        .min(20);
    let exponential = base.saturating_mul(1_i64 << exponent).min(maximum);
    let job_uuid = job.id.as_uuid();
    let bytes = job_uuid.as_bytes();
    let seed = i64::from(u16::from_be_bytes([bytes[14], bytes[15]]));
    let jitter = seed % (exponential / 4 + 1);
    let available_at = now
        .checked_add(exponential)
        .and_then(|value| value.checked_add(jitter))
        .ok_or(OperationalRepositoryError::InvalidRetryPolicy)?;
    Ok(JobRetryDisposition::RetryAt(available_at))
}

fn validate_period(start: i64, end: i64) -> Result<(), OperationalRepositoryError> {
    if end <= start {
        Err(OperationalRepositoryError::InvalidPeriod)
    } else {
        Ok(())
    }
}

#[cfg(feature = "postgres")]
fn pid<T>(
    id: Uuid,
    constructor: impl FnOnce(Uuid) -> Result<T, pvlog_domain::IdentifierError>,
) -> Result<T, OperationalRepositoryError> {
    constructor(id).map_err(|_| OperationalRepositoryError::InvalidStoredValue)
}

#[cfg(feature = "postgres")]
fn pg_rollup(r: &sqlx::postgres::PgRow) -> Result<RollupRecord, OperationalRepositoryError> {
    Ok(RollupRecord {
        system_id: pid(r.get("system_id"), SystemId::from_uuid)?,
        scope_kind: r.get("scope_kind"),
        scope_id: r.get("scope_id"),
        resolution: r.get("resolution"),
        bucket_start: r.get("bucket_start"),
        bucket_end: r.get("bucket_end"),
        timezone: r.get("timezone"),
        generation: r.get("generation"),
        point_count: r.get("point_count"),
        expected_count: r.get("expected_count"),
        generation_energy_wh: r.get("generation_energy_sum_wh"),
        consumption_energy_wh: r.try_get("consumption_energy_sum_wh").ok().flatten(),
        generation_power_min_watts: r.try_get("generation_power_min_watts").ok().flatten(),
        generation_power_max_watts: r.try_get("generation_power_max_watts").ok().flatten(),
        generation_power_first_watts: r.try_get("generation_power_first_watts").ok().flatten(),
        generation_power_last_watts: r.try_get("generation_power_last_watts").ok().flatten(),
        quality_flags: r.get("quality_flags"),
        coverage_basis_points: r.get("coverage_basis_points"),
        calculated_at: r.get("calculated_at"),
    })
}

#[cfg(feature = "postgres")]
fn pg_daily(r: &sqlx::postgres::PgRow) -> Result<DailySummaryRecord, OperationalRepositoryError> {
    Ok(DailySummaryRecord {
        system_id: pid(r.get("system_id"), SystemId::from_uuid)?,
        local_date: r.get("local_date"),
        timezone: r.get("timezone"),
        generation: r.get("generation"),
        generation_energy_wh: r.get("generation_energy_wh"),
        consumption_energy_wh: r.get("consumption_energy_wh"),
        coverage_basis_points: r.get("coverage_basis_points"),
        quality_flags: r.get("quality_flags"),
        calculated_at: r.get("calculated_at"),
    })
}

#[cfg(feature = "postgres")]
fn pg_lifetime(
    r: &sqlx::postgres::PgRow,
) -> Result<LifetimeSummaryRecord, OperationalRepositoryError> {
    Ok(LifetimeSummaryRecord {
        system_id: pid(r.get("system_id"), SystemId::from_uuid)?,
        generation: r.get("generation"),
        first_observation_at: r.get("first_observation_at"),
        last_observation_at: r.get("last_observation_at"),
        generation_energy_wh: r.get("generation_energy_wh"),
        consumption_energy_wh: r.get("consumption_energy_wh"),
        coverage_basis_points: r.get("coverage_basis_points"),
        calculated_at: r.get("calculated_at"),
    })
}

#[cfg(feature = "postgres")]
fn pg_alert(r: &sqlx::postgres::PgRow) -> Result<AlertRuleRecord, OperationalRepositoryError> {
    Ok(AlertRuleRecord {
        id: pid(r.get("id"), AlertRuleId::from_uuid)?,
        system_id: pid(r.get("system_id"), SystemId::from_uuid)?,
        name: r.get("name"),
        alert_kind: r.get("alert_kind"),
        enabled: r.get("enabled"),
        condition: r.get("condition"),
        schedule: r.get("schedule"),
        debounce_seconds: r.get("debounce_seconds"),
        cooldown_seconds: r.get("cooldown_seconds"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}

#[cfg(feature = "postgres")]
fn pg_webhook(
    r: &sqlx::postgres::PgRow,
) -> Result<WebhookSubscriptionRecord, OperationalRepositoryError> {
    Ok(WebhookSubscriptionRecord {
        id: pid(r.get("id"), WebhookSubscriptionId::from_uuid)?,
        name: r.get("name"),
        endpoint_url: r.get("endpoint_url"),
        state: r.get("state"),
        event_types: r.get("event_types"),
        encryption_key_id: r.get("encryption_key_id"),
        encrypted_signing_secret: r.get("encrypted_signing_secret"),
        verification_digest: r.get("verification_digest"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}

#[cfg(feature = "postgres")]
fn pg_provider(r: &sqlx::postgres::PgRow) -> Result<ProviderRecord, OperationalRepositoryError> {
    Ok(ProviderRecord {
        id: pid(r.get("id"), ProviderId::from_uuid)?,
        provider_kind: r.get("provider_kind"),
        name: r.get("name"),
        enabled: r.get("enabled"),
        endpoint_url: r.get("endpoint_url"),
        credential_secret_ref: r.get("credential_secret_ref"),
        configuration: r.get("configuration"),
        license_metadata: r.get("license_metadata"),
        circuit_state: r.get("circuit_state"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}

#[cfg(feature = "postgres")]
fn pg_job(r: &sqlx::postgres::PgRow) -> Result<JobRecord, OperationalRepositoryError> {
    Ok(JobRecord {
        id: pid(r.get("id"), JobId::from_uuid)?,
        job_kind: r.get("job_kind"),
        state: r.get("state"),
        payload: r.get("payload"),
        idempotency_key: r.get("idempotency_key"),
        priority: r.get("priority"),
        attempt_count: r.get("attempt_count"),
        max_attempts: r.get("max_attempts"),
        available_at: r.get("available_at"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}

#[cfg(feature = "sqlite")]
fn blob(id: Uuid) -> Vec<u8> {
    id.as_bytes().to_vec()
}
#[cfg(feature = "sqlite")]
#[allow(clippy::needless_pass_by_value)]
fn sid<T>(
    v: Vec<u8>,
    f: impl FnOnce(Uuid) -> Result<T, pvlog_domain::IdentifierError>,
) -> Result<T, OperationalRepositoryError> {
    let id = Uuid::from_slice(&v).map_err(|_| OperationalRepositoryError::InvalidStoredValue)?;
    f(id).map_err(|_| OperationalRepositoryError::InvalidStoredValue)
}
/// Decodes the scope identifier `SQLite` stores for a rollup bucket.
#[cfg(feature = "sqlite")]
fn scope_uuid(value: &[u8]) -> Result<Uuid, OperationalRepositoryError> {
    Uuid::from_slice(value).map_err(|_| OperationalRepositoryError::InvalidStoredValue)
}

#[cfg(feature = "sqlite")]
fn sqlite_rollup(r: &sqlx::sqlite::SqliteRow) -> Result<RollupRecord, OperationalRepositoryError> {
    Ok(RollupRecord {
        system_id: sid(r.get("system_id"), SystemId::from_uuid)?,
        scope_kind: r.get("scope_kind"),
        scope_id: scope_uuid(&r.get::<Vec<u8>, _>("scope_id"))?,
        resolution: r.get("resolution"),
        bucket_start: r.get("bucket_start"),
        bucket_end: r.get("bucket_end"),
        timezone: r.get("timezone"),
        generation: r.get("generation"),
        point_count: r.get("point_count"),
        expected_count: r.get("expected_count"),
        generation_energy_wh: r.get("generation_energy_sum_wh"),
        consumption_energy_wh: r.try_get("consumption_energy_sum_wh").ok().flatten(),
        generation_power_min_watts: r.try_get("generation_power_min_watts").ok().flatten(),
        generation_power_max_watts: r.try_get("generation_power_max_watts").ok().flatten(),
        generation_power_first_watts: r.try_get("generation_power_first_watts").ok().flatten(),
        generation_power_last_watts: r.try_get("generation_power_last_watts").ok().flatten(),
        quality_flags: r.get("quality_flags"),
        coverage_basis_points: r.get("coverage_basis_points"),
        calculated_at: r.get("calculated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_daily(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<DailySummaryRecord, OperationalRepositoryError> {
    Ok(DailySummaryRecord {
        system_id: sid(r.get("system_id"), SystemId::from_uuid)?,
        local_date: r.get("local_date"),
        timezone: r.get("timezone"),
        generation: r.get("generation"),
        generation_energy_wh: r.get("generation_energy_wh"),
        consumption_energy_wh: r.get("consumption_energy_wh"),
        coverage_basis_points: r.get("coverage_basis_points"),
        quality_flags: r.get("quality_flags"),
        calculated_at: r.get("calculated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_lifetime(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<LifetimeSummaryRecord, OperationalRepositoryError> {
    Ok(LifetimeSummaryRecord {
        system_id: sid(r.get("system_id"), SystemId::from_uuid)?,
        generation: r.get("generation"),
        first_observation_at: r.get("first_observation_at"),
        last_observation_at: r.get("last_observation_at"),
        generation_energy_wh: r.get("generation_energy_wh"),
        consumption_energy_wh: r.get("consumption_energy_wh"),
        coverage_basis_points: r.get("coverage_basis_points"),
        calculated_at: r.get("calculated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_alert(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<AlertRuleRecord, OperationalRepositoryError> {
    Ok(AlertRuleRecord {
        id: sid(r.get("id"), AlertRuleId::from_uuid)?,
        system_id: sid(r.get("system_id"), SystemId::from_uuid)?,
        name: r.get("name"),
        alert_kind: r.get("alert_kind"),
        enabled: r.get("enabled"),
        condition: serde_json::from_str(&r.get::<String, _>("condition_json"))?,
        schedule: serde_json::from_str(&r.get::<String, _>("schedule_json"))?,
        debounce_seconds: r.get("debounce_seconds"),
        cooldown_seconds: r.get("cooldown_seconds"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_webhook(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<WebhookSubscriptionRecord, OperationalRepositoryError> {
    Ok(WebhookSubscriptionRecord {
        id: sid(r.get("id"), WebhookSubscriptionId::from_uuid)?,
        name: r.get("name"),
        endpoint_url: r.get("endpoint_url"),
        state: r.get("state"),
        event_types: serde_json::from_str(&r.get::<String, _>("event_types_json"))?,
        encryption_key_id: r.get("encryption_key_id"),
        encrypted_signing_secret: r.get("encrypted_signing_secret"),
        verification_digest: r.get("verification_digest"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_provider(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<ProviderRecord, OperationalRepositoryError> {
    Ok(ProviderRecord {
        id: sid(r.get("id"), ProviderId::from_uuid)?,
        provider_kind: r.get("provider_kind"),
        name: r.get("name"),
        enabled: r.get("enabled"),
        endpoint_url: r.get("endpoint_url"),
        credential_secret_ref: r.get("credential_secret_ref"),
        configuration: serde_json::from_str(&r.get::<String, _>("configuration_json"))?,
        license_metadata: serde_json::from_str(&r.get::<String, _>("license_metadata_json"))?,
        circuit_state: r.get("circuit_state"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_job(r: &sqlx::sqlite::SqliteRow) -> Result<JobRecord, OperationalRepositoryError> {
    Ok(JobRecord {
        id: sid(r.get("id"), JobId::from_uuid)?,
        job_kind: r.get("job_kind"),
        state: r.get("state"),
        payload: serde_json::from_str(&r.get::<String, _>("payload_json"))?,
        idempotency_key: r.get("idempotency_key"),
        priority: r.get("priority"),
        attempt_count: r.get("attempt_count"),
        max_attempts: r.get("max_attempts"),
        available_at: r.get("available_at"),
        created_at: r.get("created_at"),
        updated_at: r.get("updated_at"),
    })
}

#[derive(Debug, Error)]
pub enum OperationalRepositoryError {
    #[error("operational database operation failed: {0}")]
    Sqlx(#[from] sqlx::Error),
    #[cfg(feature = "sqlite")]
    #[error(transparent)]
    Routing(#[from] crate::SqliteRoutingError),
    #[error("operational JSON value is invalid: {0}")]
    Json(#[from] serde_json::Error),
    #[error("period must be non-empty")]
    InvalidPeriod,
    #[error("record belongs to another account")]
    AccountMismatch,
    #[error("operational storage contains an invalid value")]
    InvalidStoredValue,
    #[error("job lease owner or expiry is invalid")]
    InvalidLease,
    #[error("job retry policy is invalid")]
    InvalidRetryPolicy,
    #[error("job was not found")]
    JobNotFound,
    #[error("job lease is no longer owned by this worker")]
    LeaseLost,
}
