//! Yields per plant, inverter and string, read back in every way the dashboard
//! reads them. The expectations are the same on both databases.

use std::{collections::BTreeSet, error::Error, sync::Arc};

use pvlog::{
    analytics_series::{AccountSeriesRepository, SeriesScope},
    channels::channel_repository,
    insights::StorageInsightApi,
};
use pvlog_api::{InsightApiError, InsightApiUseCases as _, InsightRange, RangeSummary};
use pvlog_application::{
    Clock, QueryPlanRequest, QueryResolution, RequestedResolution, SeriesField,
    SeriesQueryRepository as _, plan_query,
};
use pvlog_domain::{
    AccountId, ChannelId, EquipmentValueProvenance, EstimateRange, GeographicPoint, InverterId,
    IrradiancePoint, MembershipId, NormalizedWeatherPoint, NormalizedWeatherRun, ObservationId,
    ProviderId, SpatialCoverage, StringId, SystemId, TimeRange, UnsignedBasisPoints, UserId,
    UtcTimestamp, WattsPerSquareMetre, WeatherDataKind, WeatherDataProvenance, WeatherDataRunId,
};
use pvlog_storage::{
    AccountConfigurationRepository, AccountRecord, ChannelBindingRecord, ChannelRegistration,
    ChannelRepository, DatabaseTarget, ForecastRetentionClass, InverterRecord,
    InverterTrackerRecord, ManagementRepository, MembershipRecord, OperationalRepository,
    PostgresAccountConfigurationRepository, PostgresManagementRepository,
    PostgresOperationalRepository, PostgresTelemetryRepository,
    PostgresYieldForecastInputRepository, ProviderRecord, PvStringRecord,
    SqliteAccountConfigurationRepository, SqliteManagementRepository, SqliteOperationalRepository,
    SqliteSystemPoolConfig, SqliteSystemPoolRouter, SqliteSystemProvisioner,
    SqliteTelemetryRepository, SqliteYieldForecastInputRepository, StoredMeasurements,
    StoredObservation, SystemConfigurationRecord, SystemRegistryRecord, TelemetryRepository,
    UserRecord, WeatherRunRecord, YieldForecastInputRepository, apply_migrations,
};
use serde_json::json;
use tempfile::TempDir;
use url::Url;
use uuid::Uuid;

/// Friday, 2027-01-15 09:00 in Berlin, the start of a quarter hour.
const START: i64 = 1_800_000_000_000;
const STEP: i64 = 300_000;
const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;
/// When the dashboard asks: the newest quarter hour has just ended.
const NOW: i64 = START + 4 * STEP;

/// DC power of each channel, in watts: two readings yesterday, three today.
const EAST: ([i64; 2], [i64; 3]) = ([1_200, 1_300], [3_000, 3_100, 3_200]);
const WEST: ([i64; 2], [i64; 3]) = ([600, 650], [2_000, 2_050, 2_100]);
const GARAGE: ([i64; 2], [i64; 3]) = ([240, 360], [700, 800, 900]);
/// What the plant's own meter reported as generated in every interval.
const PLANT_ENERGY: i64 = 10;

/// Energy of power readings that each hold for one reporting interval.
fn energy(watts: &[i64]) -> i64 {
    watts.iter().map(|watts| watts * STEP / HOUR).sum()
}

fn sums(left: &[i64], right: &[i64]) -> Vec<i64> {
    left.iter().zip(right).map(|(a, b)| a + b).collect()
}

/// The storage behind a fixture, whichever database holds it.
struct Storage {
    target: DatabaseTarget,
    management: Arc<dyn ManagementRepository>,
    account_id: AccountId,
    configuration: Box<dyn AccountConfigurationRepository>,
    telemetry: Box<dyn TelemetryRepository>,
    operations: Box<dyn OperationalRepository>,
    weather: Box<dyn YieldForecastInputRepository>,
    _directory: Option<TempDir>,
}

impl Storage {
    async fn sqlite(system_id: SystemId) -> Result<Self, Box<dyn Error>> {
        let directory = TempDir::new()?;
        let management_path = directory.path().join("management.sqlite3");
        let systems_dir = directory.path().join("systems");
        let target = DatabaseTarget::Sqlite {
            management_path: management_path.clone(),
            systems_dir: systems_dir.clone(),
        };
        apply_migrations(&target).await?;
        let management: Arc<dyn ManagementRepository> =
            Arc::new(SqliteManagementRepository::new(management_path.clone()));
        let account_id = seed_account(management.as_ref()).await?;
        SqliteSystemProvisioner::new(management_path.clone(), systems_dir.clone())
            .provision(system_id, account_id)
            .await?;
        let system = SqliteSystemPoolRouter::new(
            management_path.clone(),
            systems_dir.clone(),
            SqliteSystemPoolConfig::default(),
        )?
        .route(system_id)
        .await?;
        Ok(Self {
            target,
            management,
            account_id,
            configuration: Box::new(SqliteAccountConfigurationRepository::new(system.clone())),
            telemetry: Box::new(SqliteTelemetryRepository::new(system.clone())),
            operations: Box::new(SqliteOperationalRepository::new(
                management_path,
                systems_dir,
                account_id,
            )),
            weather: Box::new(SqliteYieldForecastInputRepository::new(system)),
            _directory: Some(directory),
        })
    }

    async fn postgres(url: &str) -> Result<Self, Box<dyn Error>> {
        let target = DatabaseTarget::Postgres {
            url: url.to_owned(),
        };
        apply_migrations(&target).await?;
        let management: Arc<dyn ManagementRepository> =
            Arc::new(PostgresManagementRepository::new(url.to_owned()));
        let account_id = seed_account(management.as_ref()).await?;
        let url = || url.to_owned();
        Ok(Self {
            target,
            management,
            account_id,
            configuration: Box::new(PostgresAccountConfigurationRepository::new(
                url(),
                account_id,
            )),
            telemetry: Box::new(PostgresTelemetryRepository::new(url(), account_id)),
            operations: Box::new(PostgresOperationalRepository::new(url(), account_id)),
            weather: Box::new(PostgresYieldForecastInputRepository::new(url(), account_id)),
            _directory: None,
        })
    }
}

/// A plant with an inverter metered per string, a second one metered at its
/// tracker only, and a string nobody meters.
struct Fixture {
    storage: Storage,
    channels: Box<dyn ChannelRepository>,
    insights: StorageInsightApi,
    system_id: SystemId,
    roof: Uuid,
    east: Uuid,
    west: Uuid,
    garage: Uuid,
}

impl Fixture {
    async fn sqlite() -> Result<Self, Box<dyn Error>> {
        let system_id = SystemId::new();
        Self::assemble(system_id, Storage::sqlite(system_id).await?).await
    }

    async fn postgres(url: &str) -> Result<Self, Box<dyn Error>> {
        Self::assemble(SystemId::new(), Storage::postgres(url).await?).await
    }

    async fn assemble(system_id: SystemId, storage: Storage) -> Result<Self, Box<dyn Error>> {
        storage
            .configuration
            .save_system(&system(system_id))
            .await?;
        storage
            .management
            .save_system_registry(&SystemRegistryRecord {
                system_id,
                account_id: storage.account_id,
                created_at: START,
                updated_at: START,
            })
            .await?;
        let mut roof = inverter(system_id, "Roof");
        roof.strings = vec![string(roof.id, "East"), string(roof.id, "West")];
        let mut garage = inverter(system_id, "Garage");
        garage.strings = vec![string(garage.id, "Unmetered")];
        let tracker = Uuid::now_v7();
        garage.trackers = vec![InverterTrackerRecord {
            id: tracker,
            inverter_id: garage.id,
            tracker_number: 1,
        }];
        for record in [&roof, &garage] {
            storage
                .configuration
                .save_inverter_aggregate(record)
                .await?;
        }
        let fixture = Self {
            channels: channel_repository(&storage.target, storage.management.as_ref(), system_id)
                .await
                .ok_or("channel storage is unavailable")?,
            insights: StorageInsightApi::new(
                storage.target.clone(),
                Arc::clone(&storage.management),
                Arc::new(FixedClock),
            ),
            system_id,
            roof: roof.id.as_uuid(),
            east: roof.strings[0].id.as_uuid(),
            west: roof.strings[1].id.as_uuid(),
            garage: garage.id.as_uuid(),
            storage,
        };
        fixture.report(tracker).await?;
        Ok(fixture)
    }

    /// Registers the channels and stores the readings of both days.
    async fn report(&self, tracker: Uuid) -> Result<(), Box<dyn Error>> {
        let east = self
            .channel("east.power", "W", Some(("string", self.east)))
            .await?;
        let west = self
            .channel("west.power", "W", Some(("string", self.west)))
            .await?;
        let garage = self
            .channel("garage.power", "W", Some(("tracker", tracker)))
            .await?;
        // Neither a voltage nor an unassigned meter may enter a yield.
        let voltage = self
            .channel("east.voltage", "mV", Some(("string", self.east)))
            .await?;
        let spare = self.channel("spare.power", "W", None).await?;
        let yesterday = (0..2).map(|index| {
            (
                START - DAY,
                index,
                EAST.0[index],
                WEST.0[index],
                GARAGE.0[index],
            )
        });
        let today =
            (0..3).map(|index| (START, index, EAST.1[index], WEST.1[index], GARAGE.1[index]));
        for (first, index, east_watts, west_watts, garage_watts) in yesterday.chain(today) {
            let measured_at = first + i64::try_from(index)? * STEP;
            let id = ObservationId::new();
            self.storage
                .telemetry
                .insert_observation(&reading(self.system_id, id, measured_at))
                .await?;
            self.channels
                .write_channel_values(
                    id,
                    measured_at,
                    &[
                        (east, east_watts),
                        (west, west_watts),
                        (garage, garage_watts),
                        (voltage, 600_000),
                        (spare, 9_999),
                    ],
                    measured_at,
                )
                .await?;
        }
        Ok(())
    }

    /// Registers an averaged channel and binds it to its equipment.
    async fn channel(
        &self,
        key: &str,
        unit: &str,
        target: Option<(&str, Uuid)>,
    ) -> Result<ChannelId, Box<dyn Error>> {
        let registered = self
            .channels
            .register_channel(
                self.system_id,
                &ChannelRegistration {
                    channel_key: key.to_owned(),
                    display_name: key.to_owned(),
                    data_type: "integer".to_owned(),
                    unit: unit.to_owned(),
                    scale: 0,
                    aggregation: "mean".to_owned(),
                    source_profile: None,
                },
                START,
            )
            .await?;
        if let Some((kind, id)) = target {
            self.bind(key, kind, id).await?;
        }
        Ok(registered.id)
    }

    async fn bind(&self, key: &str, kind: &str, id: Uuid) -> Result<(), Box<dyn Error>> {
        self.channels
            .bind_channel(
                self.system_id,
                key,
                &ChannelBindingRecord {
                    target_kind: kind.to_owned(),
                    target_id: Some(id),
                    display_name: None,
                    aggregation: None,
                },
                START,
            )
            .await?
            .ok_or("the channel is known")?;
        Ok(())
    }

    async fn aggregate(&self) -> Result<(), Box<dyn Error>> {
        pvlog::aggregation::run_cycle(&self.storage.target, self.storage.management.as_ref())
            .await?;
        Ok(())
    }

    /// The values of one series over both days, oldest first.
    async fn series(
        &self,
        scope: SeriesScope,
        resolution: RequestedResolution,
        field: SeriesField,
    ) -> Result<Vec<i64>, Box<dyn Error>> {
        let (from, to) = (START - 2 * DAY, START + DAY);
        let repository = AccountSeriesRepository::new(
            self.storage.target.clone(),
            self.storage.account_id,
            scope,
            from,
            to,
        );
        let plan = plan_query(QueryPlanRequest {
            start_epoch_millis: from,
            end_epoch_millis: to,
            requested_resolution: resolution,
            fields: BTreeSet::from([field]),
            timezone: "Europe/Berlin".to_owned(),
            maximum_points: 5_000,
            expected_raw_interval_millis: STEP.unsigned_abs(),
            hot_data_start_epoch_millis: i64::MIN,
            available_rollups: BTreeSet::from([
                QueryResolution::FifteenMinutes,
                QueryResolution::Hourly,
                QueryResolution::Daily,
            ]),
            scope: None,
            scope_id: None,
        })?;
        Ok(repository
            .execute_plan(self.system_id, &plan)
            .await?
            .first()
            .map_or_default(|series| series.points.iter().map(|point| point.value).collect()))
    }

    async fn summary(
        &self,
        scope: Option<(&str, Uuid)>,
        range: InsightRange,
    ) -> Result<RangeSummary, InsightApiError> {
        self.insights
            .range_summary(
                UserId::new(),
                self.system_id,
                scope.map(|(kind, _)| kind.to_owned()),
                scope.map(|(_, id)| id),
                range,
            )
            .await
    }
}

fn failed(error: InsightApiError) -> Box<dyn Error> {
    format!("insight failed: {error:?}").into()
}

/// The equipment a series can describe, with yesterday's and today's power.
fn equipment(fixture: &Fixture) -> [(&'static str, SeriesScope, Vec<Vec<i64>>); 4] {
    [
        (
            "east string",
            SeriesScope::String(fixture.east),
            vec![EAST.0.to_vec(), EAST.1.to_vec()],
        ),
        (
            "west string",
            SeriesScope::String(fixture.west),
            vec![WEST.0.to_vec(), WEST.1.to_vec()],
        ),
        (
            "roof inverter",
            SeriesScope::Inverter(fixture.roof),
            vec![sums(&EAST.0, &WEST.0), sums(&EAST.1, &WEST.1)],
        ),
        (
            "garage inverter, metered at its tracker",
            SeriesScope::Inverter(fixture.garage),
            vec![GARAGE.0.to_vec(), GARAGE.1.to_vec()],
        ),
    ]
}

/// Every resolution shows the same energy for a string and for an inverter.
async fn series_per_equipment(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    fixture.aggregate().await?;
    let strings = |day: usize| match day {
        0 => energy(&EAST.0) + energy(&WEST.0),
        _ => energy(&EAST.1) + energy(&WEST.1),
    };
    for (name, scope, days) in equipment(&fixture) {
        let power = fixture
            .series(
                scope,
                RequestedResolution::Raw,
                SeriesField::GenerationPower,
            )
            .await?;
        assert_eq!(power, days.concat(), "{name}: power");
        // An inverter's energy is the sum of its strings' energies.
        let expected = if scope == SeriesScope::Inverter(fixture.roof) {
            vec![strings(0), strings(1)]
        } else {
            days.iter().map(|day| energy(day)).collect()
        };
        for resolution in [
            RequestedResolution::FifteenMinutes,
            RequestedResolution::Hourly,
            RequestedResolution::Daily,
        ] {
            let yields = fixture
                .series(scope, resolution, SeriesField::GenerationEnergy)
                .await?;
            assert_eq!(yields, expected, "{name}: energy, {resolution:?}");
        }
    }

    // The plant's power is the sum of everything metered below it, while its
    // energy and the rest of its series are what its own meter reported.
    let system = SeriesScope::System;
    let power = fixture
        .series(
            system,
            RequestedResolution::Raw,
            SeriesField::GenerationPower,
        )
        .await?;
    let total = |day: [&[i64]; 3]| sums(&sums(day[0], day[1]), day[2]);
    assert_eq!(
        power,
        [
            total([&EAST.0, &WEST.0, &GARAGE.0]),
            total([&EAST.1, &WEST.1, &GARAGE.1])
        ]
        .concat()
    );
    for (field, value) in [
        (SeriesField::GenerationEnergy, PLANT_ENERGY),
        (SeriesField::GridPower, -400),
        (SeriesField::BatteryPower, 250),
        (SeriesField::BatteryStateOfCharge, 6_250),
        (SeriesField::Temperature, 21_500),
    ] {
        let values = fixture
            .series(system, RequestedResolution::Raw, field)
            .await?;
        assert_eq!(values, [value; 5], "{field:?}");
    }
    for resolution in [
        RequestedResolution::FifteenMinutes,
        RequestedResolution::Hourly,
        RequestedResolution::Daily,
    ] {
        let yields = fixture
            .series(system, resolution, SeriesField::GenerationEnergy)
            .await?;
        assert_eq!(yields, [2 * PLANT_ENERGY, 3 * PLANT_ENERGY]);
    }

    // A channel moved to another string takes its history along.
    fixture.bind("west.power", "string", fixture.east).await?;
    fixture.aggregate().await?;
    let daily = async |scope| {
        fixture
            .series(
                scope,
                RequestedResolution::Daily,
                SeriesField::GenerationEnergy,
            )
            .await
    };
    assert_eq!(
        daily(SeriesScope::String(fixture.west)).await?,
        Vec::<i64>::new()
    );
    let moved = daily(SeriesScope::String(fixture.east)).await?;
    assert_eq!(
        moved,
        [
            energy(&sums(&EAST.0, &WEST.0)),
            energy(&sums(&EAST.1, &WEST.1))
        ]
    );
    assert_eq!(daily(SeriesScope::Inverter(fixture.roof)).await?, moved);
    Ok(())
}

/// The tiles and the breakdown show the same yields as the charts.
async fn summaries_per_equipment(
    fixture: Fixture,
    stranger: Fixture,
) -> Result<(), Box<dyn Error>> {
    fixture.aggregate().await?;
    let roof_today = energy(&EAST.1) + energy(&WEST.1);
    let roof_yesterday = energy(&EAST.0) + energy(&WEST.0);

    let day = fixture
        .summary(Some(("inverter", fixture.roof)), InsightRange::Day)
        .await
        .map_err(failed)?;
    assert_eq!(day.generation_energy_wh, roof_today);
    assert_eq!(day.peak_power_watts, Some(5_300));
    assert_eq!(day.current_power_watts, Some(5_300));
    assert_eq!(
        day.previous_period
            .map(|previous| previous.generation_energy_wh),
        Some(roof_yesterday)
    );
    assert_eq!(day.capacity_watts, Some(12_000), "three strings of 4 kW");

    let week = fixture
        .summary(Some(("string", fixture.east)), InsightRange::Week)
        .await
        .map_err(failed)?;
    assert_eq!(week.generation_energy_wh, energy(&EAST.0) + energy(&EAST.1));
    assert_eq!(
        week.best_bucket.map(|best| best.energy_wh),
        Some(energy(&EAST.1))
    );
    let year = fixture
        .summary(None, InsightRange::Year)
        .await
        .map_err(failed)?;
    assert_eq!(year.generation_energy_wh, 5 * PLANT_ENERGY);

    let breakdown = fixture
        .insights
        .string_breakdown(UserId::new(), fixture.system_id, InsightRange::Week)
        .await
        .map_err(failed)?;
    assert_eq!(
        breakdown
            .iter()
            .map(|string| (
                string.inverter_name.as_str(),
                string.name.as_str(),
                string.generation_energy_wh,
                string.rated_power_watts,
                string.metered,
                string.status.as_str(),
            ))
            .collect::<Vec<_>>(),
        [
            ("Garage", "Unmetered", 0, 4_000, false, "offline"),
            (
                "Roof",
                "East",
                energy(&EAST.0) + energy(&EAST.1),
                4_000,
                true,
                "online"
            ),
            (
                "Roof",
                "West",
                energy(&WEST.0) + energy(&WEST.1),
                4_000,
                true,
                "online"
            ),
        ]
    );
    assert_eq!(breakdown[1].string_id, fixture.east);
    assert_eq!(breakdown[1].inverter_id, fixture.roof);

    // Another plant learns nothing about this plant's equipment.
    let foreign = stranger
        .summary(Some(("inverter", fixture.roof)), InsightRange::Week)
        .await
        .map_err(failed)?;
    assert_eq!(foreign.generation_energy_wh, 0);
    let unknown = fixture
        .insights
        .range_summary(
            UserId::new(),
            SystemId::new(),
            None,
            None,
            InsightRange::Day,
        )
        .await;
    assert!(matches!(unknown, Err(InsightApiError::NotFound)));
    Ok(())
}

/// Tariffs are kept per plant and price the energy a summary reports.
async fn tariffs_price_the_yield(
    fixture: Fixture,
    stranger: Fixture,
) -> Result<(), Box<dyn Error>> {
    let actor = UserId::new();
    let (insights, system_id) = (&fixture.insights, fixture.system_id);
    let tariff = |name: &str, rate: i64, from: i64, to: Option<i64>| {
        json!({
            "name": name,
            "direction": "export",
            "currencyCode": "EUR",
            "minorUnitsPerKwh": rate,
            "effectiveFromEpochMillis": from,
            "effectiveToEpochMillis": to,
        })
    };
    let created = insights
        .upsert_tariff(actor, system_id, None, tariff("Feed-in", 1_000, 0, None))
        .await
        .map_err(failed)?;
    let id: Uuid = serde_json::from_value(created["id"].clone())?;
    assert_eq!(created["name"], "Feed-in");
    assert!(created["effectiveToEpochMillis"].is_null());
    assert!(matches!(
        insights
            .upsert_tariff(actor, system_id, None, tariff("Second", 1, START, None))
            .await,
        Err(InsightApiError::Conflict("overlapping_tariff_period"))
    ));

    // One minor unit per watt-hour: the revenue equals the energy.
    let roof = Some(("inverter", fixture.roof));
    let day = fixture
        .summary(roof, InsightRange::Day)
        .await
        .map_err(failed)?;
    assert_eq!(day.revenue.minor_units, day.generation_energy_wh);
    assert!(day.generation_energy_wh > 0);
    assert_eq!(day.revenue.currency_code.as_deref(), Some("EUR"));

    // The first period ends and a better paid one follows.
    let updated = insights
        .upsert_tariff(
            actor,
            system_id,
            Some(id),
            tariff("Feed-in", 1_000, 0, Some(START)),
        )
        .await
        .map_err(failed)?;
    assert_eq!(updated["id"], created["id"]);
    assert_eq!(updated["effectiveToEpochMillis"], START);
    insights
        .upsert_tariff(actor, system_id, None, tariff("New", 2_000, START, None))
        .await
        .map_err(failed)?;
    let names = |tariffs: Vec<serde_json::Value>| -> Vec<String> {
        tariffs
            .iter()
            .filter_map(|tariff| tariff["name"].as_str().map(ToOwned::to_owned))
            .collect()
    };
    let stored = insights.tariffs(actor, system_id).await.map_err(failed)?;
    assert_eq!(names(stored), ["New", "Feed-in"], "newest first");
    let day = fixture
        .summary(roof, InsightRange::Day)
        .await
        .map_err(failed)?;
    assert_eq!(day.revenue.minor_units, 2 * day.generation_energy_wh);

    // A tariff can be neither seen nor removed through another plant.
    let others = stranger
        .insights
        .tariffs(actor, stranger.system_id)
        .await
        .map_err(failed)?;
    assert_eq!(others.len(), 0);
    let foreign = stranger
        .insights
        .delete_tariff(actor, stranger.system_id, id)
        .await;
    assert!(matches!(foreign, Err(InsightApiError::NotFound)));
    insights
        .delete_tariff(actor, system_id, id)
        .await
        .map_err(failed)?;
    assert!(matches!(
        insights.delete_tariff(actor, system_id, id).await,
        Err(InsightApiError::NotFound)
    ));
    let stored = insights.tariffs(actor, system_id).await.map_err(failed)?;
    assert_eq!(names(stored), ["New"]);
    Ok(())
}

/// A month's yield is split by the cloud cover recorded in it.
async fn weather_splits_the_month(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    fixture.aggregate().await?;
    let provider_id = ProviderId::new();
    fixture
        .storage
        .operations
        .save_provider(&provider(provider_id))
        .await?;
    fixture
        .storage
        .weather
        .insert_weather_run(&weather_run(fixture.system_id, provider_id)?)
        .await?;
    let months = fixture
        .insights
        .weather_composition(UserId::new(), fixture.system_id, 2)
        .await
        .map_err(failed)?;
    assert_eq!(months.len(), 2);
    assert_eq!(months[0].generation_energy_wh, 0);
    assert_eq!(months[0].classes.len(), 0, "nothing is known of December");
    assert_eq!(months[1].generation_energy_wh, 5 * PLANT_ENERGY);
    assert_eq!(
        months[1]
            .classes
            .iter()
            .map(|class| (class.class.as_str(), class.share_basis_points))
            .collect::<Vec<_>>(),
        [
            ("clear", 5_000),
            ("partly_cloudy", 0),
            ("mostly_cloudy", 0),
            ("overcast", 5_000)
        ]
    );
    Ok(())
}

fn postgres_url() -> Option<String> {
    std::env::var("TEST_POSTGRES_URL").ok()
}

#[tokio::test]
async fn sqlite_reports_the_same_yield_in_every_resolution() -> Result<(), Box<dyn Error>> {
    series_per_equipment(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_reports_the_same_yield_in_every_resolution_when_configured()
-> Result<(), Box<dyn Error>> {
    let Some(url) = postgres_url() else {
        return Ok(());
    };
    series_per_equipment(Fixture::postgres(&url).await?).await
}

#[tokio::test]
async fn sqlite_summarises_yields_per_equipment() -> Result<(), Box<dyn Error>> {
    summaries_per_equipment(Fixture::sqlite().await?, Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_summarises_yields_per_equipment_when_configured() -> Result<(), Box<dyn Error>> {
    let Some(url) = postgres_url() else {
        return Ok(());
    };
    summaries_per_equipment(
        Fixture::postgres(&url).await?,
        Fixture::postgres(&url).await?,
    )
    .await
}

#[tokio::test]
async fn sqlite_prices_yields_with_tariffs() -> Result<(), Box<dyn Error>> {
    tariffs_price_the_yield(Fixture::sqlite().await?, Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_prices_yields_with_tariffs_when_configured() -> Result<(), Box<dyn Error>> {
    let Some(url) = postgres_url() else {
        return Ok(());
    };
    tariffs_price_the_yield(
        Fixture::postgres(&url).await?,
        Fixture::postgres(&url).await?,
    )
    .await
}

#[tokio::test]
async fn sqlite_splits_a_month_by_cloud_cover() -> Result<(), Box<dyn Error>> {
    weather_splits_the_month(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_splits_a_month_by_cloud_cover_when_configured() -> Result<(), Box<dyn Error>> {
    let Some(url) = postgres_url() else {
        return Ok(());
    };
    weather_splits_the_month(Fixture::postgres(&url).await?).await
}

fn reading(system_id: SystemId, id: ObservationId, measured_at: i64) -> StoredObservation {
    StoredObservation {
        id,
        system_id,
        measured_at,
        received_at: measured_at,
        source_kind: "modern_api".to_owned(),
        source_identity: "yields-test".to_owned(),
        idempotency_identity: Some(format!("yields-test:{id}")),
        quality_flags: 0,
        generation_power_watts: Some(100),
        generation_energy_wh: Some(PLANT_ENERGY),
        consumption_power_watts: None,
        consumption_energy_wh: None,
        provenance: json!({}),
        canonical_hash: *blake3::hash(id.as_uuid().as_bytes()).as_bytes(),
        version: 1,
        data_source_id: None,
        measurements: StoredMeasurements {
            net_grid_power_watts: Some(-400),
            battery_power_watts: Some(250),
            battery_state_basis_points: Some(6_250),
            temperature_millidegrees_c: Some(21_500),
            ..StoredMeasurements::default()
        },
    }
}

fn system(id: SystemId) -> SystemConfigurationRecord {
    SystemConfigurationRecord {
        id,
        name: "Yields".to_owned(),
        description: String::new(),
        timezone: "Europe/Berlin".to_owned(),
        visibility: "private".to_owned(),
        lifecycle: "active".to_owned(),
        status_interval_seconds: STEP / 1_000,
        power_calculation_mode: "reported".to_owned(),
        net_calculation_mode: "separate_flows".to_owned(),
        created_at: START,
        updated_at: START,
    }
}

fn inverter(system_id: SystemId, name: &str) -> InverterRecord {
    InverterRecord {
        id: InverterId::new(),
        system_id,
        name: name.to_owned(),
        manufacturer: None,
        model: None,
        serial_reference: None,
        rated_power_watts: None,
        catalog_entry_id: None,
        catalog_revision: None,
        value_provenance: EquipmentValueProvenance::Manual,
        specification_snapshot: None,
        effective_from: 0,
        effective_to: None,
        created_at: 1,
        updated_at: 1,
        firmware_version: None,
        firmware_changed_at: None,
        trackers: Vec::new(),
        strings: Vec::new(),
    }
}

fn string(inverter_id: InverterId, name: &str) -> PvStringRecord {
    PvStringRecord {
        id: StringId::new(),
        inverter_id,
        name: name.to_owned(),
        tracker_number: None,
        panel_count: Some(10),
        panel_manufacturer: None,
        panel_model: None,
        rated_power_watts: Some(4_000),
        module_catalog_entry_id: None,
        module_catalog_revision: None,
        value_provenance: EquipmentValueProvenance::Manual,
        module_specification_snapshot: None,
        module_peak_power_watts: Some(400),
        total_peak_power_watts: Some(4_000),
        orientation_degrees: None,
        tilt_degrees: None,
        temperature_coefficient_ppm_per_celsius: None,
        shading: Vec::new(),
        effective_from: 0,
        effective_to: None,
        created_at: 1,
        updated_at: 1,
    }
}

fn provider(id: ProviderId) -> ProviderRecord {
    ProviderRecord {
        id,
        provider_kind: "weather".to_owned(),
        name: "Weather".to_owned(),
        enabled: true,
        endpoint_url: Some("https://weather.example.test".to_owned()),
        credential_secret_ref: None,
        configuration: json!({}),
        license_metadata: json!({"license": "fixture"}),
        circuit_state: "closed".to_owned(),
        created_at: 1,
        updated_at: 1,
    }
}

/// Two hours of weather: a clear one and an overcast one.
fn weather_run(
    system_id: SystemId,
    provider_id: ProviderId,
) -> Result<WeatherRunRecord, Box<dyn Error>> {
    let at = |offset: i64| UtcTimestamp::from_epoch_millis(START + offset);
    let point = |start: i64, cover: u16| -> Result<NormalizedWeatherPoint, Box<dyn Error>> {
        Ok(NormalizedWeatherPoint {
            interval: TimeRange::new(at(start)?, at(start + HOUR)?)?,
            irradiance: IrradiancePoint {
                global_horizontal: Some(EstimateRange::without_uncertainty(
                    WattsPerSquareMetre::new(500),
                )),
                direct_normal: None,
                diffuse_horizontal: None,
                plane_of_array: None,
            },
            ambient_temperature: None,
            wind_speed: None,
            cloud_cover: Some(UnsignedBasisPoints::new(cover)?),
        })
    };
    Ok(WeatherRunRecord {
        system_id,
        source_run_key: format!("run-{system_id}"),
        run: NormalizedWeatherRun {
            id: WeatherDataRunId::new(),
            kind: WeatherDataKind::Forecast,
            issued_at: Some(at(-HOUR)?),
            valid_range: TimeRange::new(at(0)?, at(2 * HOUR)?)?,
            resolution_seconds: 3_600,
            spatial_coverage: SpatialCoverage::Point(GeographicPoint {
                latitude_microdegrees: 52_520_000,
                longitude_microdegrees: 13_405_000,
            }),
            provenance: WeatherDataProvenance {
                provider_id,
                adapter: "fixture-v1".to_owned(),
                source_url: Url::parse("https://weather.example.test/run")?,
                license_identifier: "fixture".to_owned(),
                attribution: "Weather fixture".to_owned(),
                fetched_at: at(10 - HOUR)?,
            },
            points: vec![point(0, 1_000)?, point(HOUR, 9_000)?],
        },
        retention_class: ForecastRetentionClass::Working,
        retain_until: None,
        referenced_at: None,
        created_at: START - HOUR + 20,
    })
}

async fn seed_account(management: &dyn ManagementRepository) -> Result<AccountId, Box<dyn Error>> {
    let owner = UserId::new();
    let account_id = AccountId::new();
    management
        .save_user(&UserRecord {
            id: owner,
            email: format!("owner-{owner}@example.test"),
            display_name: "Owner".to_owned(),
            status: "active".to_owned(),
            created_at: START,
            updated_at: START,
        })
        .await?;
    management
        .save_account(&AccountRecord {
            id: account_id,
            slug: format!("yields-{account_id}"),
            display_name: "Yields".to_owned(),
            status: "active".to_owned(),
            created_by: Some(owner),
            created_at: START,
            updated_at: START,
        })
        .await?;
    management
        .save_membership(&MembershipRecord {
            id: MembershipId::new(),
            account_id,
            user_id: owner,
            status: "active".to_owned(),
            joined_at: Some(START),
            created_at: START,
            updated_at: START,
        })
        .await?;
    Ok(account_id)
}

struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> UtcTimestamp {
        UtcTimestamp::from_epoch_millis(NOW).unwrap_or_else(|_| unreachable!())
    }
}
