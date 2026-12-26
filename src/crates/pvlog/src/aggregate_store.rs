//! Readings and aggregates of one system in the database that holds them.
//!
//! The aggregation decides what to read, how to reduce it and what to write;
//! an [`AggregateStore`] performs the reads and writes for `SQLite` or
//! `PostgreSQL`, so both databases hold the same figures for the same readings.

use async_trait::async_trait;
use sqlx::Row;
use uuid::Uuid;

use crate::aggregation::{Bucket, Resolution, Sample};

/// Aggregate rows written with one statement. A row binds 24 values, which
/// stays well below the parameters either database allows.
const ROWS_PER_STATEMENT: usize = 400;

/// What the aggregation has to know about a system.
pub(crate) struct SystemSettings {
    pub(crate) timezone: String,
    pub(crate) interval_millis: i64,
}

/// A rebuild that continues in the next cycle.
#[derive(Clone, Copy, Debug)]
pub(crate) struct RunningRebuild {
    /// Start of the next local year to rebuild.
    pub(crate) next_start: i64,
    /// End of the last local year to rebuild.
    pub(crate) range_end: i64,
    /// Time stamped on everything the rebuild writes.
    pub(crate) calculated_at: i64,
}

/// How far a system's aggregates are built.
pub(crate) enum Progress {
    /// A rebuild still has local years to go.
    Running(RunningRebuild),
    /// No rebuild is running; the time of the last one, when there was one.
    Built(Option<i64>),
}

/// DC power of one string or tracker at one instant.
pub(crate) struct MeteredReading {
    /// The string the channel is bound to; absent for a tracker.
    pub(crate) string_id: Option<Uuid>,
    pub(crate) inverter_id: Uuid,
    pub(crate) measured_at: i64,
    pub(crate) power_watts: Option<i64>,
    pub(crate) quality_flags: i64,
}

/// The equipment a series of aggregates describes and how it was calculated.
pub(crate) struct AggregateScope<'a> {
    pub(crate) kind: &'static str,
    pub(crate) id: Uuid,
    pub(crate) timezone: &'a str,
    pub(crate) interval_millis: i64,
    pub(crate) calculated_at: i64,
}

/// Access to the readings and aggregates of one system.
#[async_trait]
pub(crate) trait AggregateStore: Send {
    /// The system's timezone and reporting interval; `None` for an unknown system.
    async fn settings(&mut self) -> Result<Option<SystemSettings>, sqlx::Error>;

    /// How far the aggregates are built.
    async fn progress(&mut self) -> Result<Progress, sqlx::Error>;

    /// When a channel definition last changed.
    async fn channels_changed_at(&mut self) -> Result<Option<i64>, sqlx::Error>;

    /// Times of the first and the last reading received after a time, or of
    /// all readings when none is given.
    async fn readings_received_after(
        &mut self,
        received_at: Option<i64>,
    ) -> Result<Option<(i64, i64)>, sqlx::Error>;

    /// Plant-wide values of the readings in `[start, end)`, oldest first.
    async fn plant_samples(&mut self, start: i64, end: i64) -> Result<Vec<Sample>, sqlx::Error>;

    /// DC power per string or tracker and instant in `[start, end)`, oldest
    /// first within each of them.
    ///
    /// Only channels in watts that are averaged over a period carry DC power.
    async fn metered_readings(
        &mut self,
        start: i64,
        end: i64,
    ) -> Result<Vec<MeteredReading>, sqlx::Error>;

    /// Stores aggregates of one scope in place of the ones of the same buckets.
    async fn write_rollups(
        &mut self,
        scope: &AggregateScope<'_>,
        rollups: &[(Resolution, Bucket)],
    ) -> Result<(), sqlx::Error>;

    /// Stores the plant's summary of one local date.
    async fn write_daily_summary(
        &mut self,
        scope: &AggregateScope<'_>,
        local_date: &str,
        bucket: &Bucket,
    ) -> Result<(), sqlx::Error>;

    /// Records that the rebuild goes on in the next cycle.
    async fn continue_later(&mut self, rebuild: RunningRebuild) -> Result<(), sqlx::Error>;

    /// Recomputes the lifetime summary from the daily summaries and records
    /// that the rebuild is complete.
    async fn complete(&mut self, calculated_at: i64) -> Result<(), sqlx::Error>;
}

/// Reads a value that may be missing.
///
/// The column has to be decoded as an option: `SQLite` turns a missing value
/// decoded as a plain `i64` into zero instead of an error.
fn optional<R: Row>(row: &R, column: &str) -> Option<i64>
where
    for<'c> &'c str: sqlx::ColumnIndex<R>,
    for<'r> i64: sqlx::Decode<'r, R::Database> + sqlx::Type<R::Database>,
{
    row.try_get::<Option<i64>, _>(column).ok().flatten()
}

/// Maps one reading to the values the aggregates need.
fn plant_sample<R: Row>(row: &R) -> Sample
where
    for<'c> &'c str: sqlx::ColumnIndex<R>,
    for<'r> i64: sqlx::Decode<'r, R::Database> + sqlx::Type<R::Database>,
{
    Sample {
        measured_at: row.get("measured_at"),
        generation_power_watts: optional(row, "generation_power_watts"),
        generation_energy_wh: optional(row, "generation_energy_wh"),
        consumption_energy_wh: optional(row, "consumption_energy_wh"),
        grid_import_energy_wh: optional(row, "grid_import_energy_wh"),
        grid_export_energy_wh: optional(row, "grid_export_energy_wh"),
        temperature_millidegrees_c: optional(row, "temperature_millidegrees_c"),
        voltage_millivolts: optional(row, "voltage_millivolts"),
        battery_energy_wh: optional(row, "battery_energy_wh"),
        quality_flags: optional(row, "quality_flags").unwrap_or_default(),
    }
}

/// The time range a query over the pending readings found.
fn pending_range<R: Row>(row: &R) -> Option<(i64, i64)>
where
    for<'c> &'c str: sqlx::ColumnIndex<R>,
    for<'r> i64: sqlx::Decode<'r, R::Database> + sqlx::Type<R::Database>,
{
    optional(row, "first").zip(optional(row, "last"))
}

/// A system's readings and aggregates in its own `SQLite` file.
#[cfg(feature = "sqlite")]
pub(crate) struct SqliteAggregates<'c> {
    connection: &'c mut sqlx::SqliteConnection,
    system: Vec<u8>,
}

#[cfg(feature = "sqlite")]
impl<'c> SqliteAggregates<'c> {
    /// Uses a connection to the system's database.
    pub(crate) fn new(connection: &'c mut sqlx::SqliteConnection, system: &[u8]) -> Self {
        Self {
            connection,
            system: system.to_vec(),
        }
    }
}

#[cfg(feature = "sqlite")]
#[async_trait]
impl AggregateStore for SqliteAggregates<'_> {
    async fn settings(&mut self) -> Result<Option<SystemSettings>, sqlx::Error> {
        let row = sqlx::query("SELECT timezone,status_interval_seconds FROM systems WHERE id=?")
            .bind(&self.system)
            .fetch_optional(&mut *self.connection)
            .await?;
        Ok(row.map(|row| SystemSettings {
            timezone: row.get("timezone"),
            interval_millis: row
                .get::<i64, _>("status_interval_seconds")
                .saturating_mul(1_000),
        }))
    }

    async fn progress(&mut self) -> Result<Progress, sqlx::Error> {
        let running = sqlx::query(
            "SELECT next_start,range_end,calculated_at FROM aggregation_progress WHERE system_id=?",
        )
        .bind(&self.system)
        .fetch_optional(&mut *self.connection)
        .await?;
        if let Some(row) = running {
            return Ok(Progress::Running(RunningRebuild {
                next_start: row.get("next_start"),
                range_end: row.get("range_end"),
                calculated_at: row.get("calculated_at"),
            }));
        }
        sqlx::query_scalar(
            "SELECT MAX(calculated_at) FROM telemetry_rollups \
             WHERE system_id=? AND scope_kind='system'",
        )
        .bind(&self.system)
        .fetch_one(&mut *self.connection)
        .await
        .map(Progress::Built)
    }

    async fn channels_changed_at(&mut self) -> Result<Option<i64>, sqlx::Error> {
        sqlx::query_scalar("SELECT MAX(updated_at) FROM channel_definitions WHERE system_id=?")
            .bind(&self.system)
            .fetch_one(&mut *self.connection)
            .await
    }

    async fn readings_received_after(
        &mut self,
        received_at: Option<i64>,
    ) -> Result<Option<(i64, i64)>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT MIN(measured_at) AS first,MAX(measured_at) AS last FROM telemetry_hot \
             WHERE system_id=? AND received_at>?",
        )
        .bind(&self.system)
        .bind(received_at.unwrap_or(i64::MIN))
        .fetch_one(&mut *self.connection)
        .await?;
        Ok(pending_range(&row))
    }

    async fn plant_samples(&mut self, start: i64, end: i64) -> Result<Vec<Sample>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT measured_at,generation_power_watts,generation_energy_wh,\
             consumption_energy_wh,grid_import_energy_wh,grid_export_energy_wh,\
             temperature_millidegrees_c,voltage_millivolts,battery_energy_wh,quality_flags \
             FROM telemetry_hot WHERE system_id=? AND measured_at>=? AND measured_at<? \
             ORDER BY measured_at",
        )
        .bind(&self.system)
        .bind(start)
        .bind(end)
        .fetch_all(&mut *self.connection)
        .await?;
        Ok(rows.iter().map(plant_sample).collect())
    }

    async fn metered_readings(
        &mut self,
        start: i64,
        end: i64,
    ) -> Result<Vec<MeteredReading>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT p.id AS string_id,COALESCE(p.inverter_id,t.inverter_id) AS inverter_id,\
             h.measured_at AS measured_at,SUM(v.integer_value) AS power,\
             MAX(h.quality_flags) AS quality_flags \
             FROM telemetry_hot_extended_values v \
             JOIN telemetry_hot h ON h.observation_id=v.observation_id \
             JOIN channel_definitions c ON c.id=v.channel_id \
             LEFT JOIN pv_strings p ON c.target_kind='string' AND p.id=c.target_id \
             LEFT JOIN inverter_trackers t ON c.target_kind='tracker' AND t.id=c.target_id \
             WHERE h.system_id=? AND h.measured_at>=? AND h.measured_at<? \
             AND c.lifecycle='active' AND c.unit='W' AND c.aggregation='mean' \
             AND (p.id IS NOT NULL OR t.id IS NOT NULL) \
             GROUP BY c.target_id,h.measured_at ORDER BY c.target_id,h.measured_at",
        )
        .bind(&self.system)
        .bind(start)
        .bind(end)
        .fetch_all(&mut *self.connection)
        .await?;
        rows.iter()
            .map(|row| {
                Ok(MeteredReading {
                    string_id: row
                        .get::<Option<Vec<u8>>, _>("string_id")
                        .map(|id| blob_uuid(&id))
                        .transpose()?,
                    inverter_id: blob_uuid(&row.get::<Vec<u8>, _>("inverter_id"))?,
                    measured_at: row.get("measured_at"),
                    power_watts: optional(row, "power"),
                    quality_flags: optional(row, "quality_flags").unwrap_or_default(),
                })
            })
            .collect()
    }

    async fn write_rollups(
        &mut self,
        scope: &AggregateScope<'_>,
        rollups: &[(Resolution, Bucket)],
    ) -> Result<(), sqlx::Error> {
        for chunk in rollups.chunks(ROWS_PER_STATEMENT) {
            let mut statement = sqlx::QueryBuilder::new(
                "INSERT INTO telemetry_rollups (system_id,scope_kind,scope_id,resolution,\
                 bucket_start,bucket_end,timezone,generation,source_generation,point_count,\
                 expected_count,generation_energy_sum_wh,consumption_energy_sum_wh,\
                 generation_power_min_watts,generation_power_max_watts,\
                 generation_power_first_watts,generation_power_last_watts,\
                 quality_flags,coverage_basis_points,calculated_at,\
                 grid_import_energy_sum_wh,grid_export_energy_sum_wh,\
                 temperature_min_millidegrees_c,temperature_max_millidegrees_c,\
                 voltage_mean_millivolts,battery_energy_delta_wh) ",
            );
            statement.push_values(chunk, |mut row, (resolution, bucket)| {
                row.push_bind(self.system.clone())
                    .push_bind(scope.kind)
                    .push_bind(scope.id.as_bytes().to_vec())
                    .push_bind(resolution.name())
                    .push_bind(bucket.start)
                    .push_bind(bucket.end)
                    .push_bind(scope.timezone.to_owned())
                    .push("1")
                    .push("1")
                    .push_bind(bucket.points)
                    .push_bind(bucket.expected(scope.interval_millis))
                    .push_bind(bucket.generation_energy_wh)
                    .push_bind(bucket.consumption_energy_wh)
                    .push_bind(bucket.minimum_watts)
                    .push_bind(bucket.maximum_watts)
                    .push_bind(bucket.first_watts)
                    .push_bind(bucket.last_watts)
                    .push_bind(bucket.quality_flags)
                    .push_bind(bucket.coverage(scope.interval_millis))
                    .push_bind(scope.calculated_at)
                    .push_bind(bucket.grid_import_energy_wh)
                    .push_bind(bucket.grid_export_energy_wh)
                    .push_bind(bucket.minimum_temperature)
                    .push_bind(bucket.maximum_temperature)
                    .push_bind(bucket.mean_voltage())
                    .push_bind(bucket.battery_energy_delta());
            });
            statement.push(
                " ON CONFLICT(system_id,scope_kind,scope_id,resolution,bucket_start,generation) ",
            );
            statement.push(REPLACE_ROLLUP);
            statement.build().execute(&mut *self.connection).await?;
        }
        Ok(())
    }

    async fn write_daily_summary(
        &mut self,
        scope: &AggregateScope<'_>,
        local_date: &str,
        bucket: &Bucket,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO system_daily_summaries (system_id,local_date,timezone,generation,\
             generation_energy_wh,consumption_energy_wh,peak_generation_power_watts,\
             coverage_basis_points,quality_flags,calculated_at,\
             grid_import_energy_wh,grid_export_energy_wh) VALUES (?,?,?,1,?,?,?,?,?,?,?,?) \
             ON CONFLICT(system_id,local_date,generation) DO UPDATE SET \
             grid_import_energy_wh=excluded.grid_import_energy_wh,\
             grid_export_energy_wh=excluded.grid_export_energy_wh,\
             generation_energy_wh=excluded.generation_energy_wh,\
             consumption_energy_wh=excluded.consumption_energy_wh,\
             peak_generation_power_watts=excluded.peak_generation_power_watts,\
             coverage_basis_points=excluded.coverage_basis_points,\
             quality_flags=excluded.quality_flags,calculated_at=excluded.calculated_at",
        )
        .bind(&self.system)
        .bind(local_date)
        .bind(scope.timezone)
        .bind(bucket.generation_energy_wh)
        .bind(bucket.consumption_energy_wh)
        .bind(bucket.maximum_watts)
        .bind(bucket.coverage(scope.interval_millis))
        .bind(bucket.quality_flags)
        .bind(scope.calculated_at)
        .bind(bucket.grid_import_energy_wh)
        .bind(bucket.grid_export_energy_wh)
        .execute(&mut *self.connection)
        .await?;
        Ok(())
    }

    async fn continue_later(&mut self, rebuild: RunningRebuild) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO aggregation_progress (system_id,next_start,range_end,calculated_at) \
             VALUES (?,?,?,?) ON CONFLICT(system_id) DO UPDATE SET next_start=excluded.next_start",
        )
        .bind(&self.system)
        .bind(rebuild.next_start)
        .bind(rebuild.range_end)
        .bind(rebuild.calculated_at)
        .execute(&mut *self.connection)
        .await?;
        Ok(())
    }

    async fn complete(&mut self, calculated_at: i64) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM aggregation_progress WHERE system_id=?")
            .bind(&self.system)
            .execute(&mut *self.connection)
            .await?;
        let totals = sqlx::query(
            "SELECT SUM(generation_energy_wh) AS generation,\
             SUM(consumption_energy_wh) AS consumption,\
             SUM(grid_import_energy_wh) AS grid_import,SUM(grid_export_energy_wh) AS grid_export,\
             AVG(coverage_basis_points) AS coverage FROM system_daily_summaries WHERE system_id=?",
        )
        .bind(&self.system)
        .fetch_one(&mut *self.connection)
        .await?;
        let observed = sqlx::query(
            "SELECT MIN(measured_at) AS first,MAX(measured_at) AS last,\
             MAX(generation_power_watts) AS peak FROM telemetry_hot WHERE system_id=?",
        )
        .bind(&self.system)
        .fetch_one(&mut *self.connection)
        .await?;
        let coverage = totals
            .try_get::<f64, _>("coverage")
            .ok()
            .map_or(0, |value| {
                #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
                let rounded = value.round() as i64;
                i32::try_from(rounded).unwrap_or(10_000).clamp(0, 10_000)
            });
        sqlx::query(
            "INSERT INTO system_lifetime_summaries (system_id,generation,first_observation_at,\
             last_observation_at,generation_energy_wh,consumption_energy_wh,\
             peak_generation_power_watts,coverage_basis_points,calculated_at,\
             grid_import_energy_wh,grid_export_energy_wh) \
             VALUES (?,1,?,?,?,?,?,?,?,?,?) ON CONFLICT(system_id) DO UPDATE SET \
             grid_import_energy_wh=excluded.grid_import_energy_wh,\
             grid_export_energy_wh=excluded.grid_export_energy_wh,\
             first_observation_at=excluded.first_observation_at,\
             last_observation_at=excluded.last_observation_at,\
             generation_energy_wh=excluded.generation_energy_wh,\
             consumption_energy_wh=excluded.consumption_energy_wh,\
             peak_generation_power_watts=excluded.peak_generation_power_watts,\
             coverage_basis_points=excluded.coverage_basis_points,\
             calculated_at=excluded.calculated_at",
        )
        .bind(&self.system)
        .bind(optional(&observed, "first"))
        .bind(optional(&observed, "last"))
        .bind(optional(&totals, "generation"))
        .bind(optional(&totals, "consumption"))
        .bind(optional(&observed, "peak"))
        .bind(coverage)
        .bind(calculated_at)
        .bind(optional(&totals, "grid_import"))
        .bind(optional(&totals, "grid_export"))
        .execute(&mut *self.connection)
        .await?;
        Ok(())
    }
}

/// What replaces the aggregate already stored for a bucket.
const REPLACE_ROLLUP: &str = "DO UPDATE SET \
     bucket_end=excluded.bucket_end,point_count=excluded.point_count,\
     expected_count=excluded.expected_count,\
     generation_energy_sum_wh=excluded.generation_energy_sum_wh,\
     consumption_energy_sum_wh=excluded.consumption_energy_sum_wh,\
     generation_power_min_watts=excluded.generation_power_min_watts,\
     generation_power_max_watts=excluded.generation_power_max_watts,\
     generation_power_first_watts=excluded.generation_power_first_watts,\
     generation_power_last_watts=excluded.generation_power_last_watts,\
     quality_flags=excluded.quality_flags,\
     coverage_basis_points=excluded.coverage_basis_points,\
     calculated_at=excluded.calculated_at,\
     grid_import_energy_sum_wh=excluded.grid_import_energy_sum_wh,\
     grid_export_energy_sum_wh=excluded.grid_export_energy_sum_wh,\
     temperature_min_millidegrees_c=excluded.temperature_min_millidegrees_c,\
     temperature_max_millidegrees_c=excluded.temperature_max_millidegrees_c,\
     voltage_mean_millivolts=excluded.voltage_mean_millivolts,\
     battery_energy_delta_wh=excluded.battery_energy_delta_wh";

/// Reads an identifier stored as 16 bytes.
#[cfg(feature = "sqlite")]
fn blob_uuid(bytes: &[u8]) -> Result<Uuid, sqlx::Error> {
    Uuid::from_slice(bytes).map_err(|error| sqlx::Error::Decode(Box::new(error)))
}

/// A system's readings and aggregates in the shared `PostgreSQL` database.
#[cfg(feature = "postgres")]
pub(crate) struct PostgresAggregates<'c> {
    connection: &'c mut sqlx::PgConnection,
    account_id: Uuid,
    system_id: Uuid,
}

#[cfg(feature = "postgres")]
impl<'c> PostgresAggregates<'c> {
    /// Uses a connection to the database for one system of an account.
    pub(crate) const fn new(
        connection: &'c mut sqlx::PgConnection,
        account_id: Uuid,
        system_id: Uuid,
    ) -> Self {
        Self {
            connection,
            account_id,
            system_id,
        }
    }

    /// Creates the monthly partitions for aggregates that start in
    /// `[start, end)` where they are missing.
    pub(crate) async fn prepare_partitions(
        &mut self,
        start: i64,
        end: i64,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "SELECT telemetry.ensure_monthly_partitions('telemetry.rollups'::REGCLASS,\
             'rollups',to_timestamp($1::DOUBLE PRECISION/1000),\
             to_timestamp($2::DOUBLE PRECISION/1000))",
        )
        .bind(start)
        .bind(end)
        .execute(&mut *self.connection)
        .await?;
        Ok(())
    }
}

#[cfg(feature = "postgres")]
#[async_trait]
impl AggregateStore for PostgresAggregates<'_> {
    async fn settings(&mut self) -> Result<Option<SystemSettings>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT timezone,status_interval_seconds::BIGINT AS status_interval_seconds \
             FROM account_data.systems WHERE account_id=$1 AND id=$2",
        )
        .bind(self.account_id)
        .bind(self.system_id)
        .fetch_optional(&mut *self.connection)
        .await?;
        Ok(row.map(|row| SystemSettings {
            timezone: row.get("timezone"),
            interval_millis: row
                .get::<i64, _>("status_interval_seconds")
                .saturating_mul(1_000),
        }))
    }

    async fn progress(&mut self) -> Result<Progress, sqlx::Error> {
        let row = sqlx::query(
            "SELECT next_start,range_end,calculated_at FROM telemetry.aggregation_progress \
             WHERE account_id=$1 AND system_id=$2",
        )
        .bind(self.account_id)
        .bind(self.system_id)
        .fetch_optional(&mut *self.connection)
        .await?;
        Ok(row.map_or(Progress::Built(None), |row| {
            let calculated_at = row.get("calculated_at");
            optional(&row, "next_start")
                .zip(optional(&row, "range_end"))
                .map_or(
                    Progress::Built(Some(calculated_at)),
                    |(next_start, range_end)| {
                        Progress::Running(RunningRebuild {
                            next_start,
                            range_end,
                            calculated_at,
                        })
                    },
                )
        }))
    }

    async fn channels_changed_at(&mut self) -> Result<Option<i64>, sqlx::Error> {
        sqlx::query_scalar(
            "SELECT MAX(updated_at) FROM account_data.channel_definitions \
             WHERE account_id=$1 AND system_id=$2",
        )
        .bind(self.account_id)
        .bind(self.system_id)
        .fetch_one(&mut *self.connection)
        .await
    }

    async fn readings_received_after(
        &mut self,
        received_at: Option<i64>,
    ) -> Result<Option<(i64, i64)>, sqlx::Error> {
        let row = sqlx::query(
            "SELECT MIN(measured_at) AS first,MAX(measured_at) AS last \
             FROM telemetry.hot_observations \
             WHERE account_id=$1 AND system_id=$2 AND received_at>$3",
        )
        .bind(self.account_id)
        .bind(self.system_id)
        .bind(received_at.unwrap_or(i64::MIN))
        .fetch_one(&mut *self.connection)
        .await?;
        Ok(pending_range(&row))
    }

    async fn plant_samples(&mut self, start: i64, end: i64) -> Result<Vec<Sample>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT measured_at,generation_power_watts,generation_energy_wh,\
             consumption_energy_wh,grid_import_energy_wh,grid_export_energy_wh,\
             temperature_millidegrees_c,voltage_millivolts,battery_energy_wh,\
             quality_flags::BIGINT AS quality_flags FROM telemetry.hot_observations \
             WHERE account_id=$1 AND system_id=$2 AND measured_at>=$3 AND measured_at<$4 \
             ORDER BY measured_at",
        )
        .bind(self.account_id)
        .bind(self.system_id)
        .bind(start)
        .bind(end)
        .fetch_all(&mut *self.connection)
        .await?;
        Ok(rows.iter().map(plant_sample).collect())
    }

    async fn metered_readings(
        &mut self,
        start: i64,
        end: i64,
    ) -> Result<Vec<MeteredReading>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT p.id AS string_id,COALESCE(p.inverter_id,t.inverter_id) AS inverter_id,\
             v.measured_at,SUM(v.integer_value)::BIGINT AS power,\
             MAX(h.quality_flags)::BIGINT AS quality_flags \
             FROM account_data.channel_definitions c \
             JOIN telemetry.hot_extended_values v \
               ON v.account_id=c.account_id AND v.channel_id=c.id \
             JOIN telemetry.hot_observations h ON h.account_id=v.account_id \
               AND h.observation_id=v.observation_id AND h.measured_at=v.measured_at \
             LEFT JOIN account_data.pv_strings p ON c.target_kind='string' \
               AND p.account_id=c.account_id AND p.id=c.target_id \
             LEFT JOIN account_data.inverter_trackers t ON c.target_kind='tracker' \
               AND t.account_id=c.account_id AND t.id=c.target_id \
             WHERE c.account_id=$1 AND c.system_id=$2 \
             AND v.measured_at>=$3 AND v.measured_at<$4 \
             AND h.measured_at>=$3 AND h.measured_at<$4 \
             AND c.lifecycle='active' AND c.unit='W' AND c.aggregation='mean' \
             AND (p.id IS NOT NULL OR t.id IS NOT NULL) \
             GROUP BY c.target_id,p.id,COALESCE(p.inverter_id,t.inverter_id),v.measured_at \
             ORDER BY c.target_id,v.measured_at",
        )
        .bind(self.account_id)
        .bind(self.system_id)
        .bind(start)
        .bind(end)
        .fetch_all(&mut *self.connection)
        .await?;
        Ok(rows
            .iter()
            .map(|row| MeteredReading {
                string_id: row.get("string_id"),
                inverter_id: row.get("inverter_id"),
                measured_at: row.get("measured_at"),
                power_watts: optional(row, "power"),
                quality_flags: optional(row, "quality_flags").unwrap_or_default(),
            })
            .collect())
    }

    async fn write_rollups(
        &mut self,
        scope: &AggregateScope<'_>,
        rollups: &[(Resolution, Bucket)],
    ) -> Result<(), sqlx::Error> {
        for chunk in rollups.chunks(ROWS_PER_STATEMENT) {
            let mut statement = sqlx::QueryBuilder::new(
                "INSERT INTO telemetry.rollups (account_id,system_id,scope_kind,scope_id,\
                 resolution,bucket_start,bucket_end,timezone,point_count,\
                 expected_count,generation_energy_sum_wh,consumption_energy_sum_wh,\
                 generation_power_min_watts,generation_power_max_watts,\
                 generation_power_first_watts,generation_power_last_watts,\
                 quality_flags,coverage_basis_points,calculated_at,\
                 grid_import_energy_sum_wh,grid_export_energy_sum_wh,\
                 temperature_min_millidegrees_c,temperature_max_millidegrees_c,\
                 voltage_mean_millivolts,battery_energy_delta_wh) ",
            );
            statement.push_values(chunk, |mut row, (resolution, bucket)| {
                row.push_bind(self.account_id)
                    .push_bind(self.system_id)
                    .push_bind(scope.kind)
                    .push_bind(scope.id)
                    .push_bind(resolution.name())
                    .push_bind(bucket.start)
                    .push_bind(bucket.end)
                    .push_bind(scope.timezone.to_owned())
                    .push_bind(bucket.points)
                    .push_bind(bucket.expected(scope.interval_millis))
                    .push_bind(bucket.generation_energy_wh)
                    .push_bind(bucket.consumption_energy_wh)
                    .push_bind(bucket.minimum_watts)
                    .push_bind(bucket.maximum_watts)
                    .push_bind(bucket.first_watts)
                    .push_bind(bucket.last_watts)
                    .push_bind(bucket.quality_flags)
                    .push_bind(bucket.coverage(scope.interval_millis))
                    .push_bind(scope.calculated_at)
                    .push_bind(bucket.grid_import_energy_wh)
                    .push_bind(bucket.grid_export_energy_wh)
                    .push_bind(bucket.minimum_temperature)
                    .push_bind(bucket.maximum_temperature)
                    .push_bind(bucket.mean_voltage())
                    .push_bind(bucket.battery_energy_delta());
            });
            statement.push(
                " ON CONFLICT(account_id,system_id,scope_kind,scope_id,resolution,bucket_start,\
                 generation) ",
            );
            statement.push(REPLACE_ROLLUP);
            statement.build().execute(&mut *self.connection).await?;
        }
        Ok(())
    }

    async fn write_daily_summary(
        &mut self,
        scope: &AggregateScope<'_>,
        local_date: &str,
        bucket: &Bucket,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO telemetry.daily_summaries (account_id,system_id,local_date,timezone,\
             generation_energy_wh,consumption_energy_wh,peak_generation_power_watts,\
             coverage_basis_points,quality_flags,calculated_at,\
             grid_import_energy_wh,grid_export_energy_wh) \
             VALUES ($1,$2,$3::DATE,$4,$5,$6,$7,$8,$9,$10,$11,$12) \
             ON CONFLICT(account_id,system_id,local_date,generation) DO UPDATE SET \
             grid_import_energy_wh=excluded.grid_import_energy_wh,\
             grid_export_energy_wh=excluded.grid_export_energy_wh,\
             generation_energy_wh=excluded.generation_energy_wh,\
             consumption_energy_wh=excluded.consumption_energy_wh,\
             peak_generation_power_watts=excluded.peak_generation_power_watts,\
             coverage_basis_points=excluded.coverage_basis_points,\
             quality_flags=excluded.quality_flags,calculated_at=excluded.calculated_at",
        )
        .bind(self.account_id)
        .bind(self.system_id)
        .bind(local_date)
        .bind(scope.timezone)
        .bind(bucket.generation_energy_wh)
        .bind(bucket.consumption_energy_wh)
        .bind(bucket.maximum_watts)
        .bind(bucket.coverage(scope.interval_millis))
        .bind(bucket.quality_flags)
        .bind(scope.calculated_at)
        .bind(bucket.grid_import_energy_wh)
        .bind(bucket.grid_export_energy_wh)
        .execute(&mut *self.connection)
        .await?;
        Ok(())
    }

    async fn continue_later(&mut self, rebuild: RunningRebuild) -> Result<(), sqlx::Error> {
        self.save_progress(
            rebuild.calculated_at,
            Some(rebuild.next_start),
            Some(rebuild.range_end),
        )
        .await
    }

    async fn complete(&mut self, calculated_at: i64) -> Result<(), sqlx::Error> {
        // The daily summaries already hold the highest power of each day, and
        // an index leads to the first and the last reading, so the history is
        // not read again whenever a reading arrives. The rollups hold the peak
        // too, but asking them without a time range locks every partition.
        sqlx::query(
            "INSERT INTO telemetry.lifetime_summaries (account_id,system_id,\
             first_observation_at,last_observation_at,generation_energy_wh,\
             consumption_energy_wh,grid_import_energy_wh,grid_export_energy_wh,\
             peak_generation_power_watts,coverage_basis_points,calculated_at) \
             SELECT $1,$2,\
             (SELECT MIN(measured_at) FROM telemetry.hot_observations \
              WHERE account_id=$1 AND system_id=$2),\
             (SELECT MAX(measured_at) FROM telemetry.hot_observations \
              WHERE account_id=$1 AND system_id=$2),\
             SUM(generation_energy_wh)::BIGINT,SUM(consumption_energy_wh)::BIGINT,\
             SUM(grid_import_energy_wh)::BIGINT,SUM(grid_export_energy_wh)::BIGINT,\
             MAX(peak_generation_power_watts),\
             COALESCE(ROUND(AVG(coverage_basis_points)),0)::INTEGER,$3 \
             FROM telemetry.daily_summaries WHERE account_id=$1 AND system_id=$2 \
             ON CONFLICT(account_id,system_id) DO UPDATE SET \
             first_observation_at=excluded.first_observation_at,\
             last_observation_at=excluded.last_observation_at,\
             generation_energy_wh=excluded.generation_energy_wh,\
             consumption_energy_wh=excluded.consumption_energy_wh,\
             grid_import_energy_wh=excluded.grid_import_energy_wh,\
             grid_export_energy_wh=excluded.grid_export_energy_wh,\
             peak_generation_power_watts=excluded.peak_generation_power_watts,\
             coverage_basis_points=excluded.coverage_basis_points,\
             calculated_at=excluded.calculated_at",
        )
        .bind(self.account_id)
        .bind(self.system_id)
        .bind(calculated_at)
        .execute(&mut *self.connection)
        .await?;
        self.save_progress(calculated_at, None, None).await
    }
}

#[cfg(feature = "postgres")]
impl PostgresAggregates<'_> {
    /// Records how far the aggregates are built and where a rebuild goes on.
    async fn save_progress(
        &mut self,
        calculated_at: i64,
        next_start: Option<i64>,
        range_end: Option<i64>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO telemetry.aggregation_progress \
             (account_id,system_id,calculated_at,next_start,range_end) VALUES ($1,$2,$3,$4,$5) \
             ON CONFLICT(account_id,system_id) DO UPDATE SET \
             calculated_at=excluded.calculated_at,next_start=excluded.next_start,\
             range_end=excluded.range_end",
        )
        .bind(self.account_id)
        .bind(self.system_id)
        .bind(calculated_at)
        .bind(next_start)
        .bind(range_end)
        .execute(&mut *self.connection)
        .await?;
        Ok(())
    }
}
