//! Account-scoped hot telemetry, idempotency, and correction repositories.

#[cfg(feature = "postgres")]
use std::fmt;

use async_trait::async_trait;
use pvlog_domain::{
    AccountId, AuditEventId, CorrectionId, DataSourceId, ObservationId, RequestId, SystemId, UserId,
};
use serde_json::Value;
use sqlx::Row as _;
#[cfg(feature = "postgres")]
use sqlx::{Connection as _, PgConnection};
use thiserror::Error;
use uuid::Uuid;

#[cfg(feature = "sqlite")]
use crate::RoutedSqliteSystem;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StoredObservation {
    pub id: ObservationId,
    pub system_id: SystemId,
    pub measured_at: i64,
    pub received_at: i64,
    pub source_kind: String,
    pub source_identity: String,
    pub idempotency_identity: Option<String>,
    pub quality_flags: i32,
    pub generation_power_watts: Option<i64>,
    pub generation_energy_wh: Option<i64>,
    pub consumption_power_watts: Option<i64>,
    pub consumption_energy_wh: Option<i64>,
    pub provenance: Value,
    pub canonical_hash: [u8; 32],
    pub version: i64,
    /// Data source the reading was delivered through, when it is known.
    pub data_source_id: Option<DataSourceId>,
    /// Measurements beyond generation and consumption power and energy.
    pub measurements: StoredMeasurements,
}

/// The remaining measurement columns of a stored reading; each is absent
/// unless the source supplied it.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct StoredMeasurements {
    pub generation_lifetime_wh: Option<i64>,
    pub consumption_lifetime_wh: Option<i64>,
    pub grid_import_power_watts: Option<i64>,
    pub grid_import_energy_wh: Option<i64>,
    pub grid_export_power_watts: Option<i64>,
    pub grid_export_energy_wh: Option<i64>,
    pub net_grid_power_watts: Option<i64>,
    pub battery_power_watts: Option<i64>,
    pub battery_energy_wh: Option<i64>,
    pub battery_state_basis_points: Option<i32>,
    pub temperature_millidegrees_c: Option<i64>,
    pub voltage_millivolts: Option<i64>,
    /// Short text the source attached to the reading.
    pub message: Option<String>,
}

/// The lifetime counters a source reported most recently before a point in
/// time, each with the time it was measured at.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct LatestCounters {
    pub generation: Option<(i64, i64)>,
    pub consumption: Option<(i64, i64)>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct IdempotencyRecord {
    pub id: Uuid,
    pub principal_type: String,
    pub principal_id: Uuid,
    pub operation: String,
    pub key: String,
    pub request_hash: [u8; 32],
    pub response_status: i32,
    pub response: Value,
    pub created_at: i64,
    pub expires_at: i64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CorrectionRecord {
    pub id: CorrectionId,
    pub system_id: SystemId,
    pub observation_id: ObservationId,
    pub measured_at: i64,
    pub operation: String,
    pub expected_version: i64,
    pub replacement: Option<Value>,
    pub reason: String,
    pub actor_id: Option<Uuid>,
    pub request_id: Option<Uuid>,
    pub created_at: i64,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ObservationInsertOutcome {
    Inserted,
    Duplicate,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum IdempotencyOutcome {
    Stored,
    Replay(IdempotencyRecord),
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TransactionalObservation {
    pub observation: StoredObservation,
    pub invalidation_id: Uuid,
    pub audit_id: AuditEventId,
    pub actor_id: UserId,
    pub request_id: RequestId,
    pub event_hash: [u8; 32],
}

#[async_trait]
pub trait TelemetryRepository: Send + Sync {
    fn account_id(&self) -> AccountId;
    async fn insert_observation(
        &self,
        observation: &StoredObservation,
    ) -> Result<ObservationInsertOutcome, TelemetryRepositoryError>;
    /// Stores every observation in one transaction. When any observation is not
    /// newly inserted (a duplicate), nothing is kept and the per-item outcomes are
    /// returned so the caller can report them; a conflicting record is an error.
    async fn insert_observations_atomic(
        &self,
        observations: &[StoredObservation],
    ) -> Result<Vec<ObservationInsertOutcome>, TelemetryRepositoryError>;
    async fn insert_observation_transactional(
        &self,
        commit: &TransactionalObservation,
    ) -> Result<ObservationInsertOutcome, TelemetryRepositoryError>;
    /// Finds the lifetime counters the same source reported last before
    /// `before`. A reading belongs to its data source when it has one, and
    /// otherwise to the source identity it was stored under.
    async fn latest_counters(
        &self,
        system_id: SystemId,
        data_source_id: Option<DataSourceId>,
        source_identity: &str,
        before: i64,
    ) -> Result<LatestCounters, TelemetryRepositoryError>;
    async fn observations(
        &self,
        system_id: SystemId,
        start: i64,
        end: i64,
    ) -> Result<Vec<StoredObservation>, TelemetryRepositoryError>;
    async fn store_idempotency(
        &self,
        record: &IdempotencyRecord,
    ) -> Result<IdempotencyOutcome, TelemetryRepositoryError>;
    async fn append_correction(
        &self,
        correction: &CorrectionRecord,
    ) -> Result<(), TelemetryRepositoryError>;
    async fn corrections(
        &self,
        system_id: SystemId,
        start: i64,
        end: i64,
    ) -> Result<Vec<CorrectionRecord>, TelemetryRepositoryError>;
}

#[cfg(feature = "sqlite")]
#[derive(Clone, Debug)]
pub struct SqliteTelemetryRepository {
    account: RoutedSqliteSystem,
}

#[cfg(feature = "sqlite")]
impl SqliteTelemetryRepository {
    #[must_use]
    pub fn new(account: RoutedSqliteSystem) -> Self {
        Self { account }
    }
}

#[cfg(feature = "postgres")]
#[derive(Clone)]
pub struct PostgresTelemetryRepository {
    url: String,
    account_id: AccountId,
}

#[cfg(feature = "postgres")]
impl PostgresTelemetryRepository {
    #[must_use]
    pub fn new(url: String, account_id: AccountId) -> Self {
        Self { url, account_id }
    }
    async fn connection(&self) -> Result<crate::PostgresConnection, sqlx::Error> {
        crate::postgres_connection(&self.url).await
    }
}

#[cfg(feature = "postgres")]
impl fmt::Debug for PostgresTelemetryRepository {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PostgresTelemetryRepository")
            .field("url", &"[REDACTED]")
            .field("account_id", &self.account_id)
            .finish()
    }
}

#[cfg(feature = "sqlite")]
#[async_trait]
impl TelemetryRepository for SqliteTelemetryRepository {
    fn account_id(&self) -> AccountId {
        self.account.account_id()
    }
    async fn insert_observation(
        &self,
        o: &StoredObservation,
    ) -> Result<ObservationInsertOutcome, TelemetryRepositoryError> {
        validate_observation(o)?;
        let mut writer = self.account.acquire_writer().await?;
        let result = sqlite_insert_hot(writer.connection(), o).await?;
        if result.rows_affected() == 1 {
            return Ok(ObservationInsertOutcome::Inserted);
        }
        let existing = sqlite_existing_observation(writer.connection(), o).await?;
        match existing {
            Some(hash) if hash == o.canonical_hash => Ok(ObservationInsertOutcome::Duplicate),
            Some(_) => Err(TelemetryRepositoryError::UniquenessConflict),
            None => Err(TelemetryRepositoryError::ConstraintConflict),
        }
    }
    async fn insert_observations_atomic(
        &self,
        observations: &[StoredObservation],
    ) -> Result<Vec<ObservationInsertOutcome>, TelemetryRepositoryError> {
        for o in observations {
            validate_observation(o)?;
        }
        let mut writer = self.account.acquire_writer().await?;
        let mut transaction = writer.connection().begin().await?;
        let mut outcomes = Vec::with_capacity(observations.len());
        for o in observations {
            let result = sqlite_insert_hot(&mut transaction, o).await?;
            if result.rows_affected() == 1 {
                outcomes.push(ObservationInsertOutcome::Inserted);
                continue;
            }
            match sqlite_existing_observation(&mut transaction, o).await? {
                Some(hash) if hash == o.canonical_hash => {
                    outcomes.push(ObservationInsertOutcome::Duplicate);
                }
                Some(_) => return Err(TelemetryRepositoryError::UniquenessConflict),
                None => return Err(TelemetryRepositoryError::ConstraintConflict),
            }
        }
        if outcomes.contains(&ObservationInsertOutcome::Duplicate) {
            transaction.rollback().await?;
        } else {
            transaction.commit().await?;
        }
        Ok(outcomes)
    }
    async fn insert_observation_transactional(
        &self,
        commit: &TransactionalObservation,
    ) -> Result<ObservationInsertOutcome, TelemetryRepositoryError> {
        let o = &commit.observation;
        validate_observation(o)?;
        let range_end = o
            .measured_at
            .checked_add(1)
            .ok_or(TelemetryRepositoryError::InvalidRecord("observation"))?;
        let mut writer = self.account.acquire_writer().await?;
        let mut transaction = writer.connection().begin().await?;
        let result=sqlx::query("INSERT OR IGNORE INTO telemetry_hot (observation_id,system_id,measured_at,received_at,source_kind,source_identity,idempotency_identity,quality_flags,generation_power_watts,generation_energy_wh,consumption_power_watts,consumption_energy_wh,provenance_json,canonical_hash,version,data_source_id,generation_lifetime_wh,consumption_lifetime_wh,grid_import_power_watts,grid_import_energy_wh,grid_export_power_watts,grid_export_energy_wh,net_grid_power_watts,battery_power_watts,battery_energy_wh,battery_state_basis_points,temperature_millidegrees_c,voltage_millivolts,message) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(blob(o.id.as_uuid())).bind(blob(o.system_id.as_uuid())).bind(o.measured_at).bind(o.received_at).bind(&o.source_kind).bind(&o.source_identity).bind(&o.idempotency_identity).bind(o.quality_flags).bind(o.generation_power_watts).bind(o.generation_energy_wh).bind(o.consumption_power_watts).bind(o.consumption_energy_wh).bind(serde_json::to_string(&o.provenance)?).bind(o.canonical_hash.as_slice()).bind(o.version).bind(o.data_source_id.map(|id| blob(id.as_uuid()))).bind(o.measurements.generation_lifetime_wh).bind(o.measurements.consumption_lifetime_wh).bind(o.measurements.grid_import_power_watts).bind(o.measurements.grid_import_energy_wh).bind(o.measurements.grid_export_power_watts).bind(o.measurements.grid_export_energy_wh).bind(o.measurements.net_grid_power_watts).bind(o.measurements.battery_power_watts).bind(o.measurements.battery_energy_wh).bind(o.measurements.battery_state_basis_points).bind(o.measurements.temperature_millidegrees_c).bind(o.measurements.voltage_millivolts).bind(&o.measurements.message).execute(&mut *transaction).await?;
        if result.rows_affected() == 0 {
            let existing = sqlite_existing_observation(&mut transaction, o).await?;
            transaction.rollback().await?;
            return match existing {
                Some(hash) if hash == o.canonical_hash => Ok(ObservationInsertOutcome::Duplicate),
                Some(_) => Err(TelemetryRepositoryError::UniquenessConflict),
                None => Err(TelemetryRepositoryError::ConstraintConflict),
            };
        }
        sqlx::query("INSERT INTO aggregation_invalidations (id,system_id,range_start,range_end,reason,required_generation,state,created_at) VALUES (?,?,?,?,'ingestion',1,'pending',?)").bind(blob(commit.invalidation_id)).bind(blob(o.system_id.as_uuid())).bind(o.measured_at).bind(range_end).bind(o.received_at).execute(&mut *transaction).await?;
        transaction.commit().await?;
        drop(writer);
        // The audit trail lives in management, so it is written once the
        // reading is committed. A retry finds the reading as a duplicate.
        let mut management = self.account.management().await?;
        sqlx::query("INSERT INTO account_audit_events (id,account_id,occurred_at,request_id,actor_type,actor_id,action,target_type,target_id,outcome,event_hash,safe_metadata_json) VALUES (?,?,?,?,'user',?,'telemetry.ingested','observation',?,'succeeded',?,'{}')").bind(blob(commit.audit_id.as_uuid())).bind(blob(self.account.account_id().as_uuid())).bind(o.received_at).bind(blob(commit.request_id.as_uuid())).bind(blob(commit.actor_id.as_uuid())).bind(blob(o.id.as_uuid())).bind(commit.event_hash.as_slice()).execute(&mut *management).await?;
        Ok(ObservationInsertOutcome::Inserted)
    }
    async fn latest_counters(
        &self,
        system_id: SystemId,
        data_source_id: Option<DataSourceId>,
        source_identity: &str,
        before: i64,
    ) -> Result<LatestCounters, TelemetryRepositoryError> {
        let mut c = self.account.acquire().await?;
        let system = blob(system_id.as_uuid());
        let source = data_source_id.map(|id| blob(id.as_uuid()));
        let generation = sqlx::query("SELECT measured_at,generation_lifetime_wh AS counter FROM telemetry_hot WHERE system_id=?1 AND measured_at<?2 AND generation_lifetime_wh IS NOT NULL AND ((?3 IS NOT NULL AND data_source_id=?3) OR (?3 IS NULL AND data_source_id IS NULL AND source_identity=?4)) ORDER BY measured_at DESC LIMIT 1").bind(system.clone()).bind(before).bind(source.clone()).bind(source_identity).fetch_optional(&mut *c).await?;
        let consumption = sqlx::query("SELECT measured_at,consumption_lifetime_wh AS counter FROM telemetry_hot WHERE system_id=?1 AND measured_at<?2 AND consumption_lifetime_wh IS NOT NULL AND ((?3 IS NOT NULL AND data_source_id=?3) OR (?3 IS NULL AND data_source_id IS NULL AND source_identity=?4)) ORDER BY measured_at DESC LIMIT 1").bind(system).bind(before).bind(source).bind(source_identity).fetch_optional(&mut *c).await?;
        Ok(LatestCounters {
            generation: generation.map(|r| (r.get("measured_at"), r.get("counter"))),
            consumption: consumption.map(|r| (r.get("measured_at"), r.get("counter"))),
        })
    }
    async fn observations(
        &self,
        s: SystemId,
        start: i64,
        end: i64,
    ) -> Result<Vec<StoredObservation>, TelemetryRepositoryError> {
        validate_range(start, end)?;
        let mut c = self.account.acquire().await?;
        let rows=sqlx::query("SELECT observation_id,system_id,measured_at,received_at,source_kind,source_identity,idempotency_identity,quality_flags,generation_power_watts,generation_energy_wh,consumption_power_watts,consumption_energy_wh,provenance_json,canonical_hash,version,data_source_id,generation_lifetime_wh,consumption_lifetime_wh,grid_import_power_watts,grid_import_energy_wh,grid_export_power_watts,grid_export_energy_wh,net_grid_power_watts,battery_power_watts,battery_energy_wh,battery_state_basis_points,temperature_millidegrees_c,voltage_millivolts,message FROM telemetry_hot WHERE system_id=? AND measured_at>=? AND measured_at<? ORDER BY measured_at,observation_id").bind(blob(s.as_uuid())).bind(start).bind(end).fetch_all(&mut *c).await?;
        rows.iter().map(sqlite_observation).collect()
    }
    async fn store_idempotency(
        &self,
        r: &IdempotencyRecord,
    ) -> Result<IdempotencyOutcome, TelemetryRepositoryError> {
        validate_idempotency(r)?;
        // Idempotency records are account-wide and live in management.
        let account = blob(self.account.account_id().as_uuid());
        let mut management = self.account.management().await?;
        sqlx::query("DELETE FROM account_idempotency_records WHERE account_id=? AND expires_at<=?")
            .bind(account.clone())
            .bind(r.created_at)
            .execute(&mut *management)
            .await?;
        let inserted = sqlx::query("INSERT INTO account_idempotency_records (id,account_id,principal_type,principal_id,operation,idempotency_key,request_hash,response_status,response_json,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(account_id,principal_type,principal_id,operation,idempotency_key) DO NOTHING").bind(blob(r.id)).bind(account.clone()).bind(&r.principal_type).bind(blob(r.principal_id)).bind(&r.operation).bind(&r.key).bind(r.request_hash.as_slice()).bind(r.response_status).bind(serde_json::to_string(&r.response)?).bind(r.created_at).bind(r.expires_at).execute(&mut *management).await?;
        if inserted.rows_affected() == 0 {
            // A concurrent or earlier request with the same key stored first.
            let existing = sqlite_idempotency(&mut management, &account, r)
                .await?
                .ok_or(TelemetryRepositoryError::InvalidStoredValue)?;
            return idempotency_outcome(existing, r);
        }
        Ok(IdempotencyOutcome::Stored)
    }
    async fn append_correction(
        &self,
        r: &CorrectionRecord,
    ) -> Result<(), TelemetryRepositoryError> {
        validate_correction(r)?;
        let mut writer = self.account.acquire_writer().await?;
        let result=sqlx::query("INSERT OR IGNORE INTO correction_overlays (id,system_id,observation_id,measured_at,operation,expected_version,replacement_json,reason,actor_id,request_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(blob(r.id.as_uuid())).bind(blob(r.system_id.as_uuid())).bind(blob(r.observation_id.as_uuid())).bind(r.measured_at).bind(&r.operation).bind(r.expected_version).bind(r.replacement.as_ref().map(serde_json::to_string).transpose()?).bind(&r.reason).bind(r.actor_id.map(blob)).bind(r.request_id.map(blob)).bind(r.created_at).execute(writer.connection()).await?;
        if result.rows_affected() == 0 {
            return Err(TelemetryRepositoryError::OptimisticConflict);
        }
        Ok(())
    }
    async fn corrections(
        &self,
        s: SystemId,
        start: i64,
        end: i64,
    ) -> Result<Vec<CorrectionRecord>, TelemetryRepositoryError> {
        validate_range(start, end)?;
        let mut c = self.account.acquire().await?;
        let rows=sqlx::query("SELECT id,system_id,observation_id,measured_at,operation,expected_version,replacement_json,reason,actor_id,request_id,created_at FROM correction_overlays WHERE system_id=? AND measured_at>=? AND measured_at<? ORDER BY measured_at,id").bind(blob(s.as_uuid())).bind(start).bind(end).fetch_all(&mut *c).await?;
        rows.iter().map(sqlite_correction).collect()
    }
}

#[cfg(feature = "postgres")]
#[async_trait]
impl TelemetryRepository for PostgresTelemetryRepository {
    fn account_id(&self) -> AccountId {
        self.account_id
    }
    async fn insert_observation(
        &self,
        o: &StoredObservation,
    ) -> Result<ObservationInsertOutcome, TelemetryRepositoryError> {
        validate_observation(o)?;
        let mut c = self.connection().await?;
        pg_ensure_hot_partitions(&mut c, &[o.measured_at]).await?;
        let result = pg_insert_hot(&mut c, self.account_id, o).await?;
        if result.rows_affected() == 1 {
            c.close().await?;
            return Ok(ObservationInsertOutcome::Inserted);
        }
        let hash = pg_existing_observation(&mut c, self.account_id, o).await?;
        c.close().await?;
        match hash {
            Some(hash) if hash == o.canonical_hash => Ok(ObservationInsertOutcome::Duplicate),
            Some(_) => Err(TelemetryRepositoryError::UniquenessConflict),
            None => Err(TelemetryRepositoryError::ConstraintConflict),
        }
    }
    async fn insert_observations_atomic(
        &self,
        observations: &[StoredObservation],
    ) -> Result<Vec<ObservationInsertOutcome>, TelemetryRepositoryError> {
        for o in observations {
            validate_observation(o)?;
        }
        let mut c = self.connection().await?;
        let mut transaction = c.begin().await?;
        let measured_at: Vec<i64> = observations.iter().map(|o| o.measured_at).collect();
        pg_ensure_hot_partitions(&mut transaction, &measured_at).await?;
        let mut outcomes = Vec::with_capacity(observations.len());
        for o in observations {
            let result = pg_insert_hot(&mut transaction, self.account_id, o).await?;
            if result.rows_affected() == 1 {
                outcomes.push(ObservationInsertOutcome::Inserted);
                continue;
            }
            match pg_existing_observation(&mut transaction, self.account_id, o).await? {
                Some(hash) if hash == o.canonical_hash => {
                    outcomes.push(ObservationInsertOutcome::Duplicate);
                }
                Some(_) => return Err(TelemetryRepositoryError::UniquenessConflict),
                None => return Err(TelemetryRepositoryError::ConstraintConflict),
            }
        }
        if outcomes.contains(&ObservationInsertOutcome::Duplicate) {
            transaction.rollback().await?;
        } else {
            transaction.commit().await?;
        }
        Ok(outcomes)
    }
    async fn insert_observation_transactional(
        &self,
        commit: &TransactionalObservation,
    ) -> Result<ObservationInsertOutcome, TelemetryRepositoryError> {
        let o = &commit.observation;
        validate_observation(o)?;
        let range_end = o
            .measured_at
            .checked_add(1)
            .ok_or(TelemetryRepositoryError::InvalidRecord("observation"))?;
        let mut connection = self.connection().await?;
        let mut transaction = connection.begin().await?;
        pg_ensure_hot_partitions(&mut transaction, &[o.measured_at]).await?;
        let result=sqlx::query("INSERT INTO telemetry.hot_observations (account_id,observation_id,system_id,measured_at,received_at,source_kind,source_identity,idempotency_identity,quality_flags,generation_power_watts,generation_energy_wh,consumption_power_watts,consumption_energy_wh,provenance,canonical_hash,version,data_source_id,generation_lifetime_wh,consumption_lifetime_wh,grid_import_power_watts,grid_import_energy_wh,grid_export_power_watts,grid_export_energy_wh,net_grid_power_watts,battery_power_watts,battery_energy_wh,battery_state_basis_points,temperature_millidegrees_c,voltage_millivolts,message) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30) ON CONFLICT DO NOTHING").bind(self.account_id.as_uuid()).bind(o.id.as_uuid()).bind(o.system_id.as_uuid()).bind(o.measured_at).bind(o.received_at).bind(&o.source_kind).bind(&o.source_identity).bind(&o.idempotency_identity).bind(o.quality_flags).bind(o.generation_power_watts).bind(o.generation_energy_wh).bind(o.consumption_power_watts).bind(o.consumption_energy_wh).bind(&o.provenance).bind(o.canonical_hash.as_slice()).bind(o.version).bind(o.data_source_id.map(pvlog_domain::DataSourceId::as_uuid)).bind(o.measurements.generation_lifetime_wh).bind(o.measurements.consumption_lifetime_wh).bind(o.measurements.grid_import_power_watts).bind(o.measurements.grid_import_energy_wh).bind(o.measurements.grid_export_power_watts).bind(o.measurements.grid_export_energy_wh).bind(o.measurements.net_grid_power_watts).bind(o.measurements.battery_power_watts).bind(o.measurements.battery_energy_wh).bind(o.measurements.battery_state_basis_points).bind(o.measurements.temperature_millidegrees_c).bind(o.measurements.voltage_millivolts).bind(&o.measurements.message).execute(&mut *transaction).await?;
        if result.rows_affected() == 0 {
            let existing = pg_existing_observation(&mut transaction, self.account_id, o).await?;
            transaction.rollback().await?;
            return match existing {
                Some(hash) if hash == o.canonical_hash => Ok(ObservationInsertOutcome::Duplicate),
                Some(_) => Err(TelemetryRepositoryError::UniquenessConflict),
                None => Err(TelemetryRepositoryError::ConstraintConflict),
            };
        }
        sqlx::query("INSERT INTO telemetry.aggregation_invalidations (account_id,id,system_id,range_start,range_end,reason,required_generation,state,created_at) VALUES ($1,$2,$3,$4,$5,'ingestion',1,'pending',$6)").bind(self.account_id.as_uuid()).bind(commit.invalidation_id).bind(o.system_id.as_uuid()).bind(o.measured_at).bind(range_end).bind(o.received_at).execute(&mut *transaction).await?;
        sqlx::query("INSERT INTO account_data.audit_events (account_id,id,occurred_at,request_id,actor_type,actor_id,action,target_type,target_id,outcome,event_hash,safe_metadata) VALUES ($1,$2,$3,$4,'user',$5,'telemetry.ingested','observation',$6,'succeeded',$7,'{}'::jsonb)").bind(self.account_id.as_uuid()).bind(commit.audit_id.as_uuid()).bind(o.received_at).bind(commit.request_id.as_uuid()).bind(commit.actor_id.as_uuid()).bind(o.id.as_uuid()).bind(commit.event_hash.as_slice()).execute(&mut *transaction).await?;
        transaction.commit().await?;
        Ok(ObservationInsertOutcome::Inserted)
    }
    async fn latest_counters(
        &self,
        system_id: SystemId,
        data_source_id: Option<DataSourceId>,
        source_identity: &str,
        before: i64,
    ) -> Result<LatestCounters, TelemetryRepositoryError> {
        let mut c = self.connection().await?;
        let source = data_source_id.map(pvlog_domain::DataSourceId::as_uuid);
        let generation = sqlx::query("SELECT measured_at,generation_lifetime_wh AS counter FROM telemetry.hot_observations WHERE account_id=$1 AND system_id=$2 AND measured_at<$3 AND generation_lifetime_wh IS NOT NULL AND (($4::uuid IS NOT NULL AND data_source_id=$4) OR ($4::uuid IS NULL AND data_source_id IS NULL AND source_identity=$5)) ORDER BY measured_at DESC LIMIT 1").bind(self.account_id.as_uuid()).bind(system_id.as_uuid()).bind(before).bind(source).bind(source_identity).fetch_optional(&mut *c).await?;
        let consumption = sqlx::query("SELECT measured_at,consumption_lifetime_wh AS counter FROM telemetry.hot_observations WHERE account_id=$1 AND system_id=$2 AND measured_at<$3 AND consumption_lifetime_wh IS NOT NULL AND (($4::uuid IS NOT NULL AND data_source_id=$4) OR ($4::uuid IS NULL AND data_source_id IS NULL AND source_identity=$5)) ORDER BY measured_at DESC LIMIT 1").bind(self.account_id.as_uuid()).bind(system_id.as_uuid()).bind(before).bind(source).bind(source_identity).fetch_optional(&mut *c).await?;
        Ok(LatestCounters {
            generation: generation.map(|r| (r.get("measured_at"), r.get("counter"))),
            consumption: consumption.map(|r| (r.get("measured_at"), r.get("counter"))),
        })
    }
    async fn observations(
        &self,
        s: SystemId,
        start: i64,
        end: i64,
    ) -> Result<Vec<StoredObservation>, TelemetryRepositoryError> {
        validate_range(start, end)?;
        let mut c = self.connection().await?;
        let rows=sqlx::query("SELECT observation_id,system_id,measured_at,received_at,source_kind,source_identity,idempotency_identity,quality_flags,generation_power_watts,generation_energy_wh,consumption_power_watts,consumption_energy_wh,provenance,canonical_hash,version,data_source_id,generation_lifetime_wh,consumption_lifetime_wh,grid_import_power_watts,grid_import_energy_wh,grid_export_power_watts,grid_export_energy_wh,net_grid_power_watts,battery_power_watts,battery_energy_wh,battery_state_basis_points,temperature_millidegrees_c,voltage_millivolts,message FROM telemetry.hot_observations WHERE account_id=$1 AND system_id=$2 AND measured_at>=$3 AND measured_at<$4 ORDER BY measured_at,observation_id").bind(self.account_id.as_uuid()).bind(s.as_uuid()).bind(start).bind(end).fetch_all(&mut *c).await?;
        c.close().await?;
        rows.iter().map(pg_observation).collect()
    }
    async fn store_idempotency(
        &self,
        r: &IdempotencyRecord,
    ) -> Result<IdempotencyOutcome, TelemetryRepositoryError> {
        validate_idempotency(r)?;
        let mut c = self.connection().await?;
        sqlx::query(
            "DELETE FROM telemetry.idempotency_records WHERE account_id=$1 AND expires_at<=$2",
        )
        .bind(self.account_id.as_uuid())
        .bind(r.created_at)
        .execute(&mut *c)
        .await?;
        if let Some(existing) = pg_idempotency(&mut c, self.account_id, r).await? {
            c.close().await?;
            return idempotency_outcome(existing, r);
        }
        let result=sqlx::query("INSERT INTO telemetry.idempotency_records (account_id,id,principal_type,principal_id,operation,idempotency_key,request_hash,response_status,response,created_at,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING").bind(self.account_id.as_uuid()).bind(r.id).bind(&r.principal_type).bind(r.principal_id).bind(&r.operation).bind(&r.key).bind(r.request_hash.as_slice()).bind(r.response_status).bind(&r.response).bind(r.created_at).bind(r.expires_at).execute(&mut *c).await?;
        if result.rows_affected() == 1 {
            c.close().await?;
            return Ok(IdempotencyOutcome::Stored);
        }
        let existing = pg_idempotency(&mut c, self.account_id, r)
            .await?
            .ok_or(TelemetryRepositoryError::ConstraintConflict)?;
        c.close().await?;
        idempotency_outcome(existing, r)
    }
    async fn append_correction(
        &self,
        r: &CorrectionRecord,
    ) -> Result<(), TelemetryRepositoryError> {
        validate_correction(r)?;
        let mut c = self.connection().await?;
        let result=sqlx::query("INSERT INTO telemetry.correction_overlays (account_id,id,system_id,observation_id,measured_at,operation,expected_version,replacement,reason,actor_id,request_id,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING").bind(self.account_id.as_uuid()).bind(r.id.as_uuid()).bind(r.system_id.as_uuid()).bind(r.observation_id.as_uuid()).bind(r.measured_at).bind(&r.operation).bind(r.expected_version).bind(&r.replacement).bind(&r.reason).bind(r.actor_id).bind(r.request_id).bind(r.created_at).execute(&mut *c).await?;
        c.close().await?;
        if result.rows_affected() == 0 {
            return Err(TelemetryRepositoryError::OptimisticConflict);
        }
        Ok(())
    }
    async fn corrections(
        &self,
        s: SystemId,
        start: i64,
        end: i64,
    ) -> Result<Vec<CorrectionRecord>, TelemetryRepositoryError> {
        validate_range(start, end)?;
        let mut c = self.connection().await?;
        let rows=sqlx::query("SELECT id,system_id,observation_id,measured_at,operation,expected_version,replacement,reason,actor_id,request_id,created_at FROM telemetry.correction_overlays WHERE account_id=$1 AND system_id=$2 AND measured_at>=$3 AND measured_at<$4 ORDER BY measured_at,id").bind(self.account_id.as_uuid()).bind(s.as_uuid()).bind(start).bind(end).fetch_all(&mut *c).await?;
        c.close().await?;
        rows.iter().map(pg_correction).collect()
    }
}

#[cfg(feature = "sqlite")]
pub(crate) async fn sqlite_insert_hot(
    c: &mut sqlx::SqliteConnection,
    o: &StoredObservation,
) -> Result<sqlx::sqlite::SqliteQueryResult, TelemetryRepositoryError> {
    Ok(sqlx::query("INSERT OR IGNORE INTO telemetry_hot (observation_id,system_id,measured_at,received_at,source_kind,source_identity,idempotency_identity,quality_flags,generation_power_watts,generation_energy_wh,consumption_power_watts,consumption_energy_wh,provenance_json,canonical_hash,version,data_source_id,generation_lifetime_wh,consumption_lifetime_wh,grid_import_power_watts,grid_import_energy_wh,grid_export_power_watts,grid_export_energy_wh,net_grid_power_watts,battery_power_watts,battery_energy_wh,battery_state_basis_points,temperature_millidegrees_c,voltage_millivolts,message) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(blob(o.id.as_uuid())).bind(blob(o.system_id.as_uuid())).bind(o.measured_at).bind(o.received_at).bind(&o.source_kind).bind(&o.source_identity).bind(&o.idempotency_identity).bind(o.quality_flags).bind(o.generation_power_watts).bind(o.generation_energy_wh).bind(o.consumption_power_watts).bind(o.consumption_energy_wh).bind(serde_json::to_string(&o.provenance)?).bind(o.canonical_hash.as_slice()).bind(o.version).bind(o.data_source_id.map(|id| blob(id.as_uuid()))).bind(o.measurements.generation_lifetime_wh).bind(o.measurements.consumption_lifetime_wh).bind(o.measurements.grid_import_power_watts).bind(o.measurements.grid_import_energy_wh).bind(o.measurements.grid_export_power_watts).bind(o.measurements.grid_export_energy_wh).bind(o.measurements.net_grid_power_watts).bind(o.measurements.battery_power_watts).bind(o.measurements.battery_energy_wh).bind(o.measurements.battery_state_basis_points).bind(o.measurements.temperature_millidegrees_c).bind(o.measurements.voltage_millivolts).bind(&o.measurements.message).execute(c).await?)
}

/// Creates the monthly partitions the given times fall into where they are
/// missing. The migration prepares about a year ahead and no history, and a
/// reading outside the prepared months would be refused.
#[cfg(feature = "postgres")]
async fn pg_ensure_hot_partitions(
    c: &mut PgConnection,
    measured_at: &[i64],
) -> Result<(), TelemetryRepositoryError> {
    sqlx::query(
        "SELECT telemetry.ensure_monthly_partitions('telemetry.hot_observations'::REGCLASS,\
         'hot_observations',month,month+INTERVAL '1 day') FROM (\
         SELECT DISTINCT date_trunc('month',to_timestamp(at::DOUBLE PRECISION/1000) \
         AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS month FROM unnest($1::BIGINT[]) AS at) months",
    )
    .bind(measured_at)
    .execute(&mut *c)
    .await?;
    Ok(())
}

#[cfg(feature = "postgres")]
pub(crate) async fn pg_insert_hot(
    c: &mut PgConnection,
    account_id: AccountId,
    o: &StoredObservation,
) -> Result<sqlx::postgres::PgQueryResult, TelemetryRepositoryError> {
    Ok(sqlx::query("INSERT INTO telemetry.hot_observations (account_id,observation_id,system_id,measured_at,received_at,source_kind,source_identity,idempotency_identity,quality_flags,generation_power_watts,generation_energy_wh,consumption_power_watts,consumption_energy_wh,provenance,canonical_hash,version,data_source_id,generation_lifetime_wh,consumption_lifetime_wh,grid_import_power_watts,grid_import_energy_wh,grid_export_power_watts,grid_export_energy_wh,net_grid_power_watts,battery_power_watts,battery_energy_wh,battery_state_basis_points,temperature_millidegrees_c,voltage_millivolts,message) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30) ON CONFLICT DO NOTHING").bind(account_id.as_uuid()).bind(o.id.as_uuid()).bind(o.system_id.as_uuid()).bind(o.measured_at).bind(o.received_at).bind(&o.source_kind).bind(&o.source_identity).bind(&o.idempotency_identity).bind(o.quality_flags).bind(o.generation_power_watts).bind(o.generation_energy_wh).bind(o.consumption_power_watts).bind(o.consumption_energy_wh).bind(&o.provenance).bind(o.canonical_hash.as_slice()).bind(o.version).bind(o.data_source_id.map(pvlog_domain::DataSourceId::as_uuid)).bind(o.measurements.generation_lifetime_wh).bind(o.measurements.consumption_lifetime_wh).bind(o.measurements.grid_import_power_watts).bind(o.measurements.grid_import_energy_wh).bind(o.measurements.grid_export_power_watts).bind(o.measurements.grid_export_energy_wh).bind(o.measurements.net_grid_power_watts).bind(o.measurements.battery_power_watts).bind(o.measurements.battery_energy_wh).bind(o.measurements.battery_state_basis_points).bind(o.measurements.temperature_millidegrees_c).bind(o.measurements.voltage_millivolts).bind(&o.measurements.message).execute(&mut *c).await?)
}

fn validate_range(start: i64, end: i64) -> Result<(), TelemetryRepositoryError> {
    if end <= start {
        Err(TelemetryRepositoryError::InvalidRange)
    } else {
        Ok(())
    }
}
fn validate_observation(o: &StoredObservation) -> Result<(), TelemetryRepositoryError> {
    if o.source_identity.is_empty() || o.version <= 0 || !(0..=65535).contains(&o.quality_flags) {
        return Err(TelemetryRepositoryError::InvalidRecord("observation"));
    }
    Ok(())
}
fn validate_idempotency(r: &IdempotencyRecord) -> Result<(), TelemetryRepositoryError> {
    if r.key.is_empty() || r.operation.is_empty() || r.expires_at <= r.created_at {
        return Err(TelemetryRepositoryError::InvalidRecord("idempotency"));
    }
    Ok(())
}
fn validate_correction(r: &CorrectionRecord) -> Result<(), TelemetryRepositoryError> {
    let valid = match r.operation.as_str() {
        "replace" => r.replacement.is_some(),
        "delete" => r.replacement.is_none(),
        _ => false,
    };
    if !valid || r.expected_version <= 0 || r.reason.is_empty() {
        return Err(TelemetryRepositoryError::InvalidRecord("correction"));
    }
    Ok(())
}
fn idempotency_outcome(
    existing: IdempotencyRecord,
    requested: &IdempotencyRecord,
) -> Result<IdempotencyOutcome, TelemetryRepositoryError> {
    if existing.request_hash == requested.request_hash {
        Ok(IdempotencyOutcome::Replay(existing))
    } else {
        Err(TelemetryRepositoryError::IdempotencyConflict)
    }
}
fn fixed(v: Vec<u8>) -> Result<[u8; 32], TelemetryRepositoryError> {
    v.try_into()
        .map_err(|_| TelemetryRepositoryError::InvalidStoredValue)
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
) -> Result<T, TelemetryRepositoryError> {
    let id = Uuid::from_slice(&v).map_err(|_| TelemetryRepositoryError::InvalidStoredValue)?;
    f(id).map_err(|_| TelemetryRepositoryError::InvalidStoredValue)
}
#[cfg(feature = "sqlite")]
async fn sqlite_existing_observation(
    c: &mut sqlx::SqliteConnection,
    o: &StoredObservation,
) -> Result<Option<[u8; 32]>, TelemetryRepositoryError> {
    let value=sqlx::query_scalar::<_,Vec<u8>>("SELECT canonical_hash FROM telemetry_hot WHERE (system_id=? AND source_kind=? AND source_identity=? AND measured_at=?) OR (system_id=? AND idempotency_identity IS NOT NULL AND idempotency_identity=?) LIMIT 1").bind(blob(o.system_id.as_uuid())).bind(&o.source_kind).bind(&o.source_identity).bind(o.measured_at).bind(blob(o.system_id.as_uuid())).bind(&o.idempotency_identity).fetch_optional(c).await?;
    value.map(fixed).transpose()
}
#[cfg(feature = "sqlite")]
async fn sqlite_idempotency(
    c: &mut sqlx::SqliteConnection,
    account: &[u8],
    r: &IdempotencyRecord,
) -> Result<Option<IdempotencyRecord>, TelemetryRepositoryError> {
    let row=sqlx::query("SELECT id,principal_type,principal_id,operation,idempotency_key,request_hash,response_status,response_json,created_at,expires_at FROM account_idempotency_records WHERE account_id=? AND principal_type=? AND principal_id=? AND operation=? AND idempotency_key=?").bind(account).bind(&r.principal_type).bind(blob(r.principal_id)).bind(&r.operation).bind(&r.key).fetch_optional(c).await?;
    row.map(|row| sqlite_idempotency_row(&row)).transpose()
}
#[cfg(feature = "sqlite")]
pub(crate) fn sqlite_observation(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<StoredObservation, TelemetryRepositoryError> {
    Ok(StoredObservation {
        id: sid(r.get("observation_id"), ObservationId::from_uuid)?,
        system_id: sid(r.get("system_id"), SystemId::from_uuid)?,
        measured_at: r.get("measured_at"),
        received_at: r.get("received_at"),
        source_kind: r.get("source_kind"),
        source_identity: r.get("source_identity"),
        idempotency_identity: r.get("idempotency_identity"),
        quality_flags: r.get("quality_flags"),
        generation_power_watts: r.get("generation_power_watts"),
        generation_energy_wh: r.get("generation_energy_wh"),
        consumption_power_watts: r.get("consumption_power_watts"),
        consumption_energy_wh: r.get("consumption_energy_wh"),
        provenance: serde_json::from_str(&r.get::<String, _>("provenance_json"))?,
        canonical_hash: fixed(r.get("canonical_hash"))?,
        version: r.get("version"),
        data_source_id: r
            .get::<Option<Vec<u8>>, _>("data_source_id")
            .map(|id| sid(id, DataSourceId::from_uuid))
            .transpose()?,
        measurements: StoredMeasurements {
            generation_lifetime_wh: r.get("generation_lifetime_wh"),
            consumption_lifetime_wh: r.get("consumption_lifetime_wh"),
            grid_import_power_watts: r.get("grid_import_power_watts"),
            grid_import_energy_wh: r.get("grid_import_energy_wh"),
            grid_export_power_watts: r.get("grid_export_power_watts"),
            grid_export_energy_wh: r.get("grid_export_energy_wh"),
            net_grid_power_watts: r.get("net_grid_power_watts"),
            battery_power_watts: r.get("battery_power_watts"),
            battery_energy_wh: r.get("battery_energy_wh"),
            battery_state_basis_points: r.get("battery_state_basis_points"),
            temperature_millidegrees_c: r.get("temperature_millidegrees_c"),
            voltage_millivolts: r.get("voltage_millivolts"),
            message: r.get("message"),
        },
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_idempotency_row(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<IdempotencyRecord, TelemetryRepositoryError> {
    Ok(IdempotencyRecord {
        id: Uuid::from_slice(&r.get::<Vec<u8>, _>("id"))
            .map_err(|_| TelemetryRepositoryError::InvalidStoredValue)?,
        principal_type: r.get("principal_type"),
        principal_id: Uuid::from_slice(&r.get::<Vec<u8>, _>("principal_id"))
            .map_err(|_| TelemetryRepositoryError::InvalidStoredValue)?,
        operation: r.get("operation"),
        key: r.get("idempotency_key"),
        request_hash: fixed(r.get("request_hash"))?,
        response_status: r.get("response_status"),
        response: serde_json::from_str(&r.get::<String, _>("response_json"))?,
        created_at: r.get("created_at"),
        expires_at: r.get("expires_at"),
    })
}
#[cfg(feature = "sqlite")]
fn sqlite_correction(
    r: &sqlx::sqlite::SqliteRow,
) -> Result<CorrectionRecord, TelemetryRepositoryError> {
    Ok(CorrectionRecord {
        id: sid(r.get("id"), CorrectionId::from_uuid)?,
        system_id: sid(r.get("system_id"), SystemId::from_uuid)?,
        observation_id: sid(r.get("observation_id"), ObservationId::from_uuid)?,
        measured_at: r.get("measured_at"),
        operation: r.get("operation"),
        expected_version: r.get("expected_version"),
        replacement: r
            .get::<Option<String>, _>("replacement_json")
            .map(|v| serde_json::from_str(&v))
            .transpose()?,
        reason: r.get("reason"),
        actor_id: r
            .get::<Option<Vec<u8>>, _>("actor_id")
            .map(|v| Uuid::from_slice(&v).map_err(|_| TelemetryRepositoryError::InvalidStoredValue))
            .transpose()?,
        request_id: r
            .get::<Option<Vec<u8>>, _>("request_id")
            .map(|v| Uuid::from_slice(&v).map_err(|_| TelemetryRepositoryError::InvalidStoredValue))
            .transpose()?,
        created_at: r.get("created_at"),
    })
}

#[cfg(feature = "postgres")]
fn pid<T>(
    v: Uuid,
    f: impl FnOnce(Uuid) -> Result<T, pvlog_domain::IdentifierError>,
) -> Result<T, TelemetryRepositoryError> {
    f(v).map_err(|_| TelemetryRepositoryError::InvalidStoredValue)
}
#[cfg(feature = "postgres")]
async fn pg_existing_observation(
    c: &mut PgConnection,
    a: AccountId,
    o: &StoredObservation,
) -> Result<Option<[u8; 32]>, TelemetryRepositoryError> {
    let value=sqlx::query_scalar::<_,Vec<u8>>("SELECT canonical_hash FROM telemetry.hot_observations WHERE account_id=$1 AND ((system_id=$2 AND source_kind=$3 AND source_identity=$4 AND measured_at=$5) OR (system_id=$2 AND idempotency_identity IS NOT NULL AND idempotency_identity=$6)) LIMIT 1").bind(a.as_uuid()).bind(o.system_id.as_uuid()).bind(&o.source_kind).bind(&o.source_identity).bind(o.measured_at).bind(&o.idempotency_identity).fetch_optional(c).await?;
    value.map(fixed).transpose()
}
#[cfg(feature = "postgres")]
async fn pg_idempotency(
    c: &mut PgConnection,
    a: AccountId,
    r: &IdempotencyRecord,
) -> Result<Option<IdempotencyRecord>, TelemetryRepositoryError> {
    let row=sqlx::query("SELECT id,principal_type,principal_id,operation,idempotency_key,request_hash,response_status,response,created_at,expires_at FROM telemetry.idempotency_records WHERE account_id=$1 AND principal_type=$2 AND principal_id=$3 AND operation=$4 AND idempotency_key=$5").bind(a.as_uuid()).bind(&r.principal_type).bind(r.principal_id).bind(&r.operation).bind(&r.key).fetch_optional(c).await?;
    row.map(|row| pg_idempotency_row(&row)).transpose()
}
#[cfg(feature = "postgres")]
pub(crate) fn pg_observation(
    r: &sqlx::postgres::PgRow,
) -> Result<StoredObservation, TelemetryRepositoryError> {
    Ok(StoredObservation {
        id: pid(r.get("observation_id"), ObservationId::from_uuid)?,
        system_id: pid(r.get("system_id"), SystemId::from_uuid)?,
        measured_at: r.get("measured_at"),
        received_at: r.get("received_at"),
        source_kind: r.get("source_kind"),
        source_identity: r.get("source_identity"),
        idempotency_identity: r.get("idempotency_identity"),
        quality_flags: r.get("quality_flags"),
        generation_power_watts: r.get("generation_power_watts"),
        generation_energy_wh: r.get("generation_energy_wh"),
        consumption_power_watts: r.get("consumption_power_watts"),
        consumption_energy_wh: r.get("consumption_energy_wh"),
        provenance: r.get("provenance"),
        canonical_hash: fixed(r.get("canonical_hash"))?,
        version: r.get("version"),
        data_source_id: r
            .get::<Option<Uuid>, _>("data_source_id")
            .map(DataSourceId::from_uuid)
            .transpose()
            .map_err(|_| TelemetryRepositoryError::InvalidStoredValue)?,
        measurements: StoredMeasurements {
            generation_lifetime_wh: r.get("generation_lifetime_wh"),
            consumption_lifetime_wh: r.get("consumption_lifetime_wh"),
            grid_import_power_watts: r.get("grid_import_power_watts"),
            grid_import_energy_wh: r.get("grid_import_energy_wh"),
            grid_export_power_watts: r.get("grid_export_power_watts"),
            grid_export_energy_wh: r.get("grid_export_energy_wh"),
            net_grid_power_watts: r.get("net_grid_power_watts"),
            battery_power_watts: r.get("battery_power_watts"),
            battery_energy_wh: r.get("battery_energy_wh"),
            battery_state_basis_points: r.get("battery_state_basis_points"),
            temperature_millidegrees_c: r.get("temperature_millidegrees_c"),
            voltage_millivolts: r.get("voltage_millivolts"),
            message: r.get("message"),
        },
    })
}
#[cfg(feature = "postgres")]
fn pg_idempotency_row(
    r: &sqlx::postgres::PgRow,
) -> Result<IdempotencyRecord, TelemetryRepositoryError> {
    Ok(IdempotencyRecord {
        id: r.get("id"),
        principal_type: r.get("principal_type"),
        principal_id: r.get("principal_id"),
        operation: r.get("operation"),
        key: r.get("idempotency_key"),
        request_hash: fixed(r.get("request_hash"))?,
        response_status: r.get("response_status"),
        response: r.get("response"),
        created_at: r.get("created_at"),
        expires_at: r.get("expires_at"),
    })
}
#[cfg(feature = "postgres")]
fn pg_correction(r: &sqlx::postgres::PgRow) -> Result<CorrectionRecord, TelemetryRepositoryError> {
    Ok(CorrectionRecord {
        id: pid(r.get("id"), CorrectionId::from_uuid)?,
        system_id: pid(r.get("system_id"), SystemId::from_uuid)?,
        observation_id: pid(r.get("observation_id"), ObservationId::from_uuid)?,
        measured_at: r.get("measured_at"),
        operation: r.get("operation"),
        expected_version: r.get("expected_version"),
        replacement: r.get("replacement"),
        reason: r.get("reason"),
        actor_id: r.get("actor_id"),
        request_id: r.get("request_id"),
        created_at: r.get("created_at"),
    })
}

#[derive(Debug, Error)]
pub enum TelemetryRepositoryError {
    #[error("telemetry database operation failed: {0}")]
    Sqlx(#[from] sqlx::Error),
    #[cfg(feature = "sqlite")]
    #[error(transparent)]
    Routing(#[from] crate::SqliteRoutingError),
    #[error("telemetry JSON value is invalid: {0}")]
    Json(#[from] serde_json::Error),
    #[error("invalid {0} record")]
    InvalidRecord(&'static str),
    #[error("telemetry range must be non-empty")]
    InvalidRange,
    #[error("observation uniqueness key conflicts with different content")]
    UniquenessConflict,
    #[error("idempotency key conflicts with a different request")]
    IdempotencyConflict,
    #[error("correction expected version already exists")]
    OptimisticConflict,
    #[error("database constraint rejected the record")]
    ConstraintConflict,
    #[error("telemetry storage contains an invalid value")]
    InvalidStoredValue,
}
