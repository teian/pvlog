//! Tariff periods and the revenue they imply.
//!
//! A system is paid different rates over its lifetime, and the current period
//! has no end. Energy is therefore priced with the rate in force when it was
//! produced and the pieces are summed; averaging one rate across a range would
//! move historical revenue every time a new period begins.

use serde::{Deserialize, Serialize};

/// One contiguous tariff period. An open `effective_to` marks the current one.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TariffPeriod {
    pub id: uuid::Uuid,
    pub name: String,
    /// `import` or `export`.
    pub direction: String,
    pub currency_code: String,
    pub minor_units_per_kwh: i64,
    pub effective_from_epoch_millis: i64,
    pub effective_to_epoch_millis: Option<i64>,
}

/// A new or replacing tariff period.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TariffInput {
    pub name: String,
    pub direction: String,
    pub currency_code: String,
    pub minor_units_per_kwh: i64,
    pub effective_from_epoch_millis: i64,
    pub effective_to_epoch_millis: Option<i64>,
}

/// Revenue for one range, with the pieces it was assembled from.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Revenue {
    pub minor_units: i64,
    pub currency_code: Option<String>,
    /// How many periods the range touched; more than one means the rate changed.
    pub periods_applied: u32,
    /// Energy no period covered, reported instead of being priced at zero.
    pub unpriced_energy_wh: i64,
}

/// Prices energy buckets with the tariff in force at each bucket's start.
///
/// Buckets are `(bucket_start_epoch_millis, energy_wh)`. A bucket outside every
/// period is counted as unpriced rather than silently dropped.
#[must_use]
pub fn revenue_for(buckets: &[(i64, i64)], periods: &[TariffPeriod]) -> Revenue {
    let mut revenue = Revenue::default();
    let mut applied: std::collections::BTreeSet<uuid::Uuid> = std::collections::BTreeSet::new();
    for (bucket_start, energy_wh) in buckets {
        let Some(period) = periods.iter().find(|period| {
            period.direction == "export"
                && period.effective_from_epoch_millis <= *bucket_start
                && period
                    .effective_to_epoch_millis
                    .is_none_or(|end| *bucket_start < end)
        }) else {
            revenue.unpriced_energy_wh += *energy_wh;
            continue;
        };
        applied.insert(period.id);
        revenue.currency_code = Some(period.currency_code.clone());
        // Rates are per kilowatt-hour; dividing after the product keeps the
        // rounding error below one minor unit per bucket.
        revenue.minor_units += energy_wh.saturating_mul(period.minor_units_per_kwh) / 1_000;
    }
    revenue.periods_applied = u32::try_from(applied.len()).unwrap_or(u32::MAX);
    revenue
}

/// Rejects a period that overlaps an existing one in the same direction.
#[must_use]
pub fn overlaps(
    candidate: &TariffInput,
    existing: &[TariffPeriod],
    replacing: Option<uuid::Uuid>,
) -> bool {
    existing.iter().any(|period| {
        if Some(period.id) == replacing || period.direction != candidate.direction {
            return false;
        }
        let candidate_end = candidate.effective_to_epoch_millis.unwrap_or(i64::MAX);
        let period_end = period.effective_to_epoch_millis.unwrap_or(i64::MAX);
        candidate.effective_from_epoch_millis < period_end
            && period.effective_from_epoch_millis < candidate_end
    })
}
