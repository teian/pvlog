//! Recoverable `SQLite` system database lifecycle tests.

use std::{error::Error, path::Path, str::FromStr as _};

use pvlog_domain::{AccountId, SystemId};
use pvlog_storage::{
    DatabaseTarget, SqliteProvisioningError, SqliteSystemProvisioner, SystemDatabaseLifecycle,
    apply_migrations,
};
use sqlx::{Connection as _, Row as _, SqliteConnection, sqlite::SqliteConnectOptions};
use tempfile::TempDir;

/// Newest version of the system schema.
const SYSTEM_SCHEMA_VERSION: i64 = 30;

#[tokio::test]
async fn provisioning_binds_verifies_and_atomically_activates_an_opaque_database()
-> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("home").await?;
    let system_id = SystemId::new();

    let result = setup.provisioner.provision(system_id, account_id).await?;
    assert_eq!(result.lifecycle, SystemDatabaseLifecycle::Active);
    assert_eq!(result.opaque_locator, format!("{system_id}.sqlite3"));
    assert!(!result.opaque_locator.contains("home"));
    let system_path = setup.systems_dir.join(&result.opaque_locator);
    assert!(system_path.is_file());
    assert!(
        !setup
            .systems_dir
            .join(".provisioning")
            .join(&result.opaque_locator)
            .exists()
    );

    let mut system = sqlite_connection(&system_path).await?;
    let binding =
        sqlx::query("SELECT system_id, account_id FROM pvlog_system_identity WHERE singleton = 1")
            .fetch_one(&mut system)
            .await?;
    let integrity: String = sqlx::query_scalar("PRAGMA integrity_check")
        .fetch_one(&mut system)
        .await?;
    system.close().await?;
    assert_eq!(
        binding.get::<Vec<u8>, _>("system_id"),
        system_id.as_uuid().as_bytes()
    );
    assert_eq!(
        binding.get::<Vec<u8>, _>("account_id"),
        account_id.as_uuid().as_bytes()
    );
    assert_eq!(integrity, "ok");

    let registry = setup.registry(system_id).await?;
    assert_eq!(registry.0, "active");
    assert_eq!(registry.1, "ready");
    assert_eq!(registry.2, SYSTEM_SCHEMA_VERSION);
    assert_eq!(
        setup.account_status(account_id).await?,
        "provisioning",
        "a system database leaves the account's status alone"
    );

    let repeated = setup.provisioner.provision(system_id, account_id).await?;
    assert_eq!(repeated, result);
    Ok(())
}

#[tokio::test]
async fn systems_of_one_account_get_separate_databases() -> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("two").await?;
    let first = setup
        .provisioner
        .provision(SystemId::new(), account_id)
        .await?;
    let second = setup
        .provisioner
        .provision(SystemId::new(), account_id)
        .await?;
    assert_ne!(first.opaque_locator, second.opaque_locator);
    assert!(setup.systems_dir.join(&first.opaque_locator).is_file());
    assert!(setup.systems_dir.join(&second.opaque_locator).is_file());
    Ok(())
}

#[tokio::test]
async fn a_system_cannot_be_provisioned_for_a_second_account() -> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let owner = setup.create_account("owner").await?;
    let intruder = setup.create_account("intruder").await?;
    let system_id = SystemId::new();
    setup.provisioner.provision(system_id, owner).await?;

    assert!(matches!(
        setup.provisioner.provision(system_id, intruder).await,
        Err(SqliteProvisioningError::AccountMismatch(_))
    ));
    assert_eq!(setup.registry(system_id).await?.0, "active");
    Ok(())
}

#[tokio::test]
async fn provisioning_requires_a_known_account() -> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    assert!(matches!(
        setup
            .provisioner
            .provision(SystemId::new(), AccountId::new())
            .await,
        Err(SqliteProvisioningError::AccountNotFound(_))
    ));
    Ok(())
}

#[tokio::test]
async fn interrupted_activation_is_resumed_from_the_verified_final_file()
-> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("resume").await?;
    let system_id = SystemId::new();
    let result = setup.provisioner.provision(system_id, account_id).await?;
    setup
        .set_registry_state(system_id, "verifying", "running")
        .await?;

    let report = setup.provisioner.reconcile().await?;
    assert_eq!(report.resumed_systems, vec![system_id.to_string()]);
    assert_eq!(report.failures, [] as [std::string::String; 0]);
    assert!(setup.systems_dir.join(result.opaque_locator).is_file());
    assert_eq!(setup.registry(system_id).await?.0, "active");
    Ok(())
}

#[tokio::test]
async fn deprovisioning_disables_routing_and_quarantines_without_deleting()
-> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("retained").await?;
    let system_id = SystemId::new();
    let active = setup.provisioner.provision(system_id, account_id).await?;

    let quarantined = setup.provisioner.deprovision(system_id).await?;
    assert_eq!(quarantined.lifecycle, SystemDatabaseLifecycle::Quarantined);
    assert!(!setup.systems_dir.join(&active.opaque_locator).exists());
    let quarantine_locator = quarantined
        .quarantine_locator
        .as_deref()
        .ok_or("quarantine locator is missing")?;
    assert!(
        setup
            .systems_dir
            .join(".quarantine")
            .join(quarantine_locator)
            .is_file()
    );
    assert_eq!(setup.registry(system_id).await?.0, "quarantined");

    let repeated = setup.provisioner.deprovision(system_id).await?;
    assert_eq!(repeated, quarantined);

    setup
        .set_registry_state(system_id, "deleting", "pending")
        .await?;
    let report = setup.provisioner.reconcile().await?;
    assert_eq!(report.resumed_systems, vec![system_id.to_string()]);
    assert_eq!(setup.registry(system_id).await?.0, "quarantined");
    Ok(())
}

/// A deleted system's database is deleted once its retention has passed; a
/// system still registered, a fresh quarantine and orphan files stay.
#[tokio::test]
async fn purge_deletes_quarantined_databases_of_deleted_systems_after_retention()
-> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("purged").await?;
    let expired = SystemId::new();
    let fresh = SystemId::new();
    let still_registered = SystemId::new();
    for system_id in [expired, fresh, still_registered] {
        setup.provisioner.provision(system_id, account_id).await?;
        setup.provisioner.deprovision(system_id).await?;
    }
    let quarantine = setup.systems_dir.join(".quarantine");
    let expired_file = quarantine.join(format!("{expired}.sqlite3.quarantine"));
    let expired_wal = quarantine.join(format!("{expired}.sqlite3.quarantine-wal"));
    tokio::fs::write(&expired_wal, []).await?;
    let orphan = quarantine.join("orphan-unknown.sqlite3.quarantine");
    tokio::fs::write(&orphan, []).await?;
    let mut management = sqlite_connection(&setup.management_path).await?;
    sqlx::query(
        "INSERT INTO system_registry (system_id, account_id, created_at, updated_at) \
         VALUES (?, ?, 1, 1)",
    )
    .bind(still_registered.as_uuid().as_bytes().as_slice())
    .bind(account_id.as_uuid().as_bytes().as_slice())
    .execute(&mut management)
    .await?;
    for system_id in [expired, still_registered] {
        sqlx::query("UPDATE system_database_registry SET updated_at = 1 WHERE system_id = ?")
            .bind(system_id.as_uuid().as_bytes().as_slice())
            .execute(&mut management)
            .await?;
    }
    management.close().await?;

    let retention = std::time::Duration::from_hours(48);
    let report = setup.provisioner.purge_quarantine(retention).await?;
    assert_eq!(report.purged_systems, vec![expired.to_string()]);
    assert_eq!(report.failures, [] as [std::string::String; 0]);
    assert!(!expired_file.exists());
    assert!(!expired_wal.exists());
    assert!(
        matches!(
            setup.provisioner.deprovision(expired).await,
            Err(SqliteProvisioningError::RegistryMissing(_))
        ),
        "the purged system has left the routing registry"
    );
    assert_eq!(setup.registry(fresh).await?.0, "quarantined");
    assert!(
        quarantine
            .join(format!("{fresh}.sqlite3.quarantine"))
            .is_file()
    );
    assert_eq!(setup.registry(still_registered).await?.0, "quarantined");
    assert!(
        quarantine
            .join(format!("{still_registered}.sqlite3.quarantine"))
            .is_file()
    );
    assert!(orphan.is_file());

    let again = setup.provisioner.purge_quarantine(retention).await?;
    assert_eq!(again, pvlog_storage::QuarantinePurgeReport::default());
    Ok(())
}

/// A purge that stopped after deleting the file finishes on the next run.
#[tokio::test]
async fn purge_finishes_when_the_quarantined_file_is_already_gone() -> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("half-purged").await?;
    let system_id = SystemId::new();
    setup.provisioner.provision(system_id, account_id).await?;
    let quarantined = setup.provisioner.deprovision(system_id).await?;
    let locator = quarantined
        .quarantine_locator
        .ok_or("quarantine locator is missing")?;
    tokio::fs::remove_file(setup.systems_dir.join(".quarantine").join(locator)).await?;

    let report = setup
        .provisioner
        .purge_quarantine(std::time::Duration::ZERO)
        .await?;
    assert_eq!(report.purged_systems, vec![system_id.to_string()]);
    Ok(())
}

/// The on-demand check reads every page and names the damaged file.
#[tokio::test]
async fn integrity_check_reports_a_damaged_system_database() -> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("damaged").await?;
    let healthy = setup
        .provisioner
        .provision(SystemId::new(), account_id)
        .await?;
    let damaged = setup
        .provisioner
        .provision(SystemId::new(), account_id)
        .await?;
    let target = DatabaseTarget::Sqlite {
        management_path: setup.management_path.clone(),
        systems_dir: setup.systems_dir.clone(),
    };
    let report = pvlog_storage::check_sqlite_integrity(&target).await?;
    assert_eq!(report.len(), 3);
    assert!(report.iter().all(|file| file.ok));

    // Overwrite the root page of a table the schema still names.
    let path = setup.systems_dir.join(&damaged.opaque_locator);
    let mut system = sqlite_connection(&path).await?;
    let root_page: i64 =
        sqlx::query_scalar("SELECT rootpage FROM sqlite_schema WHERE name = 'systems'")
            .fetch_one(&mut system)
            .await?;
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(&mut system)
        .await?;
    system.close().await?;
    let mut bytes = tokio::fs::read(&path).await?;
    let page_size = usize::from(u16::from_be_bytes([bytes[16], bytes[17]]));
    let start = usize::try_from(root_page - 1)? * page_size;
    for byte in &mut bytes[start..start + page_size] {
        *byte = 0xa5;
    }
    tokio::fs::write(&path, bytes).await?;

    let report = pvlog_storage::check_sqlite_integrity(&target).await?;
    let file = |name: &str| report.iter().find(|file| file.file == name);
    assert!(file("management.sqlite3").is_some_and(|file| file.ok));
    assert!(file(&healthy.opaque_locator).is_some_and(|file| file.ok));
    let broken = file(&damaged.opaque_locator).ok_or("the damaged file is listed")?;
    assert!(!broken.ok);
    assert_ne!(broken.findings, Vec::<String>::new());
    Ok(())
}

#[tokio::test]
async fn reconciliation_isolates_missing_systems_and_quarantines_orphans()
-> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("missing").await?;
    let missing = SystemId::new();
    let healthy = SystemId::new();
    let active = setup.provisioner.provision(missing, account_id).await?;
    setup.provisioner.provision(healthy, account_id).await?;
    tokio::fs::remove_file(setup.systems_dir.join(active.opaque_locator)).await?;
    let orphan = setup.systems_dir.join("unregistered.sqlite3");
    tokio::fs::write(&orphan, []).await?;

    let report = setup.provisioner.reconcile().await?;
    assert_eq!(report.unavailable_systems, vec![missing.to_string()]);
    assert_eq!(report.quarantined_orphans, vec!["unregistered.sqlite3"]);
    assert_eq!(report.failures, [] as [std::string::String; 0]);
    assert_eq!(setup.registry(missing).await?.0, "unavailable");
    assert_eq!(
        setup.registry(healthy).await?.0,
        "active",
        "the account's other system stays available"
    );
    assert!(!orphan.exists());
    Ok(())
}

/// A creation that stopped after activating the database but before
/// registering the system is undone once its lease has passed.
#[tokio::test]
async fn reconciliation_quarantines_a_system_whose_creation_never_registered_it()
-> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("interrupted").await?;
    let abandoned = SystemId::new();
    let registered = SystemId::new();
    let in_progress = SystemId::new();
    for system_id in [abandoned, registered, in_progress] {
        setup.provisioner.provision(system_id, account_id).await?;
    }
    let mut management = sqlite_connection(&setup.management_path).await?;
    sqlx::query(
        "INSERT INTO system_registry (system_id, account_id, created_at, updated_at) \
         VALUES (?, ?, 1, 1)",
    )
    .bind(registered.as_uuid().as_bytes().as_slice())
    .bind(account_id.as_uuid().as_bytes().as_slice())
    .execute(&mut management)
    .await?;
    // Both earlier creations activated their database long ago.
    for system_id in [abandoned, registered] {
        sqlx::query("UPDATE system_database_registry SET updated_at = 1 WHERE system_id = ?")
            .bind(system_id.as_uuid().as_bytes().as_slice())
            .execute(&mut management)
            .await?;
    }
    management.close().await?;

    let report = setup.provisioner.reconcile().await?;
    assert_eq!(report.abandoned_systems, vec![abandoned.to_string()]);
    assert_eq!(report.failures, [] as [std::string::String; 0]);
    assert_eq!(setup.registry(abandoned).await?.0, "quarantined");
    assert!(
        !setup
            .systems_dir
            .join(format!("{abandoned}.sqlite3"))
            .exists()
    );
    assert_eq!(setup.registry(registered).await?.0, "active");
    assert_eq!(
        setup.registry(in_progress).await?.0,
        "active",
        "a creation within its lease may still register the system"
    );

    let again = setup.provisioner.reconcile().await?;
    assert_eq!(again.abandoned_systems, [] as [std::string::String; 0]);
    Ok(())
}

#[tokio::test]
async fn nonexpired_provisioning_lease_blocks_a_second_process() -> Result<(), Box<dyn Error>> {
    let setup = Setup::new().await?;
    let account_id = setup.create_account("leased").await?;
    let system_id = SystemId::new();
    let mut management = sqlite_connection(&setup.management_path).await?;
    sqlx::query(
        "INSERT INTO system_database_registry \
         (system_id, account_id, opaque_locator, lifecycle_state, migration_state, \
          migration_owner, migration_lease_expires_at, created_at, updated_at) \
         VALUES (?, ?, ?, 'creating', 'running', 'other-process', 4102444800000, 1, 1)",
    )
    .bind(system_id.as_uuid().as_bytes().as_slice())
    .bind(account_id.as_uuid().as_bytes().as_slice())
    .bind(format!("{system_id}.sqlite3"))
    .execute(&mut management)
    .await?;
    management.close().await?;

    assert!(matches!(
        setup.provisioner.provision(system_id, account_id).await,
        Err(SqliteProvisioningError::ProvisioningLeaseHeld(_))
    ));
    let registry = setup.registry(system_id).await?;
    assert_eq!(registry.0, "creating");
    assert_eq!(registry.1, "running");
    Ok(())
}

struct Setup {
    _directory: TempDir,
    management_path: std::path::PathBuf,
    systems_dir: std::path::PathBuf,
    provisioner: SqliteSystemProvisioner,
}

impl Setup {
    async fn new() -> Result<Self, Box<dyn Error>> {
        let directory = TempDir::new()?;
        let management_path = directory.path().join("management.sqlite3");
        let systems_dir = directory.path().join("systems");
        let target = DatabaseTarget::Sqlite {
            management_path: management_path.clone(),
            systems_dir: systems_dir.clone(),
        };
        apply_migrations(&target).await?;
        let provisioner =
            SqliteSystemProvisioner::new(management_path.clone(), systems_dir.clone());
        Ok(Self {
            _directory: directory,
            management_path,
            systems_dir,
            provisioner,
        })
    }

    async fn create_account(&self, slug: &str) -> Result<AccountId, Box<dyn Error>> {
        let account_id = AccountId::new();
        let mut management = sqlite_connection(&self.management_path).await?;
        sqlx::query(
            "INSERT INTO accounts \
             (id, slug, display_name, status, created_at, updated_at) \
             VALUES (?, ?, ?, 'provisioning', 1, 1)",
        )
        .bind(account_id.as_uuid().as_bytes().as_slice())
        .bind(slug)
        .bind(slug)
        .execute(&mut management)
        .await?;
        management.close().await?;
        Ok(account_id)
    }

    async fn registry(&self, system_id: SystemId) -> Result<(String, String, i64), Box<dyn Error>> {
        let mut management = sqlite_connection(&self.management_path).await?;
        let row = sqlx::query(
            "SELECT lifecycle_state, migration_state, schema_version \
             FROM system_database_registry WHERE system_id = ?",
        )
        .bind(system_id.as_uuid().as_bytes().as_slice())
        .fetch_one(&mut management)
        .await?;
        let result = (
            row.get("lifecycle_state"),
            row.get("migration_state"),
            row.get("schema_version"),
        );
        management.close().await?;
        Ok(result)
    }

    async fn account_status(&self, account_id: AccountId) -> Result<String, Box<dyn Error>> {
        let mut management = sqlite_connection(&self.management_path).await?;
        let status = sqlx::query_scalar("SELECT status FROM accounts WHERE id = ?")
            .bind(account_id.as_uuid().as_bytes().as_slice())
            .fetch_one(&mut management)
            .await?;
        management.close().await?;
        Ok(status)
    }

    async fn set_registry_state(
        &self,
        system_id: SystemId,
        lifecycle: &str,
        migration: &str,
    ) -> Result<(), Box<dyn Error>> {
        let mut management = sqlite_connection(&self.management_path).await?;
        sqlx::query(
            "UPDATE system_database_registry SET lifecycle_state = ?, migration_state = ? \
             WHERE system_id = ?",
        )
        .bind(lifecycle)
        .bind(migration)
        .bind(system_id.as_uuid().as_bytes().as_slice())
        .execute(&mut management)
        .await?;
        management.close().await?;
        Ok(())
    }
}

async fn sqlite_connection(path: &Path) -> Result<SqliteConnection, sqlx::Error> {
    let options = SqliteConnectOptions::from_str(path.to_string_lossy().as_ref())?
        .create_if_missing(true)
        .foreign_keys(true);
    SqliteConnection::connect_with(&options).await
}
