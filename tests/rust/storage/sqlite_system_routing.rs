//! Bounded and hardened `SQLite` system pool routing contracts.

use std::{error::Error, time::Duration};

use pvlog_domain::{AccountId, SystemId};
use pvlog_storage::{
    DatabaseTarget, SqliteCheckpointMode, SqliteRoutingError, SqliteSystemPoolConfig,
    SqliteSystemPoolRouter, SqliteSystemProvisioner, apply_migrations,
};
use sqlx::{Connection as _, SqliteConnection, sqlite::SqliteConnectOptions};
use tempfile::TempDir;

#[tokio::test]
async fn routing_is_lazy_bounded_and_evicts_unreferenced_idle_pools() -> Result<(), Box<dyn Error>>
{
    let setup = RoutingSetup::new(2).await?;
    let router = setup.router(1, Duration::ZERO)?;
    let first = router.route(setup.systems[0]).await?;
    assert_eq!(router.open_pool_count().await, 1);
    assert_eq!(first.pooled_connection_count(), 0);
    assert!(matches!(
        router.route(setup.systems[1]).await,
        Err(SqliteRoutingError::PoolCapacity { limit: 1 })
    ));

    drop(first);
    assert_eq!(router.evict_idle().await, 1);
    let second = router.route(setup.systems[1]).await?;
    assert_eq!(router.open_pool_count().await, 1);
    drop(second);
    Ok(())
}

#[tokio::test]
async fn system_connections_enforce_pragmas_binding_and_serialized_writers()
-> Result<(), Box<dyn Error>> {
    let setup = RoutingSetup::new(1).await?;
    let router = setup.router(2, Duration::from_mins(1))?;
    let system = router.route(setup.systems[0]).await?;
    assert_eq!(system.pooled_connection_count(), 0);
    let mut connection = system.acquire().await?;
    assert!(system.pooled_connection_count() >= 1);
    let foreign_keys: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
        .fetch_one(&mut *connection)
        .await?;
    let journal_mode: String = sqlx::query_scalar("PRAGMA journal_mode")
        .fetch_one(&mut *connection)
        .await?;
    let busy_timeout: i64 = sqlx::query_scalar("PRAGMA busy_timeout")
        .fetch_one(&mut *connection)
        .await?;
    assert_eq!(foreign_keys, 1);
    assert_eq!(journal_mode, "wal");
    let cache_size: i64 = sqlx::query_scalar("PRAGMA cache_size")
        .fetch_one(&mut *connection)
        .await?;
    assert_eq!(busy_timeout, 1_234);
    assert_eq!(cache_size, -2_048);
    drop(connection);

    let first_writer = system.acquire_writer().await?;
    assert!(
        tokio::time::timeout(Duration::from_millis(50), system.acquire_writer())
            .await
            .is_err()
    );
    drop(first_writer);
    let _second_writer =
        tokio::time::timeout(Duration::from_secs(1), system.acquire_writer()).await??;
    Ok(())
}

#[tokio::test]
async fn checkpoints_integrity_and_lifecycle_changes_are_enforced() -> Result<(), Box<dyn Error>> {
    let setup = RoutingSetup::new(1).await?;
    let router = setup.router(2, Duration::from_mins(1))?;
    let system = router.route(setup.systems[0]).await?;
    {
        let mut writer = system.acquire_writer().await?;
        sqlx::query("CREATE TABLE routing_probe (value INTEGER NOT NULL) STRICT")
            .execute(writer.connection())
            .await?;
        sqlx::query("INSERT INTO routing_probe (value) VALUES (1)")
            .execute(writer.connection())
            .await?;
    }
    let checkpoint = system.checkpoint(SqliteCheckpointMode::Passive).await?;
    assert!(checkpoint.busy >= 0);
    assert!(checkpoint.log_frames >= checkpoint.checkpointed_frames);
    system.integrity_probe().await?;

    setup.set_lifecycle(setup.systems[0], "unavailable").await?;
    assert!(matches!(
        router.route(setup.systems[0]).await,
        Err(SqliteRoutingError::RouteInactive { lifecycle, .. }) if lifecycle == "unavailable"
    ));
    let unavailable = router
        .route(setup.systems[0])
        .await
        .err()
        .ok_or("an unavailable system must not route")?;
    assert!(
        !unavailable.is_missing_system(),
        "an unavailable system still exists"
    );

    setup.set_lifecycle(setup.systems[0], "quarantined").await?;
    let deleted = router
        .route(setup.systems[0])
        .await
        .err()
        .ok_or("a quarantined system must not route")?;
    assert!(deleted.is_missing_system(), "a deleted system is missing");
    let unknown = router
        .route(pvlog_domain::SystemId::new())
        .await
        .err()
        .ok_or("an unknown system must not route")?;
    assert!(unknown.is_missing_system(), "an unknown system is missing");
    Ok(())
}

#[tokio::test]
async fn routing_rejects_non_file_opaque_locators_beneath_the_managed_root()
-> Result<(), Box<dyn Error>> {
    let setup = RoutingSetup::new(1).await?;
    let unsafe_locator = "directory.sqlite3";
    tokio::fs::create_dir(setup.systems_dir.join(unsafe_locator)).await?;
    let mut management = setup.management_connection().await?;
    sqlx::query("UPDATE system_database_registry SET opaque_locator = ? WHERE system_id = ?")
        .bind(unsafe_locator)
        .bind(setup.systems[0].as_uuid().as_bytes().as_slice())
        .execute(&mut management)
        .await?;
    management.close().await?;

    let router = setup.router(2, Duration::from_mins(1))?;
    assert!(matches!(
        router.route(setup.systems[0]).await,
        Err(SqliteRoutingError::UnsafeLocator(locator)) if locator == unsafe_locator
    ));
    Ok(())
}

#[tokio::test]
async fn a_database_of_another_system_is_refused() -> Result<(), Box<dyn Error>> {
    let setup = RoutingSetup::new(2).await?;
    let own = setup
        .systems_dir
        .join(format!("{}.sqlite3", setup.systems[0]));
    let foreign = setup
        .systems_dir
        .join(format!("{}.sqlite3", setup.systems[1]));
    tokio::fs::copy(&foreign, &own).await?;

    let router = setup.router(2, Duration::from_mins(1))?;
    let system = router.route(setup.systems[0]).await?;
    assert!(
        system.acquire().await.is_err(),
        "a file bound to another system is never served"
    );
    let other = router.route(setup.systems[1]).await?;
    assert_eq!(other.system_id(), setup.systems[1]);
    other.acquire().await?;
    Ok(())
}

struct RoutingSetup {
    _directory: TempDir,
    management_path: std::path::PathBuf,
    systems_dir: std::path::PathBuf,
    systems: Vec<SystemId>,
}

impl RoutingSetup {
    /// Provisions `system_count` systems, all of one system.
    async fn new(system_count: usize) -> Result<Self, Box<dyn Error>> {
        let directory = TempDir::new()?;
        let management_path = directory.path().join("management.sqlite3");
        let systems_dir = directory.path().join("systems");
        apply_migrations(&DatabaseTarget::Sqlite {
            management_path: management_path.clone(),
            systems_dir: systems_dir.clone(),
        })
        .await?;
        let mut management = sqlite_connection(&management_path).await?;
        let account_id = AccountId::new();
        sqlx::query(
            "INSERT INTO accounts \
             (id, slug, display_name, status, created_at, updated_at) \
             VALUES (?, ?, 'Routing', 'active', 1, 1)",
        )
        .bind(account_id.as_uuid().as_bytes().as_slice())
        .bind(format!("routing-{account_id}"))
        .execute(&mut management)
        .await?;
        management.close().await?;
        let provisioner =
            SqliteSystemProvisioner::new(management_path.clone(), systems_dir.clone());
        let mut systems = Vec::with_capacity(system_count);
        for _ in 0..system_count {
            let system_id = SystemId::new();
            provisioner.provision(system_id, account_id).await?;
            systems.push(system_id);
        }
        Ok(Self {
            _directory: directory,
            management_path,
            systems_dir,
            systems,
        })
    }

    fn router(
        &self,
        max_open_system_pools: usize,
        idle_pool_timeout: Duration,
    ) -> Result<SqliteSystemPoolRouter, SqliteRoutingError> {
        SqliteSystemPoolRouter::new(
            self.management_path.clone(),
            self.systems_dir.clone(),
            SqliteSystemPoolConfig {
                max_open_system_pools,
                max_connections_per_system: 2,
                busy_timeout: Duration::from_millis(1_234),
                acquire_timeout: Duration::from_secs(1),
                idle_pool_timeout,
                cache_size_kib: 2_048,
            },
        )
    }

    async fn set_lifecycle(&self, system_id: SystemId, lifecycle: &str) -> Result<(), sqlx::Error> {
        let mut management = self.management_connection().await?;
        sqlx::query("UPDATE system_database_registry SET lifecycle_state = ? WHERE system_id = ?")
            .bind(lifecycle)
            .bind(system_id.as_uuid().as_bytes().as_slice())
            .execute(&mut management)
            .await?;
        management.close().await?;
        Ok(())
    }

    async fn management_connection(&self) -> Result<SqliteConnection, sqlx::Error> {
        sqlite_connection(&self.management_path).await
    }
}

async fn sqlite_connection(path: &std::path::Path) -> Result<SqliteConnection, sqlx::Error> {
    SqliteConnection::connect_with(
        &SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(false)
            .foreign_keys(true),
    )
    .await
}
