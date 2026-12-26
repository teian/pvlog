//! Aggregates of bound measurement channels, on both databases.

use std::{error::Error, sync::Arc};

use pvlog::{
    analytics::StorageAnalyticsApi,
    channel_aggregation::rebuild_channel_rollups,
    channels::{StorageChannelApi, channel_repository},
};
use pvlog_api::{
    ChannelAggregateQuery, ChannelAggregateResponse, ChannelApiError, ChannelApiUseCases as _,
};
use pvlog_application::{Clock, DataQualityKind, ModernAnalyticsUseCases as _};
use pvlog_domain::{
    AccountId, ChannelId, EquipmentId, EquipmentValueProvenance, InverterId, MembershipId,
    ObservationId, QualityFlags, StringId, SystemId, UserId, UtcTimestamp,
};
use pvlog_storage::{
    AccountConfigurationRepository, AccountRecord, ChannelBindingRecord, ChannelRegistration,
    ChannelRepository, DatabaseTarget, EquipmentRecord, InverterRecord, ManagementRepository,
    MembershipRecord, PostgresAccountConfigurationRepository, PostgresManagementRepository,
    PostgresTelemetryRepository, PvStringRecord, SqliteAccountConfigurationRepository,
    SqliteManagementRepository, SqliteSystemPoolConfig, SqliteSystemPoolRouter,
    SqliteSystemProvisioner, SqliteTelemetryRepository, StoredMeasurements, StoredObservation,
    SystemConfigurationRecord, SystemRegistryRecord, TelemetryRepository, UserRecord,
    apply_migrations,
};
use tempfile::TempDir;
use uuid::Uuid;

/// 2027-01-15 09:00 in Berlin, the start of a quarter hour.
const START: i64 = 1_800_000_000_000;
const MINUTE: i64 = 60_000;
const DAY: i64 = 24 * 60 * MINUTE;
/// Local midnight of the first day and of the year, in Berlin.
const FIRST_DAY: i64 = START - 9 * 60 * MINUTE;
const YEAR: i64 = FIRST_DAY - 14 * DAY;

/// One system with an inverter, its channel storage and its readings.
struct Fixture {
    channels: Box<dyn ChannelRepository>,
    telemetry: Box<dyn TelemetryRepository>,
    configuration: Box<dyn AccountConfigurationRepository>,
    api: StorageChannelApi,
    analytics: StorageAnalyticsApi,
    owner: UserId,
    system_id: SystemId,
    inverter: Uuid,
    _directory: Option<TempDir>,
}

impl Fixture {
    async fn sqlite() -> Result<Self, Box<dyn Error>> {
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
        let (account_id, owner) = seed_account(management.as_ref(), "active").await?;
        let system_id = SystemId::new();
        SqliteSystemProvisioner::new(management_path.clone(), systems_dir.clone())
            .provision(system_id, account_id)
            .await?;
        let router = SqliteSystemPoolRouter::new(
            management_path,
            systems_dir,
            SqliteSystemPoolConfig::default(),
        )?;
        let account = router.route(system_id).await?;
        let roof = inverter(system_id);
        let configuration = SqliteAccountConfigurationRepository::new(account.clone());
        configuration.save_system(&system(system_id)).await?;
        configuration.save_inverter_aggregate(&roof).await?;
        Self::assemble(
            target,
            management,
            Box::new(SqliteTelemetryRepository::new(account)),
            Box::new(configuration),
            account_id,
            owner,
            system_id,
            &roof,
            Some(directory),
        )
        .await
    }

    async fn postgres(url: String) -> Result<Self, Box<dyn Error>> {
        let target = DatabaseTarget::Postgres { url: url.clone() };
        apply_migrations(&target).await?;
        let management: Arc<dyn ManagementRepository> =
            Arc::new(PostgresManagementRepository::new(url.clone()));
        let (account_id, owner) = seed_account(management.as_ref(), "active").await?;
        let system_id = SystemId::new();
        let roof = inverter(system_id);
        let configuration = PostgresAccountConfigurationRepository::new(url.clone(), account_id);
        configuration.save_system(&system(system_id)).await?;
        configuration.save_inverter_aggregate(&roof).await?;
        Self::assemble(
            target,
            management,
            Box::new(PostgresTelemetryRepository::new(url, account_id)),
            Box::new(configuration),
            account_id,
            owner,
            system_id,
            &roof,
            None,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    async fn assemble(
        target: DatabaseTarget,
        management: Arc<dyn ManagementRepository>,
        telemetry: Box<dyn TelemetryRepository>,
        configuration: Box<dyn AccountConfigurationRepository>,
        account_id: AccountId,
        owner: UserId,
        system_id: SystemId,
        roof: &InverterRecord,
        directory: Option<TempDir>,
    ) -> Result<Self, Box<dyn Error>> {
        management
            .save_system_registry(&SystemRegistryRecord {
                system_id,
                account_id,
                created_at: START,
                updated_at: START,
            })
            .await?;
        Ok(Self {
            channels: channel_repository(&target, management.as_ref(), system_id)
                .await
                .ok_or("channel storage is unavailable")?,
            telemetry,
            configuration,
            analytics: StorageAnalyticsApi::new(
                target.clone(),
                Arc::clone(&management),
                Arc::new(FixedClock),
            ),
            owner,
            api: StorageChannelApi::new(target, management, Arc::new(FixedClock)),
            system_id,
            inverter: roof.id.as_uuid(),
            _directory: directory,
        })
    }

    /// Registers a channel and binds it.
    async fn channel(
        &self,
        key: &str,
        data_type: &str,
        unit: &str,
        aggregation: &str,
        target: Option<(&str, Option<Uuid>)>,
    ) -> Result<ChannelId, Box<dyn Error>> {
        let registered = self
            .channels
            .register_channel(
                self.system_id,
                &ChannelRegistration {
                    channel_key: key.to_owned(),
                    display_name: key.to_owned(),
                    data_type: data_type.to_owned(),
                    unit: unit.to_owned(),
                    scale: 0,
                    aggregation: aggregation.to_owned(),
                    source_profile: None,
                },
                START,
            )
            .await?;
        if let Some((target_kind, target_id)) = target {
            self.bind(key, target_kind, target_id).await?;
        }
        Ok(registered.id)
    }

    async fn bind(
        &self,
        key: &str,
        target_kind: &str,
        target_id: Option<Uuid>,
    ) -> Result<(), Box<dyn Error>> {
        self.channels
            .bind_channel(
                self.system_id,
                key,
                &ChannelBindingRecord {
                    target_kind: target_kind.to_owned(),
                    target_id,
                    display_name: None,
                    aggregation: None,
                },
                START,
            )
            .await?
            .ok_or("the channel is known")?;
        Ok(())
    }

    /// Stores one reading with the given channel values.
    async fn reading(
        &self,
        measured_at: i64,
        received_at: i64,
        values: &[(ChannelId, i64)],
    ) -> Result<(), Box<dyn Error>> {
        self.marked_reading(measured_at, received_at, values, QualityFlags::NONE)
            .await
    }

    /// Stores one reading with the given channel values and quality marks.
    async fn marked_reading(
        &self,
        measured_at: i64,
        received_at: i64,
        values: &[(ChannelId, i64)],
        quality: QualityFlags,
    ) -> Result<(), Box<dyn Error>> {
        let id = ObservationId::new();
        self.telemetry
            .insert_observation(&StoredObservation {
                id,
                system_id: self.system_id,
                measured_at,
                received_at,
                source_kind: "modern_api".to_owned(),
                source_identity: "aggregates-test".to_owned(),
                idempotency_identity: Some(format!("aggregates-test:{id}")),
                quality_flags: i32::from(quality.bits()),
                generation_power_watts: None,
                generation_energy_wh: None,
                consumption_power_watts: None,
                consumption_energy_wh: None,
                provenance: serde_json::json!({}),
                canonical_hash: *blake3::hash(id.as_uuid().as_bytes()).as_bytes(),
                version: 1,
                data_source_id: None,
                measurements: StoredMeasurements::default(),
            })
            .await?;
        self.channels
            .write_channel_values(id, measured_at, values, received_at)
            .await?;
        Ok(())
    }

    fn inverter_id(&self) -> Result<InverterId, pvlog_domain::IdentifierError> {
        InverterId::from_uuid(self.inverter)
    }

    /// Runs one aggregation pass and reports how many rows it wrote.
    async fn rebuild(&self) -> Result<u64, Box<dyn Error>> {
        Ok(rebuild_channel_rollups(self.channels.as_ref(), self.system_id, START).await?)
    }

    /// The aggregates of the channels bound to a target, as the API returns them.
    async fn aggregates(
        &self,
        target_kind: &str,
        target_id: Option<Uuid>,
        resolution: &str,
    ) -> Result<Vec<ChannelAggregateResponse>, Box<dyn Error>> {
        self.api
            .aggregates(
                self.system_id,
                ChannelAggregateQuery {
                    target_kind: target_kind.to_owned(),
                    target_id,
                    resolution: resolution.to_owned(),
                    from: YEAR,
                    to: YEAR + 366 * DAY,
                },
            )
            .await
            .map_err(|error: ChannelApiError| format!("aggregates failed: {error:?}").into())
    }
}

/// `(bucket start, value, minimum, maximum, points)` of one channel's buckets.
fn buckets(
    aggregates: &[ChannelAggregateResponse],
    key: &str,
) -> Vec<(i64, Option<i64>, i64, i64, i64)> {
    aggregates
        .iter()
        .filter(|channel| channel.channel_key == key)
        .flat_map(|channel| &channel.buckets)
        .map(|bucket| {
            (
                bucket.start_epoch_millis,
                bucket.value,
                bucket.minimum,
                bucket.maximum,
                bucket.point_count,
            )
        })
        .collect()
}

fn keys(aggregates: &[ChannelAggregateResponse]) -> Vec<&str> {
    aggregates
        .iter()
        .map(|channel| channel.channel_key.as_str())
        .collect()
}

#[allow(clippy::too_many_lines)]
async fn bound_channels_are_aggregated(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    let on_inverter = Some(("inverter", Some(fixture.inverter)));
    let power = fixture
        .channel("inv.1.ac.l1.power", "integer", "W", "mean", on_inverter)
        .await?;
    let temperature = fixture
        .channel("inv.1.temperature", "integer", "m°C", "max", on_inverter)
        .await?;
    let lifetime = fixture
        .channel(
            "inv.1.energy.lifetime",
            "counter",
            "Wh",
            "counter_delta",
            on_inverter,
        )
        .await?;
    let status = fixture
        .channel("inv.1.status", "integer", "code", "last", on_inverter)
        .await?;
    let meter = fixture
        .channel(
            "meter.energy",
            "integer",
            "Wh",
            "sum",
            Some(("plant", None)),
        )
        .await?;
    let spare = fixture
        .channel("spare", "integer", "W", "mean", None)
        .await?;

    // Two readings in the first quarter hour, one in the second, one a day later.
    for (offset, watts, millidegrees, counter, code, watt_hours) in [
        (0, 1_000, 41_000, 10_000, 307, 80),
        (5 * MINUTE, 2_000, 43_500, 10_100, 307, 160),
        (15 * MINUTE, 4_000, 42_000, 10_250, 455, 320),
        (DAY, 600, -3_000, 50, 307, 40),
    ] {
        fixture
            .reading(
                START + offset,
                START + offset,
                &[
                    (power, watts),
                    (temperature, millidegrees),
                    (lifetime, counter),
                    (status, code),
                    (meter, watt_hours),
                    (spare, 9_999),
                ],
            )
            .await?;
    }
    assert!(fixture.rebuild().await? > 0);

    // The inverter's aggregates hold its four channels, each by its own kind.
    let quarters = fixture
        .aggregates("inverter", Some(fixture.inverter), "fifteen_minute")
        .await?;
    assert_eq!(
        keys(&quarters),
        vec![
            "inv.1.ac.l1.power",
            "inv.1.energy.lifetime",
            "inv.1.status",
            "inv.1.temperature"
        ]
    );
    assert_eq!(
        buckets(&quarters, "inv.1.ac.l1.power"),
        vec![
            (START, Some(1_500), 1_000, 2_000, 2),
            (START + 15 * MINUTE, Some(4_000), 4_000, 4_000, 1),
            (START + DAY, Some(600), 600, 600, 1),
        ]
    );
    let days = fixture
        .aggregates("inverter", Some(fixture.inverter), "day")
        .await?;
    assert_eq!(
        buckets(&days, "inv.1.ac.l1.power"),
        vec![
            // (1000 + 2000 + 4000) / 3, rounded.
            (FIRST_DAY, Some(2_333), 1_000, 4_000, 3),
            (FIRST_DAY + DAY, Some(600), 600, 600, 1),
        ]
    );
    assert_eq!(
        buckets(&days, "inv.1.temperature"),
        vec![
            (FIRST_DAY, Some(43_500), 41_000, 43_500, 3),
            (FIRST_DAY + DAY, Some(-3_000), -3_000, -3_000, 1),
        ]
    );
    assert_eq!(
        buckets(&days, "inv.1.status"),
        vec![
            (FIRST_DAY, Some(455), 307, 455, 3),
            (FIRST_DAY + DAY, Some(307), 307, 307, 1),
        ]
    );
    // The counter grew by 100 and 150 on the first day; its first value has
    // no predecessor. The lower value of the second day is a reset.
    assert_eq!(
        buckets(&days, "inv.1.energy.lifetime"),
        vec![
            (FIRST_DAY, Some(250), 10_000, 10_250, 3),
            (FIRST_DAY + DAY, Some(0), 50, 50, 1),
        ]
    );
    assert_eq!(
        buckets(&quarters, "inv.1.energy.lifetime")
            .iter()
            .map(|bucket| bucket.1)
            .collect::<Vec<_>>(),
        vec![Some(100), Some(150), Some(0)]
    );
    // Months and years follow the local calendar and are merged from the days.
    for resolution in ["month", "year"] {
        let coarse = fixture
            .aggregates("inverter", Some(fixture.inverter), resolution)
            .await?;
        assert_eq!(
            buckets(&coarse, "inv.1.ac.l1.power"),
            vec![(YEAR, Some(1_900), 600, 4_000, 4)],
            "{resolution}"
        );
        assert_eq!(
            buckets(&coarse, "inv.1.energy.lifetime"),
            vec![(YEAR, Some(250), 50, 10_250, 4)],
            "{resolution}"
        );
    }
    // The system's own channel is aggregated at the system, the unassigned one nowhere.
    let plant = fixture.aggregates("plant", None, "day").await?;
    assert_eq!(keys(&plant), vec!["meter.energy"]);
    assert_eq!(
        buckets(&plant, "meter.energy"),
        vec![
            (FIRST_DAY, Some(560), 80, 320, 3),
            (FIRST_DAY + DAY, Some(40), 40, 40, 1),
        ]
    );
    assert_eq!(
        fixture
            .channels
            .channel_rollup_buckets(spare, "day", YEAR, YEAR + 366 * DAY)
            .await?,
        [] as [pvlog_storage::ChannelRollupRecord; 0]
    );

    // Nothing new, nothing to do.
    assert_eq!(fixture.rebuild().await?, 0);

    // A later reading updates the buckets it falls into and no others.
    fixture
        .reading(
            START + 20 * MINUTE,
            START + 2 * DAY,
            &[(power, 6_000), (lifetime, 10_400)],
        )
        .await?;
    assert!(fixture.rebuild().await? > 0);
    let days = fixture
        .aggregates("inverter", Some(fixture.inverter), "day")
        .await?;
    assert_eq!(
        buckets(&days, "inv.1.ac.l1.power"),
        vec![
            (FIRST_DAY, Some(3_250), 1_000, 6_000, 4),
            (FIRST_DAY + DAY, Some(600), 600, 600, 1),
        ]
    );
    assert_eq!(
        buckets(&days, "inv.1.energy.lifetime")[0],
        (FIRST_DAY, Some(400), 10_000, 10_400, 4)
    );
    assert_eq!(buckets(&days, "inv.1.temperature").len(), 2);
    // A reading received in the same instant as the newest one is not missed.
    fixture
        .reading(START + 25 * MINUTE, START + 2 * DAY, &[(power, 250)])
        .await?;
    assert!(fixture.rebuild().await? > 0);
    assert_eq!(fixture.rebuild().await?, 0);
    let days = fixture
        .aggregates("inverter", Some(fixture.inverter), "day")
        .await?;
    assert_eq!(
        buckets(&days, "inv.1.ac.l1.power")[0],
        (FIRST_DAY, Some(2_650), 250, 6_000, 5)
    );

    // Rebinding takes the channel out of the inverter's aggregates at once
    // and rebuilds its whole history under the new target.
    fixture.bind("inv.1.ac.l1.power", "plant", None).await?;
    let days = fixture
        .aggregates("inverter", Some(fixture.inverter), "day")
        .await?;
    assert_eq!(
        buckets(&days, "inv.1.ac.l1.power"),
        [] as [(i64, std::option::Option<i64>, i64, i64, i64); 0]
    );
    assert_eq!(buckets(&days, "inv.1.temperature").len(), 2);
    assert!(fixture.rebuild().await? > 0);
    let plant = fixture.aggregates("plant", None, "day").await?;
    assert_eq!(keys(&plant), vec!["inv.1.ac.l1.power", "meter.energy"]);
    assert_eq!(
        buckets(&plant, "inv.1.ac.l1.power"),
        vec![
            (FIRST_DAY, Some(2_650), 250, 6_000, 5),
            (FIRST_DAY + DAY, Some(600), 600, 600, 1),
        ]
    );
    assert_eq!(
        buckets(
            &fixture.aggregates("plant", None, "year").await?,
            "inv.1.ac.l1.power"
        ),
        vec![(YEAR, Some(2_308), 250, 6_000, 6)]
    );
    let days = fixture
        .aggregates("inverter", Some(fixture.inverter), "day")
        .await?;
    assert_eq!(
        buckets(&days, "inv.1.ac.l1.power"),
        [] as [(i64, std::option::Option<i64>, i64, i64, i64); 0]
    );

    // An unassigned or retired channel keeps its values and has no aggregates.
    fixture
        .bind("inv.1.ac.l1.power", "unassigned", None)
        .await?;
    fixture
        .channels
        .retire_channel(fixture.system_id, "meter.energy", START)
        .await?;
    assert_eq!(fixture.rebuild().await?, 0);
    assert!(fixture.aggregates("plant", None, "day").await?.is_empty());
    assert_eq!(
        fixture
            .channels
            .channel_values(power, START, START + 3 * DAY)
            .await?
            .len(),
        6
    );
    Ok(())
}

/// History of several local years is built one year after another; a counter
/// carries its last value of one year over to the first bucket of the next.
async fn history_of_several_years_is_aggregated(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    let on_inverter = Some(("inverter", Some(fixture.inverter)));
    let lifetime = fixture
        .channel(
            "inv.1.energy.lifetime",
            "counter",
            "Wh",
            "counter_delta",
            on_inverter,
        )
        .await?;
    let power = fixture
        .channel("inv.1.ac.l1.power", "integer", "W", "mean", on_inverter)
        .await?;
    // Weeks before, the last minutes of the year before, and the first
    // minutes of the year.
    for (measured_at, counter, watts) in [
        (YEAR - 40 * DAY, 1_000, 100),
        (YEAR - 10 * MINUTE, 1_500, 200),
        (YEAR + 5 * MINUTE, 1_600, 300),
        (YEAR + 10 * MINUTE, 1_650, 500),
    ] {
        fixture
            .reading(measured_at, START, &[(lifetime, counter), (power, watts)])
            .await?;
    }
    assert!(fixture.rebuild().await? > 0);
    assert_eq!(fixture.rebuild().await?, 0);

    let last_day = fixture
        .channels
        .channel_rollup_buckets(lifetime, "day", YEAR - DAY, YEAR)
        .await?;
    assert_eq!(
        last_day
            .iter()
            .map(|day| (day.bucket_start, day.point_count, day.counter_delta))
            .collect::<Vec<_>>(),
        vec![(YEAR - DAY, 1, Some(500))]
    );
    let days = fixture
        .aggregates("inverter", Some(fixture.inverter), "day")
        .await?;
    assert_eq!(
        buckets(&days, "inv.1.energy.lifetime"),
        vec![(YEAR, Some(150), 1_600, 1_650, 2)]
    );
    assert_eq!(
        buckets(&days, "inv.1.ac.l1.power"),
        vec![(YEAR, Some(400), 300, 500, 2)]
    );
    let years = fixture
        .aggregates("inverter", Some(fixture.inverter), "year")
        .await?;
    assert_eq!(
        buckets(&years, "inv.1.energy.lifetime"),
        vec![(YEAR, Some(150), 1_600, 1_650, 2)]
    );
    // Every local year with a value has its own year bucket.
    assert_eq!(
        fixture
            .channels
            .channel_rollup_buckets(lifetime, "year", YEAR - 366 * DAY, YEAR + 366 * DAY)
            .await?
            .len(),
        2
    );
    Ok(())
}

/// Distinct reporting buckets count once, and correction candidates retain their versions.
async fn quality_review_counts_intervals(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    let mut system = system(fixture.system_id);
    system.status_interval_seconds = 60;
    fixture.configuration.save_system(&system).await?;
    fixture.reading(START, START, &[]).await?;
    fixture.reading(START + 1_000, START + 1_000, &[]).await?;
    fixture
        .reading(START + 2 * MINUTE, START + 2 * MINUTE, &[])
        .await?;
    let review = fixture
        .analytics
        .quality_review(fixture.owner, fixture.system_id, START, START + 3 * MINUTE)
        .await?;
    assert_eq!(review.expected_interval_millis, MINUTE);
    assert_eq!(review.expected_intervals, 3);
    assert_eq!(review.measured_intervals, 2);
    assert_eq!(review.observations.len(), 3);
    assert_eq!(
        review.observations[0].measured_at_epoch_millis,
        START + 2 * MINUTE
    );
    assert_eq!(review.observations[0].version, 1);
    assert!(
        fixture
            .analytics
            .quality_review(UserId::new(), fixture.system_id, START, START + MINUTE)
            .await
            .is_err()
    );
    Ok(())
}

/// Where a value came from does not make a reading suspect; only the mark does.
async fn only_marked_readings_are_suspect(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    for (step, quality) in [
        QualityFlags::NONE,
        QualityFlags::DERIVED,
        QualityFlags::ESTIMATED,
        QualityFlags::CORRECTED,
        QualityFlags::SUSPECT | QualityFlags::DERIVED,
    ]
    .into_iter()
    .enumerate()
    {
        let at = START + i64::try_from(step)? * MINUTE;
        fixture.marked_reading(at, at, &[], quality).await?;
    }
    let suspect = fixture
        .analytics
        .data_quality(fixture.owner, fixture.system_id, START, START + 5 * MINUTE)
        .await?
        .into_iter()
        .filter(|issue| issue.kind == DataQualityKind::SuspectObservation)
        .map(|issue| issue.start_epoch_millis)
        .collect::<Vec<_>>();
    assert_eq!(suspect, vec![START + 4 * MINUTE]);
    Ok(())
}

#[tokio::test]
async fn sqlite_only_marked_readings_are_suspect() -> Result<(), Box<dyn Error>> {
    only_marked_readings_are_suspect(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_only_marked_readings_are_suspect_when_configured() -> Result<(), Box<dyn Error>> {
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    only_marked_readings_are_suspect(Fixture::postgres(url).await?).await
}

#[tokio::test]
async fn sqlite_quality_review_counts_intervals() -> Result<(), Box<dyn Error>> {
    quality_review_counts_intervals(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_quality_review_counts_intervals_when_configured() -> Result<(), Box<dyn Error>> {
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    quality_review_counts_intervals(Fixture::postgres(url).await?).await
}

#[tokio::test]
async fn sqlite_aggregates_history_of_several_years() -> Result<(), Box<dyn Error>> {
    history_of_several_years_is_aggregated(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_aggregates_history_of_several_years_when_configured() -> Result<(), Box<dyn Error>>
{
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    history_of_several_years_is_aggregated(Fixture::postgres(url).await?).await
}

#[tokio::test]
async fn sqlite_aggregates_generic_targets() -> Result<(), Box<dyn Error>> {
    generic_targets_are_aggregated(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_aggregates_generic_targets_when_configured() -> Result<(), Box<dyn Error>> {
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    generic_targets_are_aggregated(Fixture::postgres(url).await?).await
}

#[tokio::test]
async fn sqlite_aggregates_bound_channels_and_rebuilds_on_rebinding() -> Result<(), Box<dyn Error>>
{
    bound_channels_are_aggregated(Fixture::sqlite().await?).await
}

#[tokio::test]
async fn postgres_aggregates_bound_channels_and_rebuilds_on_rebinding_when_configured()
-> Result<(), Box<dyn Error>> {
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    bound_channels_are_aggregated(Fixture::postgres(url).await?).await
}

/// Meter, battery and tracker targets aggregate their bound channels
/// independently of string configuration, and rebinding rebuilds them.
#[allow(clippy::too_many_lines)]
async fn generic_targets_are_aggregated(fixture: Fixture) -> Result<(), Box<dyn Error>> {
    let meter = EquipmentId::new();
    let battery = EquipmentId::new();
    // Bind a meter, a battery and a tracker channel to equipment records.
    fixture
        .configuration
        .save_equipment(&EquipmentRecord {
            id: meter,
            system_id: fixture.system_id,
            equipment_kind: "meter".to_owned(),
            name: "Grid meter".to_owned(),
            manufacturer: Some("Eastron".to_owned()),
            model: Some("SDM630".to_owned()),
            serial_reference: Some("M1".to_owned()),
            capacity_watts: None,
            meter_role: Some("grid".to_owned()),
            battery_capacity_wh: None,
            effective_from: 0,
            effective_to: None,
            configuration: serde_json::json!({}),
            created_at: 1,
            updated_at: 1,
        })
        .await?;
    fixture
        .configuration
        .save_equipment(&EquipmentRecord {
            id: battery,
            system_id: fixture.system_id,
            equipment_kind: "battery".to_owned(),
            name: "House battery".to_owned(),
            manufacturer: Some("BYD".to_owned()),
            model: Some("HVS".to_owned()),
            serial_reference: Some("B1".to_owned()),
            capacity_watts: None,
            meter_role: None,
            battery_capacity_wh: Some(10_240),
            effective_from: 0,
            effective_to: None,
            configuration: serde_json::json!({}),
            created_at: 1,
            updated_at: 1,
        })
        .await?;
    let meter_power = fixture
        .channel(
            "meter.M1.ac.power",
            "integer",
            "W",
            "mean",
            Some(("meter", Some(meter.as_uuid()))),
        )
        .await?;
    let battery_soc = fixture
        .channel(
            "battery.B1.soc",
            "integer",
            "‰",
            "last",
            Some(("battery", Some(battery.as_uuid()))),
        )
        .await?;
    // A tracker exists without any string configuration on its inverter.
    let tracker_id = Uuid::now_v7();
    fixture
        .configuration
        .save_inverter_aggregate(&InverterRecord {
            id: fixture.inverter_id()?,
            system_id: fixture.system_id,
            name: "Roof".to_owned(),
            manufacturer: None,
            model: None,
            serial_reference: Some("1".to_owned()),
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
            trackers: vec![pvlog_storage::InverterTrackerRecord {
                id: tracker_id,
                inverter_id: InverterId::from_uuid(fixture.inverter)?,
                tracker_number: 3,
            }],
            strings: Vec::new(),
        })
        .await?;
    let tracker_power = fixture
        .channel(
            "inv.1.mppt.3.power",
            "integer",
            "W",
            "mean",
            Some(("tracker", Some(tracker_id))),
        )
        .await?;

    for (offset, watts, percent, tracker_watts) in
        [(0, 2_100, 815, 1_100), (15 * MINUTE, 2_400, 810, 1_200)]
    {
        fixture
            .reading(
                START + offset,
                START + offset,
                &[
                    (meter_power, watts),
                    (battery_soc, percent),
                    (tracker_power, tracker_watts),
                ],
            )
            .await?;
    }
    assert!(fixture.rebuild().await? > 0);

    let meter_aggregates = fixture
        .aggregates("meter", Some(meter.as_uuid()), "day")
        .await?;
    assert_eq!(keys(&meter_aggregates), vec!["meter.M1.ac.power"]);
    assert_eq!(
        buckets(&meter_aggregates, "meter.M1.ac.power"),
        vec![(FIRST_DAY, Some(2_250), 2_100, 2_400, 2)]
    );
    let battery_aggregates = fixture
        .aggregates("battery", Some(battery.as_uuid()), "day")
        .await?;
    assert_eq!(
        buckets(&battery_aggregates, "battery.B1.soc"),
        vec![(FIRST_DAY, Some(810), 810, 815, 2)]
    );
    let tracker_aggregates = fixture
        .aggregates("tracker", Some(tracker_id), "day")
        .await?;
    assert_eq!(keys(&tracker_aggregates), vec!["inv.1.mppt.3.power"]);
    assert_eq!(
        buckets(&tracker_aggregates, "inv.1.mppt.3.power"),
        vec![(FIRST_DAY, Some(1_150), 1_100, 1_200, 2)]
    );

    // Rebinding the meter channel to the plant rebuilds the affected
    // aggregates: the meter has none, the plant holds the channel.
    fixture.bind("meter.M1.ac.power", "plant", None).await?;
    assert!(fixture.rebuild().await? > 0);
    assert!(
        fixture
            .aggregates("meter", Some(meter.as_uuid()), "day")
            .await?
            .is_empty()
    );
    let plant = fixture.aggregates("plant", None, "day").await?;
    assert_contains_key(&plant, "meter.M1.ac.power");

    // The battery channel is not a meter channel.
    assert!(matches!(
        fixture
            .channels
            .bind_channel(
                fixture.system_id,
                "battery.B1.soc",
                &ChannelBindingRecord {
                    target_kind: "meter".to_owned(),
                    target_id: Some(battery.as_uuid()),
                    display_name: None,
                    aggregation: None,
                },
                START,
            )
            .await,
        Err(pvlog_storage::AccountRepositoryError::InvalidRecord(
            "channel target"
        ))
    ));
    // A meter id cannot be bound to a battery target either.
    assert!(matches!(
        fixture
            .channels
            .bind_channel(
                fixture.system_id,
                "meter.M1.ac.power",
                &ChannelBindingRecord {
                    target_kind: "battery".to_owned(),
                    target_id: Some(meter.as_uuid()),
                    display_name: None,
                    aggregation: None,
                },
                START,
            )
            .await,
        Err(pvlog_storage::AccountRepositoryError::InvalidRecord(
            "channel target"
        ))
    ));
    Ok(())
}

fn assert_contains_key(aggregates: &[ChannelAggregateResponse], key: &str) {
    assert!(
        aggregates.iter().any(|channel| channel.channel_key == key),
        "{key} is missing from the aggregates"
    );
}

async fn seed_account(
    management: &dyn ManagementRepository,
    account_status: &str,
) -> Result<(AccountId, UserId), Box<dyn Error>> {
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
            slug: format!("aggregates-{account_id}"),
            display_name: "Aggregates".to_owned(),
            status: account_status.to_owned(),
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
    Ok((account_id, owner))
}

fn system(id: SystemId) -> SystemConfigurationRecord {
    SystemConfigurationRecord {
        id,
        name: "Aggregates".to_owned(),
        description: String::new(),
        timezone: "Europe/Berlin".to_owned(),
        visibility: "private".to_owned(),
        lifecycle: "active".to_owned(),
        status_interval_seconds: 300,
        power_calculation_mode: "reported".to_owned(),
        net_calculation_mode: "separate_flows".to_owned(),
        created_at: START,
        updated_at: START,
    }
}

fn inverter(system_id: SystemId) -> InverterRecord {
    let inverter_id = InverterId::new();
    InverterRecord {
        id: inverter_id,
        system_id,
        name: "Roof".to_owned(),
        manufacturer: None,
        model: None,
        serial_reference: Some("1".to_owned()),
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
        strings: vec![PvStringRecord {
            id: StringId::new(),
            inverter_id,
            name: "South".to_owned(),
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
        }],
    }
}

struct FixedClock;

impl Clock for FixedClock {
    fn now(&self) -> UtcTimestamp {
        UtcTimestamp::from_epoch_millis(START).unwrap_or_else(|_| unreachable!())
    }
}
