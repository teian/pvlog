use std::{error::Error, sync::Arc};

use pvlog_application::{
    CapacitySource, Clock, CreateSystem, RbacRepository, SystemDetails, SystemLifecycleRecord,
    SystemLifecycleRepository as _, SystemLifecycleService, SystemLifecycleUseCases, UpdateSystem,
    built_in_account_roles,
};
use pvlog_domain::{
    AccountId, AuditEventId, BuiltInRole, EquipmentValueProvenance, InverterId, JobId,
    MembershipId, PrincipalId, RoleKind, RoleScope, StringId, SystemId, SystemLifecycle, UserId,
    UtcTimestamp, Visibility, WebhookSubscriptionId,
};
use pvlog_storage::{
    AccountAuditRecord, AccountConfigurationRepository as _, AccountRecord, DatabaseTarget,
    InverterRecord, JobRecord, ManagementRepository, MembershipRecord, OperationalRepository as _,
    PostgresAccountConfigurationRepository, PostgresManagementRepository,
    PostgresSystemLifecycleRepository, PvStringRecord, SqliteAccountConfigurationRepository,
    SqliteManagementRepository, SqliteOperationalRepository, SqliteRbacRepository,
    SqliteSystemLifecycleRepository, SqliteSystemPoolConfig, SqliteSystemPoolRouter, UserRecord,
    WebhookSubscriptionRecord, apply_migrations,
};
use sqlx::{Connection as _, PgConnection};
use tempfile::TempDir;

const NOW: i64 = 1_780_000_000_000;

#[tokio::test]
#[allow(clippy::too_many_lines)]
async fn sqlite_system_lifecycle_uses_registry_and_optimistic_concurrency()
-> Result<(), Box<dyn Error>> {
    let directory = TempDir::new()?;
    let management_path = directory.path().join("management.sqlite3");
    let systems_dir = directory.path().join("accounts");
    apply_migrations(&DatabaseTarget::Sqlite {
        management_path: management_path.clone(),
        systems_dir: systems_dir.clone(),
    })
    .await?;
    let management = Arc::new(SqliteManagementRepository::new(management_path.clone()));
    let user_id = UserId::new();
    let account_id = AccountId::new();
    management
        .save_user(&UserRecord {
            id: user_id,
            email: "owner@example.test".to_owned(),
            display_name: "Owner".to_owned(),
            status: "active".to_owned(),
            created_at: NOW,
            updated_at: NOW,
        })
        .await?;
    management
        .save_account(&AccountRecord {
            id: account_id,
            slug: "owner-account".to_owned(),
            display_name: "Owner account".to_owned(),
            status: "provisioning".to_owned(),
            created_by: Some(user_id),
            created_at: NOW,
            updated_at: NOW,
        })
        .await?;
    management
        .save_membership(&MembershipRecord {
            id: MembershipId::new(),
            account_id,
            user_id,
            status: "active".to_owned(),
            joined_at: Some(NOW),
            created_at: NOW,
            updated_at: NOW,
        })
        .await?;
    let rbac = Arc::new(SqliteRbacRepository::new(management_path.clone()));
    for role in built_in_account_roles(account_id, user_id, NOW) {
        rbac.save_role(&role).await?;
    }
    let router = SqliteSystemPoolRouter::new(
        management_path.clone(),
        systems_dir.clone(),
        SqliteSystemPoolConfig::default(),
    )?;
    let service = SystemLifecycleService::new(
        Arc::new(SqliteSystemLifecycleRepository::new(
            router.clone(),
            management.clone(),
        )),
        rbac.clone(),
        Arc::new(FixedClock),
    );
    let created = service
        .create_system(CreateSystem {
            account_id,
            actor: user_id,
            name: "Roof".to_owned(),
            timezone: Some("Europe/Berlin".to_owned()),
            client_timezone: None,
            details: SystemDetails {
                description: "Garage".to_owned(),
                commissioning_date: Some("2019-04-15".to_owned()),
                location_label: Some("Leipzig".to_owned()),
                country_code: Some("DE".to_owned()),
                latitude_microdegrees: Some(51_340_000),
                longitude_microdegrees: Some(12_370_000),
                status_interval_seconds: Some(600),
                declared_capacity_watts: Some(9_900),
            },
        })
        .await?;
    assert_eq!(created.lifecycle, SystemLifecycle::Active);
    assert!(
        systems_dir.join(format!("{}.sqlite3", created.id)).exists(),
        "creating a system provisions its own database"
    );
    assert_eq!(router.route(created.id).await?.account_id(), account_id);
    assert_eq!(
        service.system(created.id).await?,
        created,
        "every setup field is read back as it was stored"
    );
    assert_eq!(
        created.effective_capacity(),
        Some((9_900, CapacitySource::Declared))
    );
    SqliteAccountConfigurationRepository::new(router.route(created.id).await?)
        .save_inverter_aggregate(&inverter(created.id))
        .await?;
    assert_eq!(
        service.system(created.id).await?.effective_capacity(),
        Some((8_000, CapacitySource::Derived)),
        "strings define the capacity once they exist"
    );
    let assignments = rbac
        .active_assignments(PrincipalId::User(user_id), NOW + 1)
        .await?;
    let owner_assignment = assignments
        .iter()
        .find(|assignment| {
            assignment.scope
                == (RoleScope::System {
                    account_id,
                    system_id: created.id,
                })
        })
        .ok_or("system owner assignment missing")?;
    assert!(
        rbac.role(owner_assignment.role_id)
            .await?
            .is_some_and(|record| {
                record.role.kind == RoleKind::BuiltIn(BuiltInRole::AccountOwner)
            })
    );
    assert_eq!(
        management
            .system_registry(created.id)
            .await?
            .map(|record| record.account_id),
        Some(account_id)
    );
    let updated = service
        .update_system(UpdateSystem {
            id: created.id,
            actor: user_id,
            expected_version: created.version,
            name: "South roof".to_owned(),
            timezone: "Europe/Berlin".to_owned(),
            visibility: Visibility::Unlisted,
            details: SystemDetails {
                location_label: Some("Halle".to_owned()),
                latitude_microdegrees: Some(51_480_000),
                longitude_microdegrees: Some(11_970_000),
                declared_capacity_watts: Some(12_000),
                ..SystemDetails::default()
            },
        })
        .await?;
    assert_eq!(updated.version, 2);
    let stored = service.system(created.id).await?;
    assert_eq!(stored.location_label.as_deref(), Some("Halle"));
    assert_eq!(stored.longitude_microdegrees, Some(11_970_000));
    assert_eq!(stored.declared_capacity_watts, Some(12_000));
    assert_eq!(
        stored.status_interval_seconds, 600,
        "an unstated interval is kept"
    );
    assert_eq!(stored.commissioning_date, None);
    assert!(
        service
            .update_system(UpdateSystem {
                details: SystemDetails::default(),
                id: created.id,
                actor: user_id,
                expected_version: created.version,
                name: "Stale".to_owned(),
                timezone: "Europe/Berlin".to_owned(),
                visibility: Visibility::Private,
            })
            .await
            .is_err()
    );
    // Account-wide state, which must outlive the system.
    let operations =
        SqliteOperationalRepository::new(management_path.clone(), systems_dir.clone(), account_id);
    let webhook = WebhookSubscriptionRecord {
        id: WebhookSubscriptionId::new(),
        name: "Operations".to_owned(),
        endpoint_url: "https://hooks.example.test/pv".to_owned(),
        state: "active".to_owned(),
        event_types: serde_json::json!(["alert.triggered"]),
        encryption_key_id: "key-1".to_owned(),
        encrypted_signing_secret: vec![1, 2, 3],
        verification_digest: None,
        created_at: NOW,
        updated_at: NOW,
    };
    operations.save_webhook(&webhook).await?;
    let job = JobRecord {
        id: JobId::new(),
        job_kind: "recompute_rollups".to_owned(),
        state: "pending".to_owned(),
        payload: serde_json::json!({}),
        idempotency_key: None,
        priority: 0,
        attempt_count: 0,
        max_attempts: 3,
        available_at: NOW,
        created_at: NOW,
        updated_at: NOW,
    };
    operations.save_job(&job).await?;
    let audit = AccountAuditRecord {
        id: AuditEventId::new(),
        occurred_at: NOW,
        request_id: None,
        actor_type: "user".to_owned(),
        actor_id: Some(user_id.as_uuid()),
        action: "system.configured".to_owned(),
        target_type: "system".to_owned(),
        target_id: Some(created.id.as_uuid()),
        outcome: "succeeded".to_owned(),
        previous_event_hash: None,
        event_hash: [7; 32],
        safe_metadata: serde_json::json!({}),
    };
    SqliteAccountConfigurationRepository::new(router.route(created.id).await?)
        .append_audit(&audit)
        .await?;

    let archived = service
        .archive_system(created.id, user_id, updated.version)
        .await?;
    service
        .delete_system(created.id, user_id, archived.version, true)
        .await?;
    assert!(
        router.route(created.id).await.is_err(),
        "a deleted system is no longer routed"
    );
    assert!(management.system_registry(created.id).await?.is_none());
    assert!(
        !systems_dir.join(format!("{}.sqlite3", created.id)).exists(),
        "the database leaves the managed path"
    );
    assert_eq!(
        std::fs::read_dir(systems_dir.join(".quarantine"))?.count(),
        1,
        "the deleted system's database is kept in quarantine"
    );
    assert_eq!(operations.webhook(webhook.id).await?, Some(webhook));
    assert_eq!(operations.job(job.id).await?, Some(job));
    let mut connection = sqlx::SqliteConnection::connect_with(
        &sqlx::sqlite::SqliteConnectOptions::new().filename(&management_path),
    )
    .await?;
    let audit_events: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM account_audit_events WHERE account_id=? AND id=?")
            .bind(account_id.as_uuid().as_bytes().as_slice())
            .bind(audit.id.as_uuid().as_bytes().as_slice())
            .fetch_one(&mut connection)
            .await?;
    connection.close().await?;
    assert_eq!(audit_events, 1, "the account's audit survives the system");
    Ok(())
}

/// The server database stores and returns the same setup fields as the embedded one.
#[tokio::test]
async fn postgres_system_lifecycle_keeps_setup_fields_when_configured() -> Result<(), Box<dyn Error>>
{
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    apply_migrations(&DatabaseTarget::Postgres { url: url.clone() }).await?;
    let account_id = AccountId::new();
    let mut connection = PgConnection::connect(&url).await?;
    sqlx::query(
        "INSERT INTO management.accounts (id,slug,display_name,status,created_at,updated_at) \
         VALUES ($1,$2,'Lifecycle','active',1,1)",
    )
    .bind(account_id.as_uuid())
    .bind(format!("lifecycle-{account_id}"))
    .execute(&mut connection)
    .await?;
    connection.close().await?;

    let management = Arc::new(PostgresManagementRepository::new(url.clone()));
    let repository = PostgresSystemLifecycleRepository::new(url.clone(), management);
    let created = SystemLifecycleRecord {
        id: SystemId::new(),
        account_id,
        name: "Roof".to_owned(),
        description: "Garage".to_owned(),
        commissioning_date: Some("2019-04-15".to_owned()),
        timezone: "Europe/Berlin".to_owned(),
        location_label: Some("Leipzig".to_owned()),
        country_code: Some("DE".to_owned()),
        latitude_microdegrees: Some(51_340_000),
        longitude_microdegrees: Some(12_370_000),
        status_interval_seconds: 600,
        declared_capacity_watts: Some(9_900),
        derived_capacity_watts: None,
        visibility: Visibility::Private,
        lifecycle: SystemLifecycle::Active,
        version: 1,
        created_at: NOW,
        updated_at: NOW,
    };
    repository.create(created.clone()).await?;
    assert_eq!(repository.system(created.id).await?, Some(created.clone()));
    PostgresAccountConfigurationRepository::new(url.clone(), account_id)
        .save_inverter_aggregate(&inverter(created.id))
        .await?;
    let with_strings = repository
        .system(created.id)
        .await?
        .ok_or("system disappeared")?;
    assert_eq!(
        with_strings.effective_capacity(),
        Some((8_000, CapacitySource::Derived))
    );
    let created = with_strings;

    let changed = SystemLifecycleRecord {
        location_label: None,
        country_code: None,
        latitude_microdegrees: None,
        longitude_microdegrees: None,
        status_interval_seconds: 60,
        declared_capacity_watts: Some(12_000),
        commissioning_date: None,
        version: 2,
        ..created.clone()
    };
    assert!(repository.save(changed.clone(), 1).await?);
    assert_eq!(repository.system(created.id).await?, Some(changed));
    assert!(
        !repository.save(created, 1).await?,
        "a stale version changes nothing"
    );
    Ok(())
}

/// One inverter with a single 8 kW string.
fn inverter(system_id: SystemId) -> InverterRecord {
    let inverter_id = InverterId::new();
    InverterRecord {
        id: inverter_id,
        system_id,
        name: "Inverter".to_owned(),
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
        strings: vec![PvStringRecord {
            id: StringId::new(),
            inverter_id,
            name: "South".to_owned(),
            tracker_number: None,
            panel_count: Some(20),
            panel_manufacturer: Some("Example".to_owned()),
            panel_model: Some("P400".to_owned()),
            rated_power_watts: Some(8_000),
            module_catalog_entry_id: None,
            module_catalog_revision: None,
            value_provenance: EquipmentValueProvenance::Manual,
            module_specification_snapshot: None,
            module_peak_power_watts: Some(400),
            total_peak_power_watts: Some(8_000),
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
        UtcTimestamp::new(time::OffsetDateTime::UNIX_EPOCH + time::Duration::milliseconds(NOW))
    }
}
