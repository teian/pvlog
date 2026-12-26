//! Shared hot telemetry, idempotency, correction, and isolation contracts.

use std::{error::Error, time::SystemTime};

use pvlog_domain::{
    AccountId, AuditEventId, CorrectionId, ObservationId, RequestId, SystemId, UserId,
};
use pvlog_storage::{
    AccountConfigurationRepository, CorrectionRecord, DatabaseTarget, IdempotencyOutcome,
    IdempotencyRecord, ObservationInsertOutcome, PostgresAccountConfigurationRepository,
    PostgresTelemetryRepository, SqliteAccountConfigurationRepository, SqliteSystemPoolConfig,
    SqliteSystemPoolRouter, SqliteSystemProvisioner, SqliteTelemetryRepository, StoredObservation,
    SystemConfigurationRecord, TelemetryRepository, TelemetryRepositoryError,
    TransactionalObservation, apply_migrations,
};
use sqlx::{Connection as _, PgConnection, SqliteConnection, sqlite::SqliteConnectOptions};
use tempfile::TempDir;
use uuid::Uuid;

#[tokio::test]
async fn sqlite_telemetry_repository_contract() -> Result<(), Box<dyn Error>> {
    let directory = TempDir::new()?;
    let management = directory.path().join("management.sqlite3");
    let accounts = directory.path().join("accounts");
    apply_migrations(&DatabaseTarget::Sqlite {
        management_path: management.clone(),
        systems_dir: accounts.clone(),
    })
    .await?;
    let system_a = create_sqlite_account(&management, &accounts, "a").await?;
    let system_b = create_sqlite_account(&management, &accounts, "b").await?;
    let router =
        SqliteSystemPoolRouter::new(management, accounts, SqliteSystemPoolConfig::default())?;
    let routed_a = router.route(system_a).await?;
    let routed_b = router.route(system_b).await?;
    let telemetry_a = SqliteTelemetryRepository::new(routed_a.clone());
    let telemetry_b = SqliteTelemetryRepository::new(routed_b.clone());
    let configuration_a = SqliteAccountConfigurationRepository::new(routed_a);
    verify_contract(&telemetry_a, &telemetry_b, &configuration_a).await
}

#[tokio::test]
async fn postgres_telemetry_repository_contract_when_configured() -> Result<(), Box<dyn Error>> {
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    apply_migrations(&DatabaseTarget::Postgres { url: url.clone() }).await?;
    let account_a = create_postgres_account(&url, "a").await?;
    let account_b = create_postgres_account(&url, "b").await?;
    let telemetry_a = PostgresTelemetryRepository::new(url.clone(), account_a);
    let telemetry_b = PostgresTelemetryRepository::new(url.clone(), account_b);
    let configuration_a = PostgresAccountConfigurationRepository::new(url, account_a);
    verify_contract(&telemetry_a, &telemetry_b, &configuration_a).await
}

#[allow(clippy::too_many_lines)]
async fn verify_contract(
    repository: &dyn TelemetryRepository,
    other_account: &dyn TelemetryRepository,
    configuration: &dyn AccountConfigurationRepository,
) -> Result<(), Box<dyn Error>> {
    assert_ne!(repository.account_id(), other_account.account_id());
    let system_id = SystemId::new();
    configuration
        .save_system(&SystemConfigurationRecord {
            id: system_id,
            name: "Telemetry contract".to_owned(),
            description: String::new(),
            timezone: "UTC".to_owned(),
            visibility: "private".to_owned(),
            lifecycle: "active".to_owned(),
            status_interval_seconds: 300,
            power_calculation_mode: "reported".to_owned(),
            net_calculation_mode: "separate_flows".to_owned(),
            created_at: 1,
            updated_at: 1,
        })
        .await?;
    let base = epoch_millis()?;
    let first = observation(system_id, base, "source-1", [1_u8; 32]);
    let second = observation(system_id, base + 10, "source-2", [2_u8; 32]);
    assert_eq!(
        repository.insert_observation(&first).await?,
        ObservationInsertOutcome::Inserted
    );
    assert_eq!(
        repository.insert_observation(&first).await?,
        ObservationInsertOutcome::Duplicate
    );
    assert_eq!(
        repository.insert_observation(&second).await?,
        ObservationInsertOutcome::Inserted
    );
    let transactional = observation(system_id, base + 20, "source-transaction", [7_u8; 32]);
    assert_eq!(
        repository
            .insert_observation_transactional(&TransactionalObservation {
                observation: transactional,
                invalidation_id: Uuid::now_v7(),
                audit_id: AuditEventId::new(),
                actor_id: UserId::new(),
                request_id: RequestId::new(),
                event_hash: [8_u8; 32],
            })
            .await?,
        ObservationInsertOutcome::Inserted
    );
    let mut conflicting = first.clone();
    conflicting.id = ObservationId::new();
    conflicting.canonical_hash = [9_u8; 32];
    assert!(matches!(
        repository.insert_observation(&conflicting).await,
        Err(TelemetryRepositoryError::UniquenessConflict)
    ));
    assert_eq!(
        repository.observations(system_id, base, base + 10).await?,
        vec![first.clone()]
    );
    assert_eq!(
        other_account
            .observations(system_id, base, base + 20)
            .await?,
        [] as [pvlog_storage::StoredObservation; 0]
    );

    let idempotency = IdempotencyRecord {
        id: Uuid::now_v7(),
        principal_type: "user".to_owned(),
        principal_id: Uuid::now_v7(),
        operation: "telemetry.create".to_owned(),
        key: format!("key-{}", Uuid::now_v7()),
        request_hash: [3_u8; 32],
        response_status: 201,
        response: serde_json::json!({"observationId": first.id}),
        created_at: base,
        expires_at: base + 60_000,
    };
    assert_eq!(
        repository.store_idempotency(&idempotency).await?,
        IdempotencyOutcome::Stored
    );
    assert!(matches!(
        repository.store_idempotency(&idempotency).await?,
        IdempotencyOutcome::Replay(_)
    ));
    let mut idempotency_conflict = idempotency.clone();
    idempotency_conflict.request_hash = [4_u8; 32];
    assert!(matches!(
        repository.store_idempotency(&idempotency_conflict).await,
        Err(TelemetryRepositoryError::IdempotencyConflict)
    ));
    let concurrent = IdempotencyRecord {
        id: Uuid::now_v7(),
        key: format!("concurrent-{}", Uuid::now_v7()),
        ..idempotency.clone()
    };
    let (left, right) = tokio::join!(
        repository.store_idempotency(&concurrent),
        repository.store_idempotency(&concurrent)
    );
    assert!(matches!(
        (left?, right?),
        (IdempotencyOutcome::Stored, IdempotencyOutcome::Replay(_))
            | (IdempotencyOutcome::Replay(_), IdempotencyOutcome::Stored)
    ));
    let expired_reuse = IdempotencyRecord {
        id: Uuid::now_v7(),
        request_hash: [5_u8; 32],
        created_at: idempotency.expires_at,
        expires_at: idempotency.expires_at + 60_000,
        ..idempotency
    };
    assert_eq!(
        repository.store_idempotency(&expired_reuse).await?,
        IdempotencyOutcome::Stored
    );

    let correction = CorrectionRecord {
        id: CorrectionId::new(),
        system_id,
        observation_id: first.id,
        measured_at: base,
        operation: "replace".to_owned(),
        expected_version: 1,
        replacement: Some(serde_json::json!({"generationPowerWatts": 999})),
        reason: "operator correction".to_owned(),
        actor_id: Some(Uuid::now_v7()),
        request_id: Some(Uuid::now_v7()),
        created_at: base + 1,
    };
    repository.append_correction(&correction).await?;
    assert!(matches!(
        repository.append_correction(&correction).await,
        Err(TelemetryRepositoryError::OptimisticConflict)
    ));
    assert_eq!(
        repository.corrections(system_id, base, base + 1).await?,
        vec![correction]
    );
    let kept = observation(system_id, base + 30, "source-atomic-1", [9_u8; 32]);
    let rejected_batch = [
        kept.clone(),
        observation(system_id, base + 31, "source-atomic-2", [10_u8; 32]),
        first.clone(),
    ];
    let outcomes = repository
        .insert_observations_atomic(&rejected_batch)
        .await?;
    assert_eq!(
        outcomes,
        [
            ObservationInsertOutcome::Inserted,
            ObservationInsertOutcome::Inserted,
            ObservationInsertOutcome::Duplicate
        ]
    );
    assert!(
        repository
            .observations(system_id, base + 30, base + 32)
            .await?
            .is_empty(),
        "an atomic batch with a duplicate must leave nothing behind"
    );
    let accepted = repository
        .insert_observations_atomic(&rejected_batch[..2])
        .await?;
    assert!(
        accepted
            .iter()
            .all(|outcome| *outcome == ObservationInsertOutcome::Inserted)
    );
    assert_eq!(
        repository
            .observations(system_id, base + 30, base + 32)
            .await?
            .len(),
        2
    );
    assert!(matches!(
        repository.observations(system_id, base, base).await,
        Err(TelemetryRepositoryError::InvalidRange)
    ));
    accepts_any_month(repository, system_id).await
}

/// Readings are stored whatever month they were measured in, also in months
/// the database was not prepared for when it was set up.
async fn accepts_any_month(
    repository: &dyn TelemetryRepository,
    system_id: SystemId,
) -> Result<(), Box<dyn Error>> {
    // Noon of 1 June of 2009, 2011 and 2012, and of 2041.
    let [single, first, second, future] = [
        1_243_857_600_000,
        1_306_929_600_000,
        1_338_552_000_000,
        2_253_700_800_000,
    ];
    assert_eq!(
        repository
            .insert_observation(&observation(system_id, single, "source-old", [11_u8; 32]))
            .await?,
        ObservationInsertOutcome::Inserted
    );
    let batch = [
        observation(system_id, first, "source-old-1", [12_u8; 32]),
        observation(system_id, second, "source-old-2", [13_u8; 32]),
    ];
    assert_eq!(
        repository.insert_observations_atomic(&batch).await?,
        [ObservationInsertOutcome::Inserted; 2]
    );
    assert_eq!(
        repository
            .insert_observation_transactional(&TransactionalObservation {
                observation: observation(system_id, future, "source-future", [14_u8; 32]),
                invalidation_id: Uuid::now_v7(),
                audit_id: AuditEventId::new(),
                actor_id: UserId::new(),
                request_id: RequestId::new(),
                event_hash: [15_u8; 32],
            })
            .await?,
        ObservationInsertOutcome::Inserted
    );
    for measured_at in [single, first, second, future] {
        assert_eq!(
            repository
                .observations(system_id, measured_at, measured_at + 1)
                .await?
                .len(),
            1
        );
    }
    Ok(())
}

fn observation(
    system_id: SystemId,
    measured_at: i64,
    source_identity: &str,
    canonical_hash: [u8; 32],
) -> StoredObservation {
    StoredObservation {
        id: ObservationId::new(),
        system_id,
        measured_at,
        received_at: measured_at + 1,
        source_kind: "modern_api".to_owned(),
        source_identity: source_identity.to_owned(),
        idempotency_identity: Some(format!("idem-{source_identity}")),
        quality_flags: 0,
        generation_power_watts: Some(800),
        generation_energy_wh: Some(50),
        consumption_power_watts: Some(300),
        consumption_energy_wh: Some(20),
        provenance: serde_json::json!({"source": "contract"}),
        canonical_hash,
        version: 1,
        data_source_id: None,
        measurements: pvlog_storage::StoredMeasurements::default(),
    }
}

fn epoch_millis() -> Result<i64, Box<dyn Error>> {
    Ok(i64::try_from(
        SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_millis(),
    )?)
}

async fn create_sqlite_account(
    management_path: &std::path::Path,
    systems_dir: &std::path::Path,
    label: &str,
) -> Result<SystemId, Box<dyn Error>> {
    let account_id = AccountId::new();
    let system_id = SystemId::new();
    let mut management = SqliteConnection::connect_with(
        &SqliteConnectOptions::new()
            .filename(management_path)
            .create_if_missing(false)
            .foreign_keys(true),
    )
    .await?;
    sqlx::query(
        "INSERT INTO accounts (id,slug,display_name,status,created_at,updated_at) \
         VALUES (?,?,?,'provisioning',1,1)",
    )
    .bind(account_id.as_uuid().as_bytes().as_slice())
    .bind(format!("telemetry-repository-{label}-{account_id}"))
    .bind(format!("Account {label}"))
    .execute(&mut management)
    .await?;
    management.close().await?;
    SqliteSystemProvisioner::new(management_path.to_owned(), systems_dir.to_owned())
        .provision(system_id, account_id)
        .await?;
    Ok(system_id)
}

async fn create_postgres_account(url: &str, label: &str) -> Result<AccountId, Box<dyn Error>> {
    let account_id = AccountId::new();
    let mut connection = PgConnection::connect(url).await?;
    sqlx::query(
        "INSERT INTO management.accounts (id,slug,display_name,status,created_at,updated_at) \
         VALUES ($1,$2,$3,'active',1,1)",
    )
    .bind(account_id.as_uuid())
    .bind(format!("telemetry-repository-{label}-{account_id}"))
    .bind(format!("Account {label}"))
    .execute(&mut connection)
    .await?;
    connection.close().await?;
    Ok(account_id)
}
