//! Incremental rebuild of telemetry rollups and calendar summaries.
//!
//! Ingestion writes hot observations only. This cycle turns them into the
//! aggregates that the reporting and analytics endpoints read.
//!
//! Work is discovered without a queue: for every system, observations received
//! after the newest rollup's `calculated_at` mark the measured range that needs
//! rebuilding. Buckets are resolved in the system's own timezone, so daily,
//! monthly, and yearly windows follow the local calendar across DST changes.

use std::collections::BTreeMap;

use chrono::{DateTime, Datelike as _, NaiveDate, TimeZone as _, Timelike as _, Utc};
use chrono_tz::Tz;
use pvlog_domain::SystemId;
use pvlog_storage::{DatabaseTarget, ManagementRepository};
use sqlx::Connection as _;
use thiserror::Error;
use uuid::Uuid;

#[cfg(feature = "postgres")]
use crate::aggregate_store::PostgresAggregates;
#[cfg(feature = "sqlite")]
use crate::aggregate_store::SqliteAggregates;
use crate::aggregate_store::{AggregateScope, AggregateStore, Progress, RunningRebuild};

/// Stored resolutions. Quarter-hours hold barely fewer rows than the readings
/// at the usual cadence of a few minutes, so [`quarter_hours`] works them out
/// from the readings whenever they are read.
const RESOLUTIONS: [Resolution; 4] = [
    Resolution::Hour,
    Resolution::Day,
    Resolution::Month,
    Resolution::Year,
];

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum Resolution {
    FifteenMinutes,
    Hour,
    Day,
    Month,
    Year,
}

impl Resolution {
    /// Returns the stored name of the resolution.
    pub(crate) const fn name(self) -> &'static str {
        match self {
            Self::FifteenMinutes => "fifteen_minute",
            Self::Hour => "hour",
            Self::Day => "day",
            Self::Month => "month",
            Self::Year => "year",
        }
    }
}

/// One accepted observation reduced to the columns aggregates need.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Sample {
    pub(crate) measured_at: i64,
    pub(crate) generation_power_watts: Option<i64>,
    pub(crate) generation_energy_wh: Option<i64>,
    pub(crate) consumption_energy_wh: Option<i64>,
    pub(crate) grid_import_energy_wh: Option<i64>,
    pub(crate) grid_export_energy_wh: Option<i64>,
    pub(crate) temperature_millidegrees_c: Option<i64>,
    pub(crate) voltage_millivolts: Option<i64>,
    /// Energy the battery held when the sample was taken.
    pub(crate) battery_energy_wh: Option<i64>,
    pub(crate) quality_flags: i64,
}

/// Accumulated state for one local-calendar bucket.
#[derive(Clone, Debug, Default)]
pub(crate) struct Bucket {
    pub(crate) start: i64,
    pub(crate) end: i64,
    pub(crate) generation_energy_wh: i64,
    /// Consumption and grid sums stay absent until a sample reports them: a
    /// system without a meter consumed and imported an unknown amount, not zero.
    pub(crate) consumption_energy_wh: Option<i64>,
    pub(crate) grid_import_energy_wh: Option<i64>,
    pub(crate) grid_export_energy_wh: Option<i64>,
    pub(crate) minimum_temperature: Option<i64>,
    pub(crate) maximum_temperature: Option<i64>,
    pub(crate) voltage_sum: i64,
    pub(crate) voltage_points: i64,
    /// Stored battery energy at the first and the last sample that reported it.
    pub(crate) first_battery_energy_wh: Option<i64>,
    pub(crate) last_battery_energy_wh: Option<i64>,
    pub(crate) minimum_watts: Option<i64>,
    pub(crate) maximum_watts: Option<i64>,
    pub(crate) first_watts: Option<i64>,
    pub(crate) last_watts: Option<i64>,
    pub(crate) points: i64,
    pub(crate) quality_flags: i64,
}

impl Bucket {
    /// Folds one sample into the bucket's energy sums, quality flags and power extremes.
    fn accept(&mut self, sample: Sample) {
        self.points += 1;
        self.generation_energy_wh += sample.generation_energy_wh.unwrap_or_default();
        self.quality_flags |= sample.quality_flags;
        add(
            &mut self.consumption_energy_wh,
            sample.consumption_energy_wh,
        );
        add(
            &mut self.grid_import_energy_wh,
            sample.grid_import_energy_wh,
        );
        add(
            &mut self.grid_export_energy_wh,
            sample.grid_export_energy_wh,
        );
        if let Some(temperature) = sample.temperature_millidegrees_c {
            self.minimum_temperature = Some(
                self.minimum_temperature
                    .map_or(temperature, |value| value.min(temperature)),
            );
            self.maximum_temperature = Some(
                self.maximum_temperature
                    .map_or(temperature, |value| value.max(temperature)),
            );
        }
        if let Some(voltage) = sample.voltage_millivolts {
            self.voltage_sum += voltage;
            self.voltage_points += 1;
        }
        if let Some(stored) = sample.battery_energy_wh {
            self.first_battery_energy_wh = self.first_battery_energy_wh.or(Some(stored));
            self.last_battery_energy_wh = Some(stored);
        }
        if let Some(watts) = sample.generation_power_watts {
            self.minimum_watts = Some(self.minimum_watts.map_or(watts, |value| value.min(watts)));
            self.maximum_watts = Some(self.maximum_watts.map_or(watts, |value| value.max(watts)));
            self.first_watts = self.first_watts.or(Some(watts));
            self.last_watts = Some(watts);
        }
    }

    /// Folds a bucket of the same window that follows this one in time into
    /// it, as if its samples had been accepted here.
    fn merge(&mut self, later: &Self) {
        self.points += later.points;
        self.generation_energy_wh += later.generation_energy_wh;
        self.quality_flags |= later.quality_flags;
        add(&mut self.consumption_energy_wh, later.consumption_energy_wh);
        add(&mut self.grid_import_energy_wh, later.grid_import_energy_wh);
        add(&mut self.grid_export_energy_wh, later.grid_export_energy_wh);
        self.minimum_temperature = extreme(
            self.minimum_temperature,
            later.minimum_temperature,
            i64::min,
        );
        self.maximum_temperature = extreme(
            self.maximum_temperature,
            later.maximum_temperature,
            i64::max,
        );
        self.voltage_sum += later.voltage_sum;
        self.voltage_points += later.voltage_points;
        self.first_battery_energy_wh = self
            .first_battery_energy_wh
            .or(later.first_battery_energy_wh);
        self.last_battery_energy_wh = later.last_battery_energy_wh.or(self.last_battery_energy_wh);
        self.minimum_watts = extreme(self.minimum_watts, later.minimum_watts, i64::min);
        self.maximum_watts = extreme(self.maximum_watts, later.maximum_watts, i64::max);
        self.first_watts = self.first_watts.or(later.first_watts);
        self.last_watts = later.last_watts.or(self.last_watts);
    }

    /// Change of the energy the battery holds across the bucket: positive when
    /// it was charged. Absent when no sample reported the stored energy.
    pub(crate) fn battery_energy_delta(&self) -> Option<i64> {
        Some(self.last_battery_energy_wh? - self.first_battery_energy_wh?)
    }

    /// Mean of the reported voltages, absent when none was reported.
    pub(crate) fn mean_voltage(&self) -> Option<i64> {
        (self.voltage_points > 0).then(|| self.voltage_sum / self.voltage_points)
    }

    /// Expected sample count for the bucket at the system's reporting cadence.
    pub(crate) fn expected(&self, interval_millis: i64) -> i64 {
        ((self.end - self.start) / interval_millis.max(1)).max(self.points)
    }

    /// Returns the share of expected samples actually received in basis points, clamped to 0..=10000.
    pub(crate) fn coverage(&self, interval_millis: i64) -> i32 {
        let expected = self.expected(interval_millis);
        if expected <= 0 {
            return 0;
        }
        i32::try_from((self.points * 10_000) / expected)
            .unwrap_or(10_000)
            .clamp(0, 10_000)
    }
}

/// The smaller or larger of two values that may each be absent.
fn extreme(left: Option<i64>, right: Option<i64>, pick: fn(i64, i64) -> i64) -> Option<i64> {
    match (left, right) {
        (Some(left), Some(right)) => Some(pick(left, right)),
        (value, None) | (None, value) => value,
    }
}

/// Adds a reported value to a sum that is absent until something is reported.
fn add(sum: &mut Option<i64>, value: Option<i64>) {
    if let Some(value) = value {
        *sum = Some(sum.unwrap_or_default() + value);
    }
}

/// Rebuilds every system's stale aggregates once.
///
/// # Errors
///
/// Returns an error when management routing or account storage is unavailable.
pub async fn run_cycle(
    target: &DatabaseTarget,
    management: &dyn ManagementRepository,
) -> Result<AggregationReport, AggregationError> {
    let mut report = plant_cycle(target, management).await?;
    report.channel_rollups_written =
        crate::channel_aggregation::run_cycle(target, management).await?;
    Ok(report)
}

/// Rebuilds the plant-wide, inverter and string aggregates of every system once.
async fn plant_cycle(
    target: &DatabaseTarget,
    management: &dyn ManagementRepository,
) -> Result<AggregationReport, AggregationError> {
    let mut report = AggregationReport::default();
    let systems = management
        .registered_systems()
        .await
        .map_err(|_| AggregationError::Unavailable)?;
    match target {
        DatabaseTarget::Sqlite {
            management_path,
            systems_dir,
        } => {
            #[cfg(feature = "sqlite")]
            {
                let router = pvlog_storage::SqliteSystemPoolRouter::shared(
                    management_path.clone(),
                    systems_dir.clone(),
                )
                .map_err(|_| AggregationError::Unavailable)?;
                for system in systems {
                    // A system whose database is not routable is left for a
                    // later cycle; it must not hold back the other systems.
                    let Ok(database) = router.route(system.system_id).await else {
                        continue;
                    };
                    report.merge(rebuild_sqlite(&database, system.system_id).await?);
                }
            }
            #[cfg(not(feature = "sqlite"))]
            let _ = (management_path, systems_dir, systems);
        }
        DatabaseTarget::Postgres { url } => {
            #[cfg(feature = "postgres")]
            for system in systems {
                report.merge(rebuild_postgres(url, system.account_id, system.system_id).await?);
            }
            #[cfg(not(feature = "postgres"))]
            let _ = (url, systems);
        }
    }
    Ok(report)
}

/// Counts produced by one aggregation cycle.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct AggregationReport {
    pub systems_rebuilt: u64,
    pub rollups_written: u64,
    pub daily_summaries_written: u64,
    /// Aggregates of bound measurement channels written.
    pub channel_rollups_written: u64,
}

impl AggregationReport {
    /// Adds another report's counters to this one.
    fn merge(&mut self, other: Self) {
        self.systems_rebuilt += other.systems_rebuilt;
        self.rollups_written += other.rollups_written;
        self.daily_summaries_written += other.daily_summaries_written;
    }
}

/// Rebuilds the next local year of a system in its `SQLite` database.
#[cfg(feature = "sqlite")]
async fn rebuild_sqlite(
    database: &pvlog_storage::RoutedSqliteSystem,
    system_id: SystemId,
) -> Result<AggregationReport, AggregationError> {
    let system = system_id.as_uuid();
    let mut connection = database
        .acquire()
        .await
        .map_err(|_| AggregationError::Unavailable)?;
    let mut store = SqliteAggregates::new(&mut connection, system.as_bytes());
    let Some(rebuild) = next_rebuild(&mut store).await? else {
        return Ok(AggregationReport::default());
    };
    let mut transaction = connection.begin().await?;
    let mut store = SqliteAggregates::new(&mut transaction, system.as_bytes());
    let report = rebuild_year(&mut store, system, &rebuild).await?;
    transaction.commit().await?;
    Ok(report)
}

/// Rebuilds the next local year of a system in the `PostgreSQL` database.
#[cfg(feature = "postgres")]
async fn rebuild_postgres(
    url: &str,
    account_id: pvlog_domain::AccountId,
    system_id: SystemId,
) -> Result<AggregationReport, AggregationError> {
    let (account, system) = (account_id.as_uuid(), system_id.as_uuid());
    let mut connection = pvlog_storage::postgres_connection(url).await?;
    let mut store = PostgresAggregates::new(&mut connection, account, system);
    let Some(rebuild) = next_rebuild(&mut store).await? else {
        return Ok(AggregationReport::default());
    };
    // Outside the transaction: creating a partition locks the whole table.
    store
        .prepare_partitions(rebuild.run.next_start, rebuild.year_end)
        .await?;
    let mut transaction = connection.begin().await?;
    let mut store = PostgresAggregates::new(&mut transaction, account, system);
    let report = rebuild_year(&mut store, system, &rebuild).await?;
    transaction.commit().await?;
    Ok(report)
}

/// One local year of a system's aggregates that is due.
struct Rebuild {
    timezone: String,
    zone: Tz,
    interval_millis: i64,
    run: RunningRebuild,
    /// End of the local year this cycle rebuilds.
    year_end: i64,
    /// Local days that received readings, as `[start, end)`. Outside them the
    /// hour and day aggregates are already current; their readings are still
    /// read for the month and year they belong to.
    touched: (i64, i64),
}

/// Continues the running rebuild of a system, or starts one for the local
/// years touched by readings received since the last rebuild, or by every
/// reading after a channel binding changed. `None` when nothing is pending.
async fn next_rebuild(store: &mut dyn AggregateStore) -> Result<Option<Rebuild>, AggregationError> {
    let Some(settings) = store.settings().await? else {
        return Ok(None);
    };
    let zone: Tz = settings
        .timezone
        .parse()
        .map_err(|_| AggregationError::Timezone)?;
    let (run, touched) = match store.progress().await? {
        Progress::Running(run) => (run, (run.next_start, run.range_end)),
        Progress::Built(built) => {
            // A binding changed after the last rebuild re-attributes history,
            // so every retained observation is pending again, not only the
            // newly received ones.
            let changed = store.channels_changed_at().await?;
            let current = built.filter(|built| changed.is_none_or(|changed| changed <= *built));
            let Some((first, last)) = store.readings_received_after(current).await? else {
                return Ok(None);
            };
            // Yearly buckets are the coarsest, so whole local years cover every
            // finer bucket the touched observations belong to.
            let (_, first_day, _) = window(zone, Resolution::Day, local_time(zone, first)?)?;
            let (_, _, last_day_end) = window(zone, Resolution::Day, local_time(zone, last)?)?;
            let run = RunningRebuild {
                next_start: year_start(zone, first)?,
                range_end: next_year_start(zone, last)?,
                calculated_at: Utc::now().timestamp_millis(),
            };
            (run, (first_day, last_day_end))
        }
    };
    Ok(Some(Rebuild {
        timezone: settings.timezone,
        zone,
        interval_millis: settings.interval_millis,
        run,
        year_end: next_year_start(zone, run.next_start)?.min(run.range_end),
        touched,
    }))
}

/// Rebuilds the rollups and daily summaries of one system for one local year
/// and records where the next cycle continues.
///
/// Each year is one transaction: a rebuild of years of history neither holds
/// everything in memory nor writes it in one go. Within the year the readings
/// are read one local day at a time; the months and the year grow from the
/// days and are written at the end.
async fn rebuild_year(
    store: &mut dyn AggregateStore,
    system: Uuid,
    rebuild: &Rebuild,
) -> Result<AggregationReport, AggregationError> {
    let Rebuild {
        zone,
        interval_millis,
        run,
        year_end,
        touched,
        ..
    } = *rebuild;
    let scope = |kind: &'static str, id: Uuid| AggregateScope {
        kind,
        id,
        timezone: &rebuild.timezone,
        interval_millis,
        calculated_at: run.calculated_at,
    };
    let mut report = AggregationReport::default();
    let mut coarse: BTreeMap<(&'static str, Uuid), CoarseBuckets> = BTreeMap::new();
    let mut day_from = run.next_start;
    while day_from < year_end {
        let (_, _, day_end) = window(zone, Resolution::Day, local_time(zone, day_from)?)?;
        let day_to = day_end.min(year_end);
        let received = day_to > touched.0 && day_from < touched.1;
        let samples = store.plant_samples(day_from, day_to).await?;
        if !samples.is_empty() {
            report.systems_rebuilt = 1;
            // The system bucket keeps using the plant-wide columns; per-string
            // buckets come from the channels bound to each string, and an
            // inverter is the sum of the strings beneath it.
            let scopes = metered_scopes(store, day_from, day_to, interval_millis).await?;
            for (kind, id, samples) in std::iter::once(("system", system, samples)).chain(scopes) {
                let written = write_aggregates(
                    store,
                    zone,
                    &scope(kind, id),
                    &samples,
                    coarse.entry((kind, id)).or_default(),
                    received,
                )
                .await?;
                report.merge(written);
            }
        }
        day_from = day_to;
    }
    for ((kind, id), buckets) in coarse {
        let rollups: Vec<(Resolution, Bucket)> = buckets.0.into_values().collect();
        store.write_rollups(&scope(kind, id), &rollups).await?;
        report.rollups_written += u64::try_from(rollups.len()).unwrap_or(u64::MAX);
    }
    if year_end < run.range_end {
        store
            .continue_later(RunningRebuild {
                next_start: year_end,
                ..run
            })
            .await?;
    } else {
        store.complete(run.calculated_at).await?;
    }
    Ok(report)
}

/// One quarter-hour of a scope, worked out from the stored readings.
#[derive(Clone, Copy, Debug)]
pub struct QuarterHour {
    pub start: i64,
    pub end: i64,
    pub generation_energy_wh: i64,
    pub consumption_energy_wh: Option<i64>,
    pub grid_import_energy_wh: Option<i64>,
    pub grid_export_energy_wh: Option<i64>,
    pub battery_energy_delta_wh: Option<i64>,
    pub maximum_temperature: Option<i64>,
    pub maximum_watts: Option<i64>,
    pub last_watts: Option<i64>,
    pub quality_flags: i64,
    pub coverage_basis_points: i32,
}

/// Works out the quarter-hours of one scope that start in `[from, to)`, oldest
/// first, from the readings in a system's `SQLite` database.
///
/// # Errors
///
/// Returns an error when the readings or the system's timezone cannot be read.
#[cfg(feature = "sqlite")]
pub async fn quarter_hours(
    connection: &mut sqlx::SqliteConnection,
    system: &[u8],
    scope_kind: &str,
    scope_id: &[u8],
    from: i64,
    to: i64,
) -> Result<Vec<QuarterHour>, AggregationError> {
    let scope_id = Uuid::from_slice(scope_id).map_err(|_| AggregationError::Unavailable)?;
    let mut store = SqliteAggregates::new(connection, system);
    scope_quarter_hours(&mut store, scope_kind, scope_id, from, to).await
}

/// Works out the quarter-hours of one scope that start in `[from, to)`, oldest
/// first, from the readings in the `PostgreSQL` database.
///
/// # Errors
///
/// Returns an error when the readings or the system's timezone cannot be read.
#[cfg(feature = "postgres")]
pub async fn postgres_quarter_hours(
    connection: &mut sqlx::PgConnection,
    account_id: pvlog_domain::AccountId,
    system_id: SystemId,
    scope_kind: &str,
    scope_id: Uuid,
    from: i64,
    to: i64,
) -> Result<Vec<QuarterHour>, AggregationError> {
    let mut store = PostgresAggregates::new(connection, account_id.as_uuid(), system_id.as_uuid());
    scope_quarter_hours(&mut store, scope_kind, scope_id, from, to).await
}

/// Works out the quarter-hours of one scope that start in `[from, to)`,
/// oldest first, from the same readings and in the same way as the stored
/// rollups of the other resolutions.
async fn scope_quarter_hours(
    store: &mut dyn AggregateStore,
    scope_kind: &str,
    scope_id: Uuid,
    from: i64,
    to: i64,
) -> Result<Vec<QuarterHour>, AggregationError> {
    if to <= from {
        return Ok(Vec::new());
    }
    let Some(settings) = store.settings().await? else {
        return Ok(Vec::new());
    };
    let zone: Tz = settings
        .timezone
        .parse()
        .map_err(|_| AggregationError::Timezone)?;
    let interval_millis = settings.interval_millis;
    // The last quarter-hour that starts in the range is read whole.
    let (_, _, end) = window(zone, Resolution::FifteenMinutes, local_time(zone, to - 1)?)?;
    let samples = if scope_kind == "system" {
        store.plant_samples(from, end).await?
    } else {
        metered_scopes(store, from, end, interval_millis)
            .await?
            .into_iter()
            .find(|(kind, id, _)| *kind == scope_kind && *id == scope_id)
            .map_or_default(|(_, _, samples)| samples)
    };
    Ok(bucket_samples(zone, Resolution::FifteenMinutes, &samples)?
        .into_values()
        // A quarter-hour that starts before the range is only partly read.
        .filter(|bucket| bucket.start >= from)
        .map(|bucket| QuarterHour {
            start: bucket.start,
            end: bucket.end,
            generation_energy_wh: bucket.generation_energy_wh,
            consumption_energy_wh: bucket.consumption_energy_wh,
            grid_import_energy_wh: bucket.grid_import_energy_wh,
            grid_export_energy_wh: bucket.grid_export_energy_wh,
            battery_energy_delta_wh: bucket.battery_energy_delta(),
            maximum_temperature: bucket.maximum_temperature,
            maximum_watts: bucket.maximum_watts,
            last_watts: bucket.last_watts,
            quality_flags: bucket.quality_flags,
            coverage_basis_points: bucket.coverage(interval_millis),
        })
        .collect())
}

/// Collects one sample series per metered string and per inverter above them.
///
/// Only DC power channels count: channels in watts that are averaged over a
/// period. The energy a bucket needs is that power held for one reporting
/// interval, which is the same integration the plant-wide columns already
/// represent.
///
/// A channel is bound either to a string or to the tracker it was measured at.
/// Both add to their inverter. A tracker's power is not split among the
/// strings connected to it, because several of them may share one tracker.
async fn metered_scopes(
    store: &mut dyn AggregateStore,
    start: i64,
    end: i64,
    interval_millis: i64,
) -> Result<Vec<(&'static str, Uuid, Vec<Sample>)>, AggregationError> {
    let mut strings: BTreeMap<Uuid, Vec<Sample>> = BTreeMap::new();
    let mut inverters: BTreeMap<Uuid, BTreeMap<i64, Sample>> = BTreeMap::new();
    for reading in store.metered_readings(start, end).await? {
        let energy = reading
            .power_watts
            .map(|watts| interval_energy(watts, interval_millis));
        if let Some(string_id) = reading.string_id {
            strings.entry(string_id).or_default().push(Sample {
                measured_at: reading.measured_at,
                generation_power_watts: reading.power_watts,
                generation_energy_wh: energy,
                quality_flags: reading.quality_flags,
                ..Sample::default()
            });
        }
        let merged = inverters
            .entry(reading.inverter_id)
            .or_default()
            .entry(reading.measured_at)
            .or_insert(Sample {
                measured_at: reading.measured_at,
                generation_power_watts: Some(0),
                generation_energy_wh: Some(0),
                ..Sample::default()
            });
        add(&mut merged.generation_power_watts, reading.power_watts);
        add(&mut merged.generation_energy_wh, energy);
        merged.quality_flags |= reading.quality_flags;
    }

    let mut scopes: Vec<(&'static str, Uuid, Vec<Sample>)> = strings
        .into_iter()
        .map(|(id, samples)| ("string", id, samples))
        .collect();
    scopes.extend(
        inverters
            .into_iter()
            .map(|(id, samples)| ("inverter", id, samples.into_values().collect())),
    );
    Ok(scopes)
}

/// Energy produced by holding a power reading for one reporting interval.
const fn interval_energy(watts: i64, interval_millis: i64) -> i64 {
    watts * interval_millis / 3_600_000
}

/// The month and year buckets of one scope, growing day by day.
#[derive(Default)]
struct CoarseBuckets(BTreeMap<(&'static str, i64, String), (Resolution, Bucket)>);

/// Folds a day's samples into the month and year buckets written once the
/// year is done and, for a day that received readings, writes its
/// hour and day rollups plus the daily summaries they imply.
async fn write_aggregates(
    store: &mut dyn AggregateStore,
    zone: Tz,
    scope: &AggregateScope<'_>,
    samples: &[Sample],
    coarse: &mut CoarseBuckets,
    received: bool,
) -> Result<AggregationReport, AggregationError> {
    let mut report = AggregationReport::default();
    let mut daily: BTreeMap<String, Bucket> = BTreeMap::new();
    let mut rollups: Vec<(Resolution, Bucket)> = Vec::new();
    for resolution in RESOLUTIONS {
        for ((start, label), bucket) in bucket_samples(zone, resolution, samples)? {
            match resolution {
                Resolution::Month | Resolution::Year => {
                    coarse
                        .0
                        .entry((resolution.name(), start, label))
                        .and_modify(|(_, earlier)| earlier.merge(&bucket))
                        .or_insert((resolution, bucket));
                }
                Resolution::Day => {
                    daily.insert(label, bucket.clone());
                    rollups.push((resolution, bucket));
                }
                Resolution::FifteenMinutes | Resolution::Hour => {
                    rollups.push((resolution, bucket));
                }
            }
        }
    }
    if !received {
        return Ok(report);
    }
    store.write_rollups(scope, &rollups).await?;
    report.rollups_written += u64::try_from(rollups.len()).unwrap_or(u64::MAX);
    // Daily and lifetime summaries describe the plant, so only the system scope
    // contributes to them; per-string totals live in the rollups.
    if scope.kind == "system" {
        for (local_date, bucket) in &daily {
            store.write_daily_summary(scope, local_date, bucket).await?;
            report.daily_summaries_written += 1;
        }
    }
    Ok(report)
}

/// Groups samples into local-calendar buckets of one resolution.
fn bucket_samples(
    zone: Tz,
    resolution: Resolution,
    samples: &[Sample],
) -> Result<BTreeMap<(i64, String), Bucket>, AggregationError> {
    // Keyed by start as well: the hour repeated when the clocks go back has
    // one label but two buckets.
    let mut buckets: BTreeMap<(i64, String), Bucket> = BTreeMap::new();
    // Neighbouring samples mostly share a bucket, whose window is then reused
    // instead of being worked out again.
    let mut current: Option<(String, i64, i64)> = None;
    for sample in samples {
        let (label, start, end) = match &current {
            Some((label, start, end)) if (*start..*end).contains(&sample.measured_at) => {
                (label.clone(), *start, *end)
            }
            _ => {
                let found = window(zone, resolution, local_time(zone, sample.measured_at)?)?;
                current = Some(found.clone());
                found
            }
        };
        let bucket = buckets.entry((start, label)).or_insert(Bucket {
            start,
            end,
            ..Bucket::default()
        });
        bucket.accept(*sample);
    }
    Ok(buckets)
}

/// Converts epoch milliseconds to local time in the zone, failing with `Timezone` when the value is out of range.
pub(crate) fn local_time(zone: Tz, epoch_millis: i64) -> Result<DateTime<Tz>, AggregationError> {
    DateTime::from_timestamp_millis(epoch_millis)
        .map(|value| value.with_timezone(&zone))
        .ok_or(AggregationError::Timezone)
}

/// Resolves the local bucket a timestamp belongs to as a half-open UTC interval.
pub(crate) fn window(
    zone: Tz,
    resolution: Resolution,
    local: DateTime<Tz>,
) -> Result<(String, i64, i64), AggregationError> {
    let (label, start_local, end_local) = match resolution {
        // Quarter-hours and hours step back from the instant itself instead of
        // setting local clock fields: a local time that occurs twice when the
        // clocks go back has no single instant, so the repeated hour is two
        // buckets with the same label and different starts.
        Resolution::FifteenMinutes => {
            let start = local - since_bucket_start(&local, local.minute() % 15);
            (
                start.format("%Y-%m-%dT%H:%M").to_string(),
                start,
                start + chrono::Duration::minutes(15),
            )
        }
        Resolution::Hour => {
            let start = local - since_bucket_start(&local, local.minute());
            (
                start.format("%Y-%m-%dT%H").to_string(),
                start,
                start + chrono::Duration::hours(1),
            )
        }
        Resolution::Day => {
            let date = local.date_naive();
            let start = start_of_day(zone, date)?;
            let end = start_of_day(zone, date.succ_opt().ok_or(AggregationError::Timezone)?)?;
            (date.format("%Y-%m-%d").to_string(), start, end)
        }
        Resolution::Month => {
            let date = NaiveDate::from_ymd_opt(local.year(), local.month(), 1)
                .ok_or(AggregationError::Timezone)?;
            let next = if local.month() == 12 {
                NaiveDate::from_ymd_opt(local.year() + 1, 1, 1)
            } else {
                NaiveDate::from_ymd_opt(local.year(), local.month() + 1, 1)
            }
            .ok_or(AggregationError::Timezone)?;
            (
                date.format("%Y-%m").to_string(),
                start_of_day(zone, date)?,
                start_of_day(zone, next)?,
            )
        }
        Resolution::Year => {
            let date =
                NaiveDate::from_ymd_opt(local.year(), 1, 1).ok_or(AggregationError::Timezone)?;
            let next = NaiveDate::from_ymd_opt(local.year() + 1, 1, 1)
                .ok_or(AggregationError::Timezone)?;
            (
                date.format("%Y").to_string(),
                start_of_day(zone, date)?,
                start_of_day(zone, next)?,
            )
        }
    };
    Ok((
        label,
        start_local.timestamp_millis(),
        end_local.timestamp_millis(),
    ))
}

/// Time from the start of a bucket that began `minutes` whole minutes before
/// the minute of `local`.
fn since_bucket_start(local: &DateTime<Tz>, minutes: u32) -> chrono::Duration {
    chrono::Duration::minutes(i64::from(minutes))
        + chrono::Duration::seconds(i64::from(local.second()))
        + chrono::Duration::nanoseconds(i64::from(local.nanosecond()))
}

/// First instant of a local date, choosing the earlier option at a DST overlap.
fn start_of_day(zone: Tz, date: NaiveDate) -> Result<DateTime<Tz>, AggregationError> {
    let midnight = date
        .and_hms_opt(0, 0, 0)
        .ok_or(AggregationError::Timezone)?;
    zone.from_local_datetime(&midnight)
        .earliest()
        // A local midnight skipped by a DST jump starts one hour later.
        .or_else(|| {
            date.and_hms_opt(1, 0, 0)
                .and_then(|value| zone.from_local_datetime(&value).earliest())
        })
        .ok_or(AggregationError::Timezone)
}

/// Returns the UTC epoch milliseconds of the start of the local year containing the timestamp.
pub(crate) fn year_start(zone: Tz, epoch_millis: i64) -> Result<i64, AggregationError> {
    let local = local_time(zone, epoch_millis)?;
    let date = NaiveDate::from_ymd_opt(local.year(), 1, 1).ok_or(AggregationError::Timezone)?;
    Ok(start_of_day(zone, date)?.timestamp_millis())
}

/// Returns the UTC epoch milliseconds of the start of the local year after the one containing the timestamp.
pub(crate) fn next_year_start(zone: Tz, epoch_millis: i64) -> Result<i64, AggregationError> {
    let local = local_time(zone, epoch_millis)?;
    let date = NaiveDate::from_ymd_opt(local.year() + 1, 1, 1).ok_or(AggregationError::Timezone)?;
    Ok(start_of_day(zone, date)?.timestamp_millis())
}

#[derive(Clone, Copy, Debug, Error, Eq, PartialEq)]
pub enum AggregationError {
    #[error("aggregation storage is unavailable")]
    Unavailable,
    #[error("system timezone could not be resolved")]
    Timezone,
}

impl From<sqlx::Error> for AggregationError {
    /// Any failure to read or write leaves the aggregates for a later cycle.
    fn from(_: sqlx::Error) -> Self {
        Self::Unavailable
    }
}
