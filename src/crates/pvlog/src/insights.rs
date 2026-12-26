//! Storage-backed range summaries, string breakdowns, and tariff periods.
//!
//! Every figure comes from the scoped rollups the aggregation cycle writes, so
//! a summary and the chart beneath it can never disagree.

use std::sync::Arc;

use async_trait::async_trait;
use chrono::{DateTime, Datelike as _, Duration, NaiveDate, TimeZone as _};
use chrono_tz::Tz;
use pvlog_api::{
    BestBucket, InsightApiError, InsightApiUseCases, InsightRange, PreviousPeriod, RangeSummary,
    RevenueSummary, StringContribution, WeatherClassShare, WeatherMonth,
};
use pvlog_application::Clock;
use pvlog_domain::{AccountId, SystemId, UserId};
use pvlog_storage::{DatabaseTarget, ManagementRepository};
use uuid::Uuid;

#[cfg(feature = "postgres")]
use crate::insight_store::PostgresInsights;
#[cfg(feature = "sqlite")]
use crate::insight_store::SqliteInsights;
use crate::{
    aggregation::AggregationError,
    insight_store::{BucketQuery, InsightStore, SummaryBucket},
    tariffs::{TariffInput, overlaps, revenue_for},
};

const MILLIS_PER_HOUR: i64 = 3_600_000;

/// Serves the dashboard's summary, breakdown, and tariff endpoints.
pub struct StorageInsightApi {
    target: DatabaseTarget,
    management: Arc<dyn ManagementRepository>,
    clock: Arc<dyn Clock>,
}

impl StorageInsightApi {
    /// Creates the insight API over the given database target, management repository, and clock.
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

    /// Looks up the account owning a system; an unregistered system is `NotFound`.
    async fn account_for(&self, system_id: SystemId) -> Result<AccountId, InsightApiError> {
        self.management
            .system_registry(system_id)
            .await
            .map_err(|_| InsightApiError::Unavailable)?
            .map(|record| record.account_id)
            .ok_or(InsightApiError::NotFound)
    }

    /// Opens the storage of the system; an unknown system is `NotFound`.
    async fn store(&self, system_id: SystemId) -> Result<Box<dyn InsightStore>, InsightApiError> {
        // An unknown system is not found rather than unavailable.
        let account_id = self.account_for(system_id).await?;
        match &self.target {
            DatabaseTarget::Sqlite {
                management_path,
                systems_dir,
            } => {
                #[cfg(feature = "sqlite")]
                {
                    let connection = pvlog_storage::SqliteSystemPoolRouter::shared(
                        management_path.clone(),
                        systems_dir.clone(),
                    )
                    .map_err(|_| InsightApiError::Unavailable)?
                    .route(system_id)
                    .await
                    .map_err(|error| {
                        if error.is_missing_system() {
                            InsightApiError::NotFound
                        } else {
                            InsightApiError::Unavailable
                        }
                    })?
                    .acquire()
                    .await
                    .map_err(|_| InsightApiError::Unavailable)?;
                    let _ = account_id;
                    Ok(Box::new(SqliteInsights::new(connection, system_id)))
                }
                #[cfg(not(feature = "sqlite"))]
                {
                    let _ = (management_path, systems_dir, account_id);
                    Err(InsightApiError::Unavailable)
                }
            }
            DatabaseTarget::Postgres { url } => {
                #[cfg(feature = "postgres")]
                {
                    let connection = pvlog_storage::postgres_connection(url)
                        .await
                        .map_err(|_| InsightApiError::Unavailable)?;
                    Ok(Box::new(PostgresInsights::new(
                        connection, account_id, system_id,
                    )))
                }
                #[cfg(not(feature = "postgres"))]
                {
                    let _ = (url, account_id);
                    Err(InsightApiError::Unavailable)
                }
            }
        }
    }

    /// Returns the clock's current time in epoch milliseconds.
    fn now(&self) -> i64 {
        i64::try_from(self.clock.now().epoch_millis()).unwrap_or_default()
    }
}

/// The stored resolution whose sums match a window's: quarter-hours are not
/// stored, and the hours starting in a window hold the same readings.
fn summed_resolution(resolution: &'static str) -> &'static str {
    match resolution {
        "fifteen_minute" => "hour",
        stored => stored,
    }
}

/// Half-open local range plus the rollup resolution that fills it.
struct RangeWindow {
    start: i64,
    end: i64,
    previous_start: i64,
    resolution: &'static str,
}

/// Resolves a requested range against the system's local calendar.
///
/// The previous window is the same shape immediately before, so a comparison
/// always contrasts like with like — a month against a month, not thirty days.
fn window(zone: Tz, now: i64, range: InsightRange) -> Option<RangeWindow> {
    let local = DateTime::from_timestamp_millis(now)?.with_timezone(&zone);
    let midnight = start_of_day(zone, local.date_naive())?;
    Some(match range {
        InsightRange::Live | InsightRange::Day => RangeWindow {
            start: midnight,
            end: now,
            previous_start: start_of_day(zone, local.date_naive().pred_opt()?)?,
            resolution: "fifteen_minute",
        },
        InsightRange::Week => {
            let weekday = i64::from(local.weekday().num_days_from_monday());
            let start = start_of_day(zone, (local - Duration::days(weekday)).date_naive())?;
            RangeWindow {
                start,
                end: now,
                previous_start: start_of_day(
                    zone,
                    (local - Duration::days(weekday + 7)).date_naive(),
                )?,
                resolution: "day",
            }
        }
        InsightRange::Month => {
            let first = NaiveDate::from_ymd_opt(local.year(), local.month(), 1)?;
            let previous = if local.month() == 1 {
                NaiveDate::from_ymd_opt(local.year() - 1, 12, 1)?
            } else {
                NaiveDate::from_ymd_opt(local.year(), local.month() - 1, 1)?
            };
            RangeWindow {
                start: start_of_day(zone, first)?,
                end: now,
                previous_start: start_of_day(zone, previous)?,
                resolution: "day",
            }
        }
        InsightRange::Year => RangeWindow {
            start: start_of_day(zone, NaiveDate::from_ymd_opt(local.year(), 1, 1)?)?,
            end: now,
            previous_start: start_of_day(zone, NaiveDate::from_ymd_opt(local.year() - 1, 1, 1)?)?,
            resolution: "month",
        },
    })
}

/// Returns the first instant of a local date in epoch milliseconds, falling back to 01:00 when midnight does not exist.
fn start_of_day(zone: Tz, date: NaiveDate) -> Option<i64> {
    let midnight = date.and_hms_opt(0, 0, 0)?;
    zone.from_local_datetime(&midnight)
        .earliest()
        .or_else(|| {
            date.and_hms_opt(1, 0, 0)
                .and_then(|value| zone.from_local_datetime(&value).earliest())
        })
        .map(|value| value.timestamp_millis())
}

#[async_trait]
impl InsightApiUseCases for StorageInsightApi {
    /// Sums generation over the range window and the previous one, and reports best bucket, peak, and last values for the scope.
    async fn range_summary(
        &self,
        _actor: UserId,
        system_id: SystemId,
        scope: Option<String>,
        scope_id: Option<Uuid>,
        range: InsightRange,
    ) -> Result<RangeSummary, InsightApiError> {
        let mut store = self.store(system_id).await?;
        let (zone, _) = system_settings(store.as_mut()).await?;
        let window = window(zone, self.now(), range).ok_or(InsightApiError::Unavailable)?;
        let (scope_kind, scope_id) = resolve_scope(scope.as_deref(), scope_id, system_id)
            .ok_or(InsightApiError::InvalidInput("scope"))?;
        let query = BucketQuery {
            scope_kind,
            scope_id,
            resolution: window.resolution,
            start: window.start,
            end: window.end,
        };
        let buckets = store.buckets(query).await.map_err(unavailable)?;
        let previous = store
            .buckets(BucketQuery {
                start: window.previous_start,
                end: window.start,
                ..query
            })
            .await
            .map_err(unavailable)?;

        let generation = total_energy(&buckets);
        let previous_total = total_energy(&previous);
        let best = buckets
            .iter()
            .max_by_key(|bucket| bucket.energy_wh)
            .map(|bucket| BestBucket {
                start_epoch_millis: bucket.start,
                energy_wh: bucket.energy_wh,
            });
        let priced: Vec<(i64, i64)> = buckets
            .iter()
            .map(|bucket| (bucket.start, bucket.energy_wh))
            .collect();
        let revenue = revenue_for(&priced, &store.tariffs().await.map_err(unavailable)?);

        Ok(RangeSummary {
            range,
            start_epoch_millis: window.start,
            end_epoch_millis: window.end,
            generation_energy_wh: generation,
            consumption_energy_wh: Some(
                buckets
                    .iter()
                    .filter_map(|bucket| bucket.consumption_wh)
                    .sum(),
            ),
            peak_power_watts: buckets.iter().filter_map(|bucket| bucket.peak_watts).max(),
            current_power_watts: buckets.last().and_then(|bucket| bucket.last_watts),
            average_bucket_energy_wh: (!buckets.is_empty())
                .then(|| generation / i64::try_from(buckets.len()).unwrap_or(1)),
            best_bucket: best,
            previous_period: (previous_total > 0).then(|| PreviousPeriod {
                generation_energy_wh: previous_total,
                change_basis_points: (generation - previous_total).saturating_mul(10_000)
                    / previous_total,
            }),
            revenue: RevenueSummary {
                minor_units: revenue.minor_units,
                currency_code: revenue.currency_code,
                periods_applied: revenue.periods_applied,
                unpriced_energy_wh: revenue.unpriced_energy_wh,
            },
            capacity_watts: store
                .capacity_watts()
                .await
                .map_err(unavailable)?
                .filter(|capacity| *capacity > 0),
        })
    }

    /// Reports each PV string's rated power, generated energy, and operating status for the range window.
    async fn string_breakdown(
        &self,
        _actor: UserId,
        system_id: SystemId,
        range: InsightRange,
    ) -> Result<Vec<StringContribution>, InsightApiError> {
        let mut store = self.store(system_id).await?;
        let (zone, interval_millis) = system_settings(store.as_mut()).await?;
        let now = self.now();
        let window = window(zone, now, range).ok_or(InsightApiError::Unavailable)?;
        let strings = store
            .string_yields(
                summed_resolution(window.resolution),
                window.start,
                window.end,
            )
            .await
            .map_err(unavailable)?;

        let mut contributions = Vec::with_capacity(strings.len());
        for string in strings {
            // The newest quarter-hour tells whether the string still reports.
            let latest = if string.metered {
                store
                    .buckets(BucketQuery {
                        scope_kind: "string",
                        scope_id: string.id,
                        resolution: "fifteen_minute",
                        start: now.saturating_sub(MILLIS_PER_HOUR),
                        end: now.saturating_add(1),
                    })
                    .await
                    .map_err(unavailable)?
                    .pop()
            } else {
                None
            };
            contributions.push(StringContribution {
                string_id: string.id,
                name: string.name,
                inverter_id: string.inverter_id,
                inverter_name: string.inverter_name,
                rated_power_watts: string.rated_power_watts.unwrap_or_default(),
                generation_energy_wh: string.energy_wh,
                status: string_status(
                    string.metered,
                    latest.as_ref().map(|quarter| quarter.end),
                    latest.and_then(|quarter| quarter.peak_watts),
                    now,
                    interval_millis,
                ),
                metered: string.metered,
            });
        }
        Ok(contributions)
    }

    /// Computes monthly generation and weather-class shares for the most recent months, skipping months with no valid window.
    async fn weather_composition(
        &self,
        _actor: UserId,
        system_id: SystemId,
        months: u32,
    ) -> Result<Vec<WeatherMonth>, InsightApiError> {
        let mut store = self.store(system_id).await?;
        let (zone, _) = system_settings(store.as_mut()).await?;
        let mut out = Vec::new();
        for offset in (0..months).rev() {
            let Some((start, end)) = month_window(zone, self.now(), offset) else {
                continue;
            };
            let days = store
                .buckets(BucketQuery {
                    scope_kind: "system",
                    scope_id: system_id.as_uuid(),
                    resolution: "day",
                    start,
                    end,
                })
                .await
                .map_err(unavailable)?;
            let energy = total_energy(&days);
            let shares = weather_shares(&store.cloud_cover(start, end).await.map_err(unavailable)?);
            out.push(WeatherMonth {
                month_start_epoch_millis: start,
                generation_energy_wh: energy,
                classes: shares
                    .into_iter()
                    .map(|(class, share)| WeatherClassShare {
                        class: class.to_owned(),
                        share_basis_points: share,
                        generation_energy_wh: energy * i64::from(share) / 10_000,
                    })
                    .collect(),
            });
        }
        Ok(out)
    }

    /// Lists the stored tariff periods as JSON values.
    async fn tariffs(
        &self,
        _actor: UserId,
        system_id: SystemId,
    ) -> Result<Vec<serde_json::Value>, InsightApiError> {
        self.store(system_id)
            .await?
            .tariffs()
            .await
            .map_err(unavailable)?
            .iter()
            .map(|period| serde_json::to_value(period).map_err(|_| InsightApiError::Unavailable))
            .collect()
    }

    /// Validates tariff input (direction and currency code) and inserts or updates the tariff period, answering `Conflict` when it overlaps an existing one.
    async fn upsert_tariff(
        &self,
        _actor: UserId,
        system_id: SystemId,
        tariff_id: Option<Uuid>,
        input: serde_json::Value,
    ) -> Result<serde_json::Value, InsightApiError> {
        let input: TariffInput =
            serde_json::from_value(input).map_err(|_| InsightApiError::InvalidInput("tariff"))?;
        if !matches!(input.direction.as_str(), "import" | "export") {
            return Err(InsightApiError::InvalidInput("direction"));
        }
        if input.currency_code.len() != 3 {
            return Err(InsightApiError::InvalidInput("currency_code"));
        }
        let mut store = self.store(system_id).await?;
        if overlaps(
            &input,
            &store.tariffs().await.map_err(unavailable)?,
            tariff_id,
        ) {
            return Err(InsightApiError::Conflict("overlapping_tariff_period"));
        }
        let id = tariff_id.unwrap_or_else(Uuid::now_v7);
        store
            .save_tariff(id, &input, self.now())
            .await
            .map_err(unavailable)?;
        store
            .tariffs()
            .await
            .map_err(unavailable)?
            .iter()
            .find(|period| period.id == id)
            .map(|period| serde_json::to_value(period).unwrap_or_default())
            .ok_or(InsightApiError::Unavailable)
    }

    /// Deletes a tariff period by identifier; a missing row is `NotFound`.
    async fn delete_tariff(
        &self,
        _actor: UserId,
        system_id: SystemId,
        tariff_id: Uuid,
    ) -> Result<(), InsightApiError> {
        if self
            .store(system_id)
            .await?
            .delete_tariff(tariff_id)
            .await
            .map_err(unavailable)?
        {
            Ok(())
        } else {
            Err(InsightApiError::NotFound)
        }
    }
}

/// Any failure to read or write a system's storage makes the insight unavailable.
fn unavailable(_: AggregationError) -> InsightApiError {
    InsightApiError::Unavailable
}

/// Energy of all buckets together.
fn total_energy(buckets: &[SummaryBucket]) -> i64 {
    buckets.iter().map(|bucket| bucket.energy_wh).sum()
}

/// Local month boundary `offset` months back from now.
fn month_window(zone: Tz, now: i64, offset: u32) -> Option<(i64, i64)> {
    let local = DateTime::from_timestamp_millis(now)?.with_timezone(&zone);
    let months_back = i32::try_from(offset).ok()?;
    let total = local.year() * 12 + i32::try_from(local.month()).ok()? - 1 - months_back;
    let (year, month) = (total.div_euclid(12), total.rem_euclid(12) + 1);
    let start = NaiveDate::from_ymd_opt(year, u32::try_from(month).ok()?, 1)?;
    let next_total = total + 1;
    let next = NaiveDate::from_ymd_opt(
        next_total.div_euclid(12),
        u32::try_from(next_total.rem_euclid(12) + 1).ok()?,
        1,
    )?;
    Some((start_of_day(zone, start)?, start_of_day(zone, next)?))
}

/// Splits a month's weather intervals into sky-condition classes.
///
/// Classes come from recorded cloud cover. Precipitation classes the dashboard
/// also draws — showers and snow — have no column in `weather_data_points`, so
/// they are not invented here.
fn weather_shares(cloud_cover: &[i64]) -> Vec<(&'static str, u16)> {
    let total = cloud_cover.len();
    if total == 0 {
        return Vec::new();
    }
    let mut counts = [0_usize; 4];
    for cover in cloud_cover {
        let index = match cover {
            ..=2_000 => 0,
            2_001..=5_000 => 1,
            5_001..=8_000 => 2,
            _ => 3,
        };
        counts[index] += 1;
    }
    let names = ["clear", "partly_cloudy", "mostly_cloudy", "overcast"];
    names
        .iter()
        .zip(counts.iter())
        .map(|(name, count)| {
            let share = u16::try_from(count * 10_000 / total).unwrap_or(10_000);
            (*name, share)
        })
        .collect()
}

/// Maps a requested scope name and identifier to a rollup scope kind and UUID, or `None` when the combination is invalid.
fn resolve_scope(
    kind: Option<&str>,
    scope_id: Option<Uuid>,
    system_id: SystemId,
) -> Option<(&'static str, Uuid)> {
    match (kind.unwrap_or("system"), scope_id) {
        ("system", _) => Some(("system", system_id.as_uuid())),
        ("inverter", Some(id)) => Some(("inverter", id)),
        ("string", Some(id)) => Some(("string", id)),
        _ => None,
    }
}

/// Derives a string's operating state from how recently it reported.
///
/// The states mirror the dashboard: nothing recent is `offline`, a recent zero
/// during expected production is `idle`, and anything else is `online`. A
/// `fault` is left to the alert rules, which know the thresholds.
fn string_status(
    metered: bool,
    last_bucket_end: Option<i64>,
    last_peak_watts: Option<i64>,
    now: i64,
    interval_millis: i64,
) -> String {
    if !metered {
        return "offline".to_owned();
    }
    let stale_after = interval_millis.saturating_mul(4).max(900_000);
    match last_bucket_end {
        Some(end) if now.saturating_sub(end) <= stale_after => {
            if last_peak_watts.unwrap_or_default() > 0 {
                "online".to_owned()
            } else {
                "idle".to_owned()
            }
        }
        _ => "offline".to_owned(),
    }
}

/// Reads the system's time zone and status interval (in milliseconds); an unknown system is `NotFound`.
async fn system_settings(store: &mut dyn InsightStore) -> Result<(Tz, i64), InsightApiError> {
    let (timezone, interval_millis) = store
        .settings()
        .await
        .map_err(unavailable)?
        .ok_or(InsightApiError::NotFound)?;
    let zone: Tz = timezone.parse().map_err(|_| InsightApiError::Unavailable)?;
    Ok((zone, interval_millis))
}
