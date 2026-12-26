//! Reads behind the range summaries and string breakdowns, and the tariffs.
//!
//! An [`InsightStore`] serves one system from `SQLite` or `PostgreSQL`, so the
//! summaries built on it do not depend on the database.

use async_trait::async_trait;
use pvlog_domain::SystemId;
use sqlx::Row;
use uuid::Uuid;

use crate::{
    aggregation::{AggregationError, QuarterHour},
    tariffs::{TariffInput, TariffPeriod},
};

/// Name of the resolution that is worked out from the readings when read.
const QUARTER_HOUR: &str = "fifteen_minute";

/// One aggregate bucket reduced to what a summary needs.
pub(crate) struct SummaryBucket {
    pub(crate) start: i64,
    pub(crate) end: i64,
    pub(crate) energy_wh: i64,
    pub(crate) consumption_wh: Option<i64>,
    pub(crate) peak_watts: Option<i64>,
    pub(crate) last_watts: Option<i64>,
}

impl From<QuarterHour> for SummaryBucket {
    fn from(quarter: QuarterHour) -> Self {
        Self {
            start: quarter.start,
            end: quarter.end,
            energy_wh: quarter.generation_energy_wh,
            consumption_wh: quarter.consumption_energy_wh,
            peak_watts: quarter.maximum_watts,
            last_watts: quarter.last_watts,
        }
    }
}

/// Which aggregates to read: one scope at one resolution, starting in `[start, end)`.
#[derive(Clone, Copy)]
pub(crate) struct BucketQuery {
    pub(crate) scope_kind: &'static str,
    pub(crate) scope_id: Uuid,
    pub(crate) resolution: &'static str,
    pub(crate) start: i64,
    pub(crate) end: i64,
}

/// A PV string with the energy its aggregates hold for a range.
pub(crate) struct StringYield {
    pub(crate) id: Uuid,
    pub(crate) name: String,
    pub(crate) inverter_id: Uuid,
    pub(crate) inverter_name: String,
    pub(crate) rated_power_watts: Option<i64>,
    /// Whether a DC power channel is bound to the string.
    pub(crate) metered: bool,
    pub(crate) energy_wh: i64,
}

/// Access to the summaries' inputs and the tariffs of one system.
#[async_trait]
pub(crate) trait InsightStore: Send {
    /// The system's timezone and reporting interval in milliseconds; `None`
    /// for an unknown system.
    async fn settings(&mut self) -> Result<Option<(String, i64)>, AggregationError>;

    /// The rated power of all strings, or the declared capacity while the
    /// system has no strings.
    async fn capacity_watts(&mut self) -> Result<Option<i64>, AggregationError>;

    /// Aggregates of one scope, oldest first.
    async fn buckets(&mut self, query: BucketQuery)
    -> Result<Vec<SummaryBucket>, AggregationError>;

    /// Every string with its energy at a stored resolution in `[start, end)`,
    /// ordered by inverter and name.
    async fn string_yields(
        &mut self,
        resolution: &'static str,
        start: i64,
        end: i64,
    ) -> Result<Vec<StringYield>, AggregationError>;

    /// Known cloud cover, in basis points, of the weather intervals that start
    /// in `[start, end)`.
    async fn cloud_cover(&mut self, start: i64, end: i64) -> Result<Vec<i64>, AggregationError>;

    /// Every tariff period, newest first.
    async fn tariffs(&mut self) -> Result<Vec<TariffPeriod>, AggregationError>;

    /// Creates or replaces a tariff period.
    async fn save_tariff(
        &mut self,
        id: Uuid,
        input: &TariffInput,
        now: i64,
    ) -> Result<(), AggregationError>;

    /// Deletes a tariff period and says whether it existed.
    async fn delete_tariff(&mut self, id: Uuid) -> Result<bool, AggregationError>;
}

/// Reads a value that may be missing.
fn optional<R: Row>(row: &R, column: &str) -> Option<i64>
where
    for<'c> &'c str: sqlx::ColumnIndex<R>,
    for<'r> i64: sqlx::Decode<'r, R::Database> + sqlx::Type<R::Database>,
{
    row.try_get::<Option<i64>, _>(column).ok().flatten()
}

/// Maps a stored aggregate to a summary bucket.
fn summary_bucket<R: Row>(row: &R) -> SummaryBucket
where
    for<'c> &'c str: sqlx::ColumnIndex<R>,
    for<'r> i64: sqlx::Decode<'r, R::Database> + sqlx::Type<R::Database>,
{
    SummaryBucket {
        start: row.get("bucket_start"),
        end: row.get("bucket_end"),
        energy_wh: optional(row, "generation_energy_sum_wh").unwrap_or_default(),
        consumption_wh: optional(row, "consumption_energy_sum_wh"),
        peak_watts: optional(row, "generation_power_max_watts"),
        last_watts: optional(row, "generation_power_last_watts"),
    }
}

/// Maps a string row whose identifiers were already decoded.
fn string_yield<R: Row>(row: &R, id: Uuid, inverter_id: Uuid) -> StringYield
where
    for<'c> &'c str: sqlx::ColumnIndex<R>,
    for<'r> i64: sqlx::Decode<'r, R::Database> + sqlx::Type<R::Database>,
    for<'r> String: sqlx::Decode<'r, R::Database> + sqlx::Type<R::Database>,
{
    StringYield {
        id,
        name: row.get("name"),
        inverter_id,
        inverter_name: row.get("inverter_name"),
        rated_power_watts: optional(row, "rated"),
        metered: optional(row, "channel_count").unwrap_or_default() > 0,
        energy_wh: optional(row, "energy_wh").unwrap_or_default(),
    }
}

/// Maps a tariff row whose identifier was already decoded.
fn tariff_period<R: Row>(row: &R, id: Uuid) -> TariffPeriod
where
    for<'c> &'c str: sqlx::ColumnIndex<R>,
    for<'r> i64: sqlx::Decode<'r, R::Database> + sqlx::Type<R::Database>,
    for<'r> String: sqlx::Decode<'r, R::Database> + sqlx::Type<R::Database>,
{
    TariffPeriod {
        id,
        name: row.get("name"),
        direction: row.get("direction"),
        currency_code: row.get("currency_code"),
        minor_units_per_kwh: row.get("minor_units_per_kwh"),
        effective_from_epoch_millis: row.get("effective_from"),
        effective_to_epoch_millis: optional(row, "effective_to"),
    }
}

/// A system's insights in its own `SQLite` file.
#[cfg(feature = "sqlite")]
pub(crate) struct SqliteInsights {
    connection: sqlx::pool::PoolConnection<sqlx::Sqlite>,
    system: Vec<u8>,
}

#[cfg(feature = "sqlite")]
impl SqliteInsights {
    /// Uses a connection to the system's database.
    pub(crate) fn new(
        connection: sqlx::pool::PoolConnection<sqlx::Sqlite>,
        system_id: SystemId,
    ) -> Self {
        Self {
            connection,
            system: system_id.as_uuid().as_bytes().to_vec(),
        }
    }
}

/// Reads an identifier stored as 16 bytes.
#[cfg(feature = "sqlite")]
fn blob_uuid(row: &sqlx::sqlite::SqliteRow, column: &str) -> Result<Uuid, AggregationError> {
    Uuid::from_slice(&row.get::<Vec<u8>, _>(column)).map_err(|_| AggregationError::Unavailable)
}

#[cfg(feature = "sqlite")]
#[async_trait]
impl InsightStore for SqliteInsights {
    async fn settings(&mut self) -> Result<Option<(String, i64)>, AggregationError> {
        let row = sqlx::query("SELECT timezone,status_interval_seconds FROM systems WHERE id=?")
            .bind(&self.system)
            .fetch_optional(&mut *self.connection)
            .await?;
        Ok(row.map(|row| {
            (
                row.get("timezone"),
                row.get::<i64, _>("status_interval_seconds")
                    .saturating_mul(1_000),
            )
        }))
    }

    async fn capacity_watts(&mut self) -> Result<Option<i64>, AggregationError> {
        let total: Option<i64> = sqlx::query_scalar(
            "SELECT COALESCE((SELECT SUM(p.rated_power_watts) FROM pv_strings p \
             JOIN inverters i ON i.id=p.inverter_id WHERE i.system_id=?1),\
             (SELECT declared_capacity_watts FROM systems WHERE id=?1))",
        )
        .bind(&self.system)
        .fetch_one(&mut *self.connection)
        .await?;
        Ok(total)
    }

    async fn buckets(
        &mut self,
        query: BucketQuery,
    ) -> Result<Vec<SummaryBucket>, AggregationError> {
        if query.resolution == QUARTER_HOUR {
            let quarters = crate::aggregation::quarter_hours(
                &mut self.connection,
                &self.system,
                query.scope_kind,
                query.scope_id.as_bytes(),
                query.start,
                query.end,
            )
            .await?;
            return Ok(quarters.into_iter().map(SummaryBucket::from).collect());
        }
        let rows = sqlx::query(
            "SELECT bucket_start,bucket_end,generation_energy_sum_wh,consumption_energy_sum_wh,\
             generation_power_max_watts,generation_power_last_watts FROM telemetry_rollups \
             WHERE system_id=? AND scope_kind=? AND scope_id=? AND resolution=? \
             AND bucket_start>=? AND bucket_start<? ORDER BY bucket_start",
        )
        .bind(&self.system)
        .bind(query.scope_kind)
        .bind(query.scope_id.as_bytes().to_vec())
        .bind(query.resolution)
        .bind(query.start)
        .bind(query.end)
        .fetch_all(&mut *self.connection)
        .await?;
        Ok(rows.iter().map(summary_bucket).collect())
    }

    async fn string_yields(
        &mut self,
        resolution: &'static str,
        start: i64,
        end: i64,
    ) -> Result<Vec<StringYield>, AggregationError> {
        let rows = sqlx::query(
            "SELECT p.id AS string_id,p.name AS name,p.rated_power_watts AS rated,\
             i.id AS inverter_id,i.name AS inverter_name,\
             (SELECT COUNT(*) FROM channel_definitions c WHERE c.target_kind='string' \
              AND c.target_id=p.id AND c.lifecycle='active' \
              AND c.unit='W' AND c.aggregation='mean') AS channel_count,\
             (SELECT SUM(r.generation_energy_sum_wh) FROM telemetry_rollups r \
              WHERE r.system_id=i.system_id AND r.scope_kind='string' AND r.scope_id=p.id \
              AND r.resolution=? AND r.bucket_start>=? AND r.bucket_start<?) AS energy_wh \
             FROM pv_strings p JOIN inverters i ON i.id=p.inverter_id \
             WHERE i.system_id=? ORDER BY i.name,p.name",
        )
        .bind(resolution)
        .bind(start)
        .bind(end)
        .bind(&self.system)
        .fetch_all(&mut *self.connection)
        .await?;
        rows.iter()
            .map(|row| {
                Ok(string_yield(
                    row,
                    blob_uuid(row, "string_id")?,
                    blob_uuid(row, "inverter_id")?,
                ))
            })
            .collect()
    }

    async fn cloud_cover(&mut self, start: i64, end: i64) -> Result<Vec<i64>, AggregationError> {
        Ok(sqlx::query_scalar(
            "SELECT p.cloud_cover_basis_points FROM weather_data_points p \
             JOIN weather_data_runs r ON r.id=p.run_id \
             WHERE r.system_id=? AND p.interval_start>=? AND p.interval_start<? \
             AND p.cloud_cover_basis_points IS NOT NULL",
        )
        .bind(&self.system)
        .bind(start)
        .bind(end)
        .fetch_all(&mut *self.connection)
        .await?)
    }

    async fn tariffs(&mut self) -> Result<Vec<TariffPeriod>, AggregationError> {
        let rows = sqlx::query(
            "SELECT id,name,direction,currency_code,minor_units_per_kwh,effective_from,\
             effective_to FROM tariffs WHERE system_id=? ORDER BY effective_from DESC",
        )
        .bind(&self.system)
        .fetch_all(&mut *self.connection)
        .await?;
        rows.iter()
            .map(|row| Ok(tariff_period(row, blob_uuid(row, "id")?)))
            .collect()
    }

    async fn save_tariff(
        &mut self,
        id: Uuid,
        input: &TariffInput,
        now: i64,
    ) -> Result<(), AggregationError> {
        sqlx::query(
            "INSERT INTO tariffs (id,system_id,name,direction,currency_code,\
             minor_units_per_kwh,effective_from,effective_to,created_at,updated_at) \
             VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET \
             name=excluded.name,direction=excluded.direction,\
             currency_code=excluded.currency_code,\
             minor_units_per_kwh=excluded.minor_units_per_kwh,\
             effective_from=excluded.effective_from,effective_to=excluded.effective_to,\
             updated_at=excluded.updated_at,version=version+1 \
             WHERE tariffs.system_id=excluded.system_id",
        )
        .bind(id.as_bytes().to_vec())
        .bind(&self.system)
        .bind(&input.name)
        .bind(&input.direction)
        .bind(&input.currency_code)
        .bind(input.minor_units_per_kwh)
        .bind(input.effective_from_epoch_millis)
        .bind(input.effective_to_epoch_millis)
        .bind(now)
        .bind(now)
        .execute(&mut *self.connection)
        .await?;
        Ok(())
    }

    async fn delete_tariff(&mut self, id: Uuid) -> Result<bool, AggregationError> {
        let deleted = sqlx::query("DELETE FROM tariffs WHERE id=? AND system_id=?")
            .bind(id.as_bytes().to_vec())
            .bind(&self.system)
            .execute(&mut *self.connection)
            .await?;
        Ok(deleted.rows_affected() > 0)
    }
}

/// A system's insights in the shared `PostgreSQL` database.
#[cfg(feature = "postgres")]
pub(crate) struct PostgresInsights {
    connection: pvlog_storage::PostgresConnection,
    account_id: pvlog_domain::AccountId,
    system_id: SystemId,
}

#[cfg(feature = "postgres")]
impl PostgresInsights {
    /// Uses a connection to the database for one system of an account.
    pub(crate) const fn new(
        connection: pvlog_storage::PostgresConnection,
        account_id: pvlog_domain::AccountId,
        system_id: SystemId,
    ) -> Self {
        Self {
            connection,
            account_id,
            system_id,
        }
    }
}

#[cfg(feature = "postgres")]
#[async_trait]
impl InsightStore for PostgresInsights {
    async fn settings(&mut self) -> Result<Option<(String, i64)>, AggregationError> {
        let row = sqlx::query(
            "SELECT timezone,status_interval_seconds::BIGINT AS status_interval_seconds \
             FROM account_data.systems WHERE account_id=$1 AND id=$2",
        )
        .bind(self.account_id.as_uuid())
        .bind(self.system_id.as_uuid())
        .fetch_optional(&mut *self.connection)
        .await?;
        Ok(row.map(|row| {
            (
                row.get("timezone"),
                row.get::<i64, _>("status_interval_seconds")
                    .saturating_mul(1_000),
            )
        }))
    }

    async fn capacity_watts(&mut self) -> Result<Option<i64>, AggregationError> {
        let total: Option<i64> = sqlx::query_scalar(
            "SELECT COALESCE((SELECT SUM(p.rated_power_watts) FROM account_data.pv_strings p \
             JOIN account_data.inverters i ON i.account_id=p.account_id AND i.id=p.inverter_id \
             WHERE i.account_id=$1 AND i.system_id=$2),\
             (SELECT declared_capacity_watts FROM account_data.systems \
              WHERE account_id=$1 AND id=$2))::BIGINT",
        )
        .bind(self.account_id.as_uuid())
        .bind(self.system_id.as_uuid())
        .fetch_one(&mut *self.connection)
        .await?;
        Ok(total)
    }

    async fn buckets(
        &mut self,
        query: BucketQuery,
    ) -> Result<Vec<SummaryBucket>, AggregationError> {
        if query.resolution == QUARTER_HOUR {
            let quarters = crate::aggregation::postgres_quarter_hours(
                &mut self.connection,
                self.account_id,
                self.system_id,
                query.scope_kind,
                query.scope_id,
                query.start,
                query.end,
            )
            .await?;
            return Ok(quarters.into_iter().map(SummaryBucket::from).collect());
        }
        let rows = sqlx::query(
            "SELECT bucket_start,bucket_end,generation_energy_sum_wh,consumption_energy_sum_wh,\
             generation_power_max_watts,generation_power_last_watts FROM telemetry.rollups \
             WHERE account_id=$1 AND system_id=$2 AND scope_kind=$3 AND scope_id=$4 \
             AND resolution=$5 AND bucket_start>=$6 AND bucket_start<$7 ORDER BY bucket_start",
        )
        .bind(self.account_id.as_uuid())
        .bind(self.system_id.as_uuid())
        .bind(query.scope_kind)
        .bind(query.scope_id)
        .bind(query.resolution)
        .bind(query.start)
        .bind(query.end)
        .fetch_all(&mut *self.connection)
        .await?;
        Ok(rows.iter().map(summary_bucket).collect())
    }

    async fn string_yields(
        &mut self,
        resolution: &'static str,
        start: i64,
        end: i64,
    ) -> Result<Vec<StringYield>, AggregationError> {
        let rows = sqlx::query(
            "SELECT p.id AS string_id,p.name AS name,p.rated_power_watts AS rated,\
             i.id AS inverter_id,i.name AS inverter_name,\
             (SELECT COUNT(*) FROM account_data.channel_definitions c \
              WHERE c.account_id=p.account_id AND c.target_kind='string' \
              AND c.target_id=p.id AND c.lifecycle='active' \
              AND c.unit='W' AND c.aggregation='mean') AS channel_count,\
             (SELECT SUM(r.generation_energy_sum_wh)::BIGINT FROM telemetry.rollups r \
              WHERE r.account_id=i.account_id AND r.system_id=i.system_id \
              AND r.scope_kind='string' AND r.scope_id=p.id \
              AND r.resolution=$3 AND r.bucket_start>=$4 AND r.bucket_start<$5) AS energy_wh \
             FROM account_data.pv_strings p JOIN account_data.inverters i \
             ON i.account_id=p.account_id AND i.id=p.inverter_id \
             WHERE i.account_id=$1 AND i.system_id=$2 ORDER BY i.name,p.name",
        )
        .bind(self.account_id.as_uuid())
        .bind(self.system_id.as_uuid())
        .bind(resolution)
        .bind(start)
        .bind(end)
        .fetch_all(&mut *self.connection)
        .await?;
        Ok(rows
            .iter()
            .map(|row| string_yield(row, row.get("string_id"), row.get("inverter_id")))
            .collect())
    }

    async fn cloud_cover(&mut self, start: i64, end: i64) -> Result<Vec<i64>, AggregationError> {
        Ok(sqlx::query_scalar(
            "SELECT p.cloud_cover_basis_points::BIGINT FROM account_data.weather_data_points p \
             JOIN account_data.weather_data_runs r ON r.account_id=p.account_id AND r.id=p.run_id \
             WHERE r.account_id=$1 AND r.system_id=$2 \
             AND p.interval_start>=$3 AND p.interval_start<$4 \
             AND p.cloud_cover_basis_points IS NOT NULL",
        )
        .bind(self.account_id.as_uuid())
        .bind(self.system_id.as_uuid())
        .bind(start)
        .bind(end)
        .fetch_all(&mut *self.connection)
        .await?)
    }

    async fn tariffs(&mut self) -> Result<Vec<TariffPeriod>, AggregationError> {
        let rows = sqlx::query(
            "SELECT id,name,direction,currency_code,minor_units_per_kwh,effective_from,\
             effective_to FROM account_data.tariffs WHERE account_id=$1 AND system_id=$2 \
             ORDER BY effective_from DESC",
        )
        .bind(self.account_id.as_uuid())
        .bind(self.system_id.as_uuid())
        .fetch_all(&mut *self.connection)
        .await?;
        Ok(rows
            .iter()
            .map(|row| tariff_period(row, row.get("id")))
            .collect())
    }

    async fn save_tariff(
        &mut self,
        id: Uuid,
        input: &TariffInput,
        now: i64,
    ) -> Result<(), AggregationError> {
        sqlx::query(
            "INSERT INTO account_data.tariffs (account_id,id,system_id,name,direction,\
             currency_code,minor_units_per_kwh,effective_from,effective_to,created_at,updated_at) \
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) ON CONFLICT(account_id,id) DO UPDATE SET \
             name=excluded.name,direction=excluded.direction,\
             currency_code=excluded.currency_code,\
             minor_units_per_kwh=excluded.minor_units_per_kwh,\
             effective_from=excluded.effective_from,effective_to=excluded.effective_to,\
             updated_at=excluded.updated_at,version=tariffs.version+1 \
             WHERE tariffs.system_id=excluded.system_id",
        )
        .bind(self.account_id.as_uuid())
        .bind(id)
        .bind(self.system_id.as_uuid())
        .bind(&input.name)
        .bind(&input.direction)
        .bind(&input.currency_code)
        .bind(input.minor_units_per_kwh)
        .bind(input.effective_from_epoch_millis)
        .bind(input.effective_to_epoch_millis)
        .bind(now)
        .execute(&mut *self.connection)
        .await?;
        Ok(())
    }

    async fn delete_tariff(&mut self, id: Uuid) -> Result<bool, AggregationError> {
        let deleted = sqlx::query(
            "DELETE FROM account_data.tariffs WHERE account_id=$1 AND id=$2 AND system_id=$3",
        )
        .bind(self.account_id.as_uuid())
        .bind(id)
        .bind(self.system_id.as_uuid())
        .execute(&mut *self.connection)
        .await?;
        Ok(deleted.rows_affected() > 0)
    }
}
