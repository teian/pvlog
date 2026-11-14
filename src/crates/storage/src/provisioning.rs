//! Recoverable lifecycle for isolated `SQLite` system databases.
//!
//! Every system has its own data file. A file is built under `.provisioning`,
//! migrated, bound to its system and account, verified and only then moved
//! into place and routed. Deprovisioning moves it to `.quarantine`, and only
//! [`SqliteSystemProvisioner::purge_quarantine`] deletes such a file once its
//! retention has passed.

use std::{
    collections::BTreeSet,
    path::{Component, Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use pvlog_domain::{AccountId, SystemId};
use serde::Serialize;
use sqlx::{Connection as _, Row as _};
use thiserror::Error;
use uuid::Uuid;

use crate::MigrationError;
use crate::migrations::{
    apply_sqlite_system_database, is_sqlite_database, open_sqlite, sqlite_system_schema_version,
};

const PROVISIONING_LEASE_MILLIS: i64 = 15 * 60 * 1_000;

/// Durable system database lifecycle visible to operators.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SystemDatabaseLifecycle {
    /// Routing is disabled while a new database is built.
    Provisioning,
    /// The verified database is available for routing.
    Active,
    /// Routing is disabled because verification or migration failed.
    Unavailable,
    /// The database file has been moved out of the active data directory.
    Quarantined,
}

/// Result of a provisioning or deprovisioning state transition.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemProvisioningResult {
    /// Canonical `UUIDv7` system identifier.
    pub system_id: String,
    /// Canonical `UUIDv7` identifier of the account owning the system.
    pub account_id: String,
    /// Opaque basename managed beneath the configured system data root.
    pub opaque_locator: String,
    /// Resulting durable lifecycle.
    pub lifecycle: SystemDatabaseLifecycle,
    /// Quarantine basename when deprovisioning moved a file.
    pub quarantine_locator: Option<String>,
}

/// Outcome of reconciling durable state with files on disk.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReconciliationReport {
    /// Systems whose interrupted transition was completed.
    pub resumed_systems: Vec<String>,
    /// Active systems disabled because their file is missing or invalid.
    pub unavailable_systems: Vec<String>,
    /// Unknown files moved out of the active directory without guessing ownership.
    pub quarantined_orphans: Vec<String>,
    /// Systems whose creation stopped after their database was activated but
    /// before the system was registered; their database went to quarantine.
    pub abandoned_systems: Vec<String>,
    /// Safe per-system failures that require operator action.
    pub failures: Vec<String>,
}

/// Outcome of deleting quarantined system databases whose retention passed.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuarantinePurgeReport {
    /// Deleted systems whose quarantined database was removed for good.
    pub purged_systems: Vec<String>,
    /// Safe per-system failures; the system stays in quarantine.
    pub failures: Vec<String>,
}

/// Manages the `SQLite` management/system topology through recoverable transitions.
#[derive(Clone, Debug)]
pub struct SqliteSystemProvisioner {
    management_path: PathBuf,
    systems_dir: PathBuf,
}

impl SqliteSystemProvisioner {
    /// Creates a provisioner rooted at the configured management and system paths.
    #[must_use]
    pub fn new(management_path: PathBuf, systems_dir: PathBuf) -> Self {
        Self {
            management_path,
            systems_dir,
        }
    }

    /// Creates, migrates, binds, verifies, and atomically activates one system database.
    ///
    /// Repeating this operation for an already active and valid system is idempotent. Incomplete
    /// states resume from their durable registry entry and deterministic temporary path.
    ///
    /// # Errors
    ///
    /// Returns an error when the account is unknown, the system belongs to another account, its
    /// durable state is unsafe to resume, a path escapes the managed root, migration fails, or
    /// integrity/binding cannot be verified.
    pub async fn provision(
        &self,
        system_id: SystemId,
        account_id: AccountId,
    ) -> Result<SystemProvisioningResult, SqliteProvisioningError> {
        let result = self.provision_inner(system_id, account_id).await;
        let failure = match &result {
            Err(
                SqliteProvisioningError::ProvisioningLeaseHeld(_)
                | SqliteProvisioningError::AccountNotFound(_)
                | SqliteProvisioningError::AccountMismatch(_),
            )
            | Ok(_) => None,
            Err(error) => Some((error.code(), error.to_string())),
        };
        if let Some((code, detail)) = failure {
            let _mark_failure = self.mark_unavailable(system_id, code, detail).await;
        }
        result
    }

    /// Disables routing and atomically moves a system database into quarantine.
    ///
    /// This method deliberately does not delete the quarantined file; [`Self::purge_quarantine`]
    /// deletes it once its retention has passed.
    ///
    /// # Errors
    ///
    /// Returns an error when routing metadata is absent/unsafe, the active file is missing, or the
    /// quarantine transition cannot be persisted.
    pub async fn deprovision(
        &self,
        system_id: SystemId,
    ) -> Result<SystemProvisioningResult, SqliteProvisioningError> {
        tokio::fs::create_dir_all(self.quarantine_dir()).await?;
        let registry = self.registry_entry(system_id).await?;
        let locator = validate_locator(&registry.opaque_locator)?;
        let active_path = self.systems_dir.join(&locator);
        let quarantine_locator = format!("{locator}.quarantine");
        let quarantine_path = self.quarantine_dir().join(&quarantine_locator);
        if registry.lifecycle == "quarantined" && quarantine_path.is_file() {
            return Ok(result(
                system_id,
                registry.account_id,
                locator,
                Some(quarantine_locator),
            ));
        }
        if !active_path.is_file() {
            if quarantine_path.is_file() {
                self.update_lifecycle(system_id, "quarantined", "ready")
                    .await?;
                return Ok(result(
                    system_id,
                    registry.account_id,
                    locator,
                    Some(quarantine_locator),
                ));
            }
            self.mark_unavailable(
                system_id,
                "system_file_missing",
                "active system file is missing",
            )
            .await?;
            return Err(SqliteProvisioningError::ActiveFileMissing(
                system_id.to_string(),
            ));
        }

        self.update_lifecycle(system_id, "deleting", "pending")
            .await?;
        if quarantine_path.exists() {
            return Err(SqliteProvisioningError::QuarantineCollision(
                quarantine_locator,
            ));
        }
        tokio::fs::rename(&active_path, &quarantine_path).await?;
        self.update_lifecycle(system_id, "quarantined", "ready")
            .await?;
        Ok(result(
            system_id,
            registry.account_id,
            locator,
            Some(quarantine_locator),
        ))
    }

    /// Reconciles interrupted transitions, missing active files, and orphaned system files.
    ///
    /// # Errors
    ///
    /// Returns an error only when the management registry or managed directories cannot be read;
    /// individual system failures are collected in the returned report.
    pub async fn reconcile(&self) -> Result<ReconciliationReport, SqliteProvisioningError> {
        tokio::fs::create_dir_all(&self.systems_dir).await?;
        tokio::fs::create_dir_all(self.provisioning_dir()).await?;
        tokio::fs::create_dir_all(self.quarantine_dir()).await?;
        let entries = self.registry_entries().await?;
        let registered_locators = entries
            .iter()
            .map(|entry| entry.opaque_locator.clone())
            .collect::<BTreeSet<_>>();
        let mut report = ReconciliationReport::default();
        let abandoned_before = epoch_millis()? - PROVISIONING_LEASE_MILLIS;

        for entry in entries {
            let system_text = entry.system_id.to_string();
            match entry.lifecycle.as_str() {
                "reserved" | "creating" | "migrating" | "verifying" => {
                    match self.provision(entry.system_id, entry.account_id).await {
                        Ok(_) => report.resumed_systems.push(system_text),
                        Err(error) => report.failures.push(format!("{system_text}: {error}")),
                    }
                }
                "deleting" => match self.deprovision(entry.system_id).await {
                    Ok(_) => report.resumed_systems.push(system_text),
                    Err(error) => report.failures.push(format!("{system_text}: {error}")),
                },
                "active" => {
                    let locator = validate_locator(&entry.opaque_locator)?;
                    let path = self.systems_dir.join(locator);
                    if !path.is_file()
                        || verify_system_database(
                            &path,
                            entry.system_id,
                            entry.account_id,
                            IntegrityCheck::Skip,
                        )
                        .await
                        .is_err()
                    {
                        self.mark_unavailable(
                            entry.system_id,
                            "system_file_unavailable",
                            "active system file is missing or failed verification",
                        )
                        .await?;
                        report.unavailable_systems.push(system_text);
                    } else if !entry.registered && entry.updated_at < abandoned_before {
                        // A creation that stopped between activating the
                        // database and registering the system was never
                        // reported as created. A creation still within its
                        // lease may yet register the system.
                        match self.deprovision(entry.system_id).await {
                            Ok(_) => report.abandoned_systems.push(system_text),
                            Err(error) => report.failures.push(format!("{system_text}: {error}")),
                        }
                    }
                }
                "unavailable" | "quarantined" => {}
                other => report
                    .failures
                    .push(format!("{system_text}: unsupported lifecycle {other}")),
            }
        }

        let mut files = tokio::fs::read_dir(&self.systems_dir).await?;
        while let Some(entry) = files.next_entry().await? {
            if !entry.file_type().await?.is_file() || !is_sqlite_database(&entry.path()) {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if registered_locators.contains(&name) {
                continue;
            }
            let quarantine_name = format!("orphan-{}-{name}.quarantine", Uuid::now_v7());
            tokio::fs::rename(entry.path(), self.quarantine_dir().join(&quarantine_name)).await?;
            report.quarantined_orphans.push(name);
        }
        report.resumed_systems.sort();
        report.unavailable_systems.sort();
        report.quarantined_orphans.sort();
        report.abandoned_systems.sort();
        report.failures.sort();
        Ok(report)
    }

    /// Deletes the quarantined databases of deleted systems that have been in
    /// quarantine for at least `retention`.
    ///
    /// Only a system that has left the system registry qualifies, so a
    /// deletion that stopped part way keeps its data. The file goes first and
    /// the routing entry after it, so an interrupted purge finishes on the next
    /// run. Unknown files moved to quarantine by [`Self::reconcile`] stay.
    ///
    /// # Errors
    ///
    /// Returns an error only when the management registry cannot be read;
    /// individual system failures are collected in the returned report.
    pub async fn purge_quarantine(
        &self,
        retention: std::time::Duration,
    ) -> Result<QuarantinePurgeReport, SqliteProvisioningError> {
        let retention_millis = i64::try_from(retention.as_millis()).unwrap_or(i64::MAX);
        let quarantined_before = epoch_millis()?.saturating_sub(retention_millis);
        let mut connection = open_sqlite(&self.management_path, false).await?;
        let rows = sqlx::query(
            "SELECT d.system_id, d.account_id, d.opaque_locator, d.lifecycle_state \
             FROM system_database_registry d \
             WHERE d.lifecycle_state = 'quarantined' AND d.updated_at <= ? \
               AND NOT EXISTS (SELECT 1 FROM system_registry r \
                               WHERE r.system_id = d.system_id) \
             ORDER BY d.system_id",
        )
        .bind(quarantined_before)
        .fetch_all(&mut connection)
        .await?;
        let mut report = QuarantinePurgeReport::default();
        for row in &rows {
            let entry = registry_row(row)?;
            let system_text = entry.system_id.to_string();
            match self.purge_one(&mut connection, &entry).await {
                Ok(()) => report.purged_systems.push(system_text),
                Err(error) => report.failures.push(format!("{system_text}: {error}")),
            }
        }
        connection.close().await?;
        Ok(report)
    }

    async fn purge_one(
        &self,
        connection: &mut sqlx::SqliteConnection,
        entry: &RegistryEntry,
    ) -> Result<(), SqliteProvisioningError> {
        let locator = validate_locator(&entry.opaque_locator)?;
        let quarantine_path = self.quarantine_dir().join(format!("{locator}.quarantine"));
        for suffix in ["", "-wal", "-shm", "-journal"] {
            let mut name = quarantine_path.clone().into_os_string();
            name.push(suffix);
            match tokio::fs::remove_file(PathBuf::from(name)).await {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.into()),
            }
        }
        sqlx::query(
            "DELETE FROM system_database_registry \
             WHERE system_id = ? AND lifecycle_state = 'quarantined'",
        )
        .bind(id_bytes(entry.system_id.as_uuid()))
        .execute(&mut *connection)
        .await?;
        Ok(())
    }

    /// Path at which a system's database is built before it is activated.
    ///
    /// A file placed here before [`Self::provision`] runs is migrated, bound,
    /// verified and activated instead of an empty one.
    #[must_use]
    pub fn temporary_path(&self, system_id: SystemId) -> PathBuf {
        self.provisioning_dir().join(format!("{system_id}.sqlite3"))
    }

    async fn provision_inner(
        &self,
        system_id: SystemId,
        account_id: AccountId,
    ) -> Result<SystemProvisioningResult, SqliteProvisioningError> {
        tokio::fs::create_dir_all(&self.systems_dir).await?;
        tokio::fs::create_dir_all(self.provisioning_dir()).await?;
        tokio::fs::create_dir_all(self.quarantine_dir()).await?;
        let registry = self.reserve(system_id, account_id).await?;
        let locator = validate_locator(&registry.opaque_locator)?;
        let final_path = self.systems_dir.join(&locator);

        if registry.lifecycle == "active" {
            if !final_path.is_file() {
                return Err(SqliteProvisioningError::ActiveFileMissing(
                    system_id.to_string(),
                ));
            }
            verify_system_database(&final_path, system_id, account_id, IntegrityCheck::Skip)
                .await?;
            return Ok(result(system_id, account_id, locator, None));
        }
        if matches!(
            registry.lifecycle.as_str(),
            "unavailable" | "quarantined" | "deleting"
        ) {
            return Err(SqliteProvisioningError::UnsafeLifecycle {
                system_id: system_id.to_string(),
                lifecycle: registry.lifecycle,
            });
        }
        self.acquire_provisioning_lease(system_id).await?;
        if final_path.is_file() {
            verify_system_database(&final_path, system_id, account_id, IntegrityCheck::Full)
                .await?;
            self.activate(system_id).await?;
            return Ok(result(system_id, account_id, locator, None));
        }

        let temporary_path = self.temporary_path(system_id);
        self.set_phase(system_id, "creating", "pending").await?;
        self.set_phase(system_id, "migrating", "running").await?;
        apply_sqlite_system_database(&temporary_path).await?;
        bind_system_database(&temporary_path, system_id, account_id).await?;
        self.set_phase(system_id, "verifying", "running").await?;
        verify_system_database(&temporary_path, system_id, account_id, IntegrityCheck::Full)
            .await?;
        if final_path.exists() {
            return Err(SqliteProvisioningError::ActivationCollision(locator));
        }
        tokio::fs::rename(&temporary_path, &final_path).await?;
        self.activate(system_id).await?;
        Ok(result(system_id, account_id, locator, None))
    }

    async fn reserve(
        &self,
        system_id: SystemId,
        account_id: AccountId,
    ) -> Result<RegistryEntry, SqliteProvisioningError> {
        let mut connection = open_sqlite(&self.management_path, false).await?;
        let mut transaction = connection.begin().await?;
        let account: Option<Vec<u8>> = sqlx::query_scalar("SELECT id FROM accounts WHERE id = ?")
            .bind(id_bytes(account_id.as_uuid()))
            .fetch_optional(&mut *transaction)
            .await?;
        if account.is_none() {
            return Err(SqliteProvisioningError::AccountNotFound(
                account_id.to_string(),
            ));
        }
        let locator = format!("{system_id}.sqlite3");
        let now = epoch_millis()?;
        sqlx::query(
            "INSERT INTO system_database_registry \
             (system_id, account_id, opaque_locator, lifecycle_state, migration_state, \
              created_at, updated_at) \
             VALUES (?, ?, ?, 'reserved', 'pending', ?, ?) \
             ON CONFLICT(system_id) DO NOTHING",
        )
        .bind(id_bytes(system_id.as_uuid()))
        .bind(id_bytes(account_id.as_uuid()))
        .bind(&locator)
        .bind(now)
        .bind(now)
        .execute(&mut *transaction)
        .await?;
        let row = sqlx::query(
            "SELECT account_id, opaque_locator, lifecycle_state FROM system_database_registry \
             WHERE system_id = ?",
        )
        .bind(id_bytes(system_id.as_uuid()))
        .fetch_one(&mut *transaction)
        .await?;
        let owner: Vec<u8> = row.get("account_id");
        if owner != id_bytes(account_id.as_uuid()) {
            return Err(SqliteProvisioningError::AccountMismatch(
                system_id.to_string(),
            ));
        }
        let existing_locator: String = row.get("opaque_locator");
        if existing_locator != locator {
            return Err(SqliteProvisioningError::LocatorMismatch {
                expected: locator,
                actual: existing_locator,
            });
        }
        let lifecycle: String = row.get("lifecycle_state");
        transaction.commit().await?;
        connection.close().await?;
        Ok(RegistryEntry {
            system_id,
            account_id,
            opaque_locator: existing_locator,
            lifecycle,
            updated_at: 0,
            registered: true,
        })
    }

    /// Returns the account a system database belongs to, also once it is quarantined.
    pub(crate) async fn account_of(
        &self,
        system_id: SystemId,
    ) -> Result<AccountId, SqliteProvisioningError> {
        Ok(self.registry_entry(system_id).await?.account_id)
    }

    async fn registry_entry(
        &self,
        system_id: SystemId,
    ) -> Result<RegistryEntry, SqliteProvisioningError> {
        let mut connection = open_sqlite(&self.management_path, false).await?;
        let row = sqlx::query(
            "SELECT system_id, account_id, opaque_locator, lifecycle_state \
             FROM system_database_registry WHERE system_id = ?",
        )
        .bind(id_bytes(system_id.as_uuid()))
        .fetch_optional(&mut connection)
        .await?
        .ok_or_else(|| SqliteProvisioningError::RegistryMissing(system_id.to_string()))?;
        connection.close().await?;
        registry_row(&row)
    }

    async fn registry_entries(&self) -> Result<Vec<RegistryEntry>, SqliteProvisioningError> {
        let mut connection = open_sqlite(&self.management_path, false).await?;
        let rows = sqlx::query(
            "SELECT d.system_id, d.account_id, d.opaque_locator, d.lifecycle_state, \
                    d.updated_at, EXISTS (SELECT 1 FROM system_registry r \
                        WHERE r.system_id = d.system_id) AS registered \
             FROM system_database_registry d ORDER BY d.system_id",
        )
        .fetch_all(&mut connection)
        .await?;
        connection.close().await?;
        rows.iter().map(registry_row).collect()
    }

    async fn set_phase(
        &self,
        system_id: SystemId,
        lifecycle: &'static str,
        migration_state: &'static str,
    ) -> Result<(), SqliteProvisioningError> {
        let mut connection = open_sqlite(&self.management_path, false).await?;
        sqlx::query(
            "UPDATE system_database_registry SET lifecycle_state = ?, migration_state = ?, \
             schema_version = ?, last_error_code = NULL, last_error_safe_detail = NULL, \
             updated_at = ? WHERE system_id = ?",
        )
        .bind(lifecycle)
        .bind(migration_state)
        .bind(sqlite_system_schema_version())
        .bind(epoch_millis()?)
        .bind(id_bytes(system_id.as_uuid()))
        .execute(&mut connection)
        .await?;
        connection.close().await?;
        Ok(())
    }

    async fn acquire_provisioning_lease(
        &self,
        system_id: SystemId,
    ) -> Result<(), SqliteProvisioningError> {
        let mut connection = open_sqlite(&self.management_path, false).await?;
        let now = epoch_millis()?;
        let owner = Uuid::now_v7().to_string();
        let result = sqlx::query(
            "UPDATE system_database_registry SET migration_owner = ?, \
             migration_lease_expires_at = ?, updated_at = ? WHERE system_id = ? \
             AND (migration_owner IS NULL OR migration_lease_expires_at <= ?)",
        )
        .bind(owner)
        .bind(now.saturating_add(PROVISIONING_LEASE_MILLIS))
        .bind(now)
        .bind(id_bytes(system_id.as_uuid()))
        .bind(now)
        .execute(&mut connection)
        .await?;
        connection.close().await?;
        if result.rows_affected() == 1 {
            Ok(())
        } else {
            Err(SqliteProvisioningError::ProvisioningLeaseHeld(
                system_id.to_string(),
            ))
        }
    }

    async fn activate(&self, system_id: SystemId) -> Result<(), SqliteProvisioningError> {
        let mut connection = open_sqlite(&self.management_path, false).await?;
        let now = epoch_millis()?;
        sqlx::query(
            "UPDATE system_database_registry SET lifecycle_state = 'active', \
             migration_state = 'ready', schema_version = ?, migration_owner = NULL, \
             migration_lease_expires_at = NULL, last_error_code = NULL, \
             last_error_safe_detail = NULL, activated_at = COALESCE(activated_at, ?), \
             updated_at = ? WHERE system_id = ?",
        )
        .bind(sqlite_system_schema_version())
        .bind(now)
        .bind(now)
        .bind(id_bytes(system_id.as_uuid()))
        .execute(&mut connection)
        .await?;
        connection.close().await?;
        Ok(())
    }

    async fn update_lifecycle(
        &self,
        system_id: SystemId,
        lifecycle: &'static str,
        migration_state: &'static str,
    ) -> Result<(), SqliteProvisioningError> {
        let mut connection = open_sqlite(&self.management_path, false).await?;
        sqlx::query(
            "UPDATE system_database_registry SET lifecycle_state = ?, migration_state = ?, \
             updated_at = ? WHERE system_id = ?",
        )
        .bind(lifecycle)
        .bind(migration_state)
        .bind(epoch_millis()?)
        .bind(id_bytes(system_id.as_uuid()))
        .execute(&mut connection)
        .await?;
        connection.close().await?;
        Ok(())
    }

    async fn mark_unavailable(
        &self,
        system_id: SystemId,
        code: &'static str,
        safe_detail: impl Into<String> + Send,
    ) -> Result<(), SqliteProvisioningError> {
        if !self.management_path.is_file() {
            return Ok(());
        }
        let mut connection = open_sqlite(&self.management_path, false).await?;
        sqlx::query(
            "UPDATE system_database_registry SET lifecycle_state = 'unavailable', \
             migration_state = 'failed', last_error_code = ?, last_error_safe_detail = ?, \
             migration_owner = NULL, migration_lease_expires_at = NULL, updated_at = ? \
             WHERE system_id = ?",
        )
        .bind(code)
        .bind(safe_detail.into())
        .bind(epoch_millis()?)
        .bind(id_bytes(system_id.as_uuid()))
        .execute(&mut connection)
        .await?;
        connection.close().await?;
        Ok(())
    }

    fn provisioning_dir(&self) -> PathBuf {
        self.systems_dir.join(".provisioning")
    }

    fn quarantine_dir(&self) -> PathBuf {
        self.systems_dir.join(".quarantine")
    }
}

async fn bind_system_database(
    path: &Path,
    system_id: SystemId,
    account_id: AccountId,
) -> Result<(), SqliteProvisioningError> {
    let mut connection = open_sqlite(path, false).await?;
    let existing =
        sqlx::query("SELECT system_id, account_id FROM pvlog_system_identity WHERE singleton = 1")
            .fetch_optional(&mut connection)
            .await?;
    match existing {
        Some(row) if binds(&row, system_id, account_id) => {}
        Some(_) => {
            return Err(SqliteProvisioningError::SystemBindingMismatch(
                system_id.to_string(),
            ));
        }
        None => {
            sqlx::query(
                "INSERT INTO pvlog_system_identity (singleton, system_id, account_id, bound_at) \
                 VALUES (1, ?, ?, ?)",
            )
            .bind(id_bytes(system_id.as_uuid()))
            .bind(id_bytes(account_id.as_uuid()))
            .bind(epoch_millis()?)
            .execute(&mut connection)
            .await?;
        }
    }
    connection.close().await?;
    Ok(())
}

/// Whether the pages of a system database are checked before it is routed.
#[derive(Clone, Copy)]
enum IntegrityCheck {
    /// Only the identity and schema, for a database that passed the full check
    /// when it was activated. `SQLite` reports a damaged page when it is read,
    /// and `pvlog doctor` and the storage integrity endpoint check on demand,
    /// so a start does not read every page of every system.
    Skip,
    /// `integrity_check`, before a database is activated.
    Full,
}

async fn verify_system_database(
    path: &Path,
    system_id: SystemId,
    account_id: AccountId,
    check: IntegrityCheck,
) -> Result<(), SqliteProvisioningError> {
    let mut connection = open_sqlite(path, false).await?;
    if matches!(check, IntegrityCheck::Full) {
        let integrity: String = sqlx::query_scalar("PRAGMA integrity_check")
            .fetch_one(&mut connection)
            .await?;
        if integrity != "ok" {
            return Err(SqliteProvisioningError::IntegrityCheckFailed(integrity));
        }
    }
    let schema_kind: String =
        sqlx::query_scalar("SELECT schema_kind FROM pvlog_schema_identity WHERE singleton = 1")
            .fetch_one(&mut connection)
            .await?;
    // The data schema began as the account schema and kept its marker.
    if schema_kind != "account" {
        return Err(SqliteProvisioningError::WrongSchemaKind(schema_kind));
    }
    let bound =
        sqlx::query("SELECT system_id, account_id FROM pvlog_system_identity WHERE singleton = 1")
            .fetch_optional(&mut connection)
            .await?;
    connection.close().await?;
    match bound {
        Some(row) if binds(&row, system_id, account_id) => Ok(()),
        _ => Err(SqliteProvisioningError::SystemBindingMismatch(
            system_id.to_string(),
        )),
    }
}

/// The outcome of a transition: active without a quarantine locator,
/// quarantined with one.
fn result(
    system_id: SystemId,
    account_id: AccountId,
    opaque_locator: String,
    quarantine_locator: Option<String>,
) -> SystemProvisioningResult {
    SystemProvisioningResult {
        system_id: system_id.to_string(),
        account_id: account_id.to_string(),
        opaque_locator,
        lifecycle: if quarantine_locator.is_some() {
            SystemDatabaseLifecycle::Quarantined
        } else {
            SystemDatabaseLifecycle::Active
        },
        quarantine_locator,
    }
}

/// Whether a stored identity row binds the file to this system and account.
fn binds(row: &sqlx::sqlite::SqliteRow, system_id: SystemId, account_id: AccountId) -> bool {
    row.get::<Vec<u8>, _>("system_id") == id_bytes(system_id.as_uuid())
        && row.get::<Vec<u8>, _>("account_id") == id_bytes(account_id.as_uuid())
}

fn validate_locator(locator: &str) -> Result<String, SqliteProvisioningError> {
    let path = Path::new(locator);
    let mut components = path.components();
    if matches!(components.next(), Some(Component::Normal(_))) && components.next().is_none() {
        Ok(locator.to_owned())
    } else {
        Err(SqliteProvisioningError::UnsafeLocator(locator.to_owned()))
    }
}

fn id_bytes(id: Uuid) -> Vec<u8> {
    id.as_bytes().to_vec()
}

fn registry_row(row: &sqlx::sqlite::SqliteRow) -> Result<RegistryEntry, SqliteProvisioningError> {
    let system = Uuid::from_slice(&row.get::<Vec<u8>, _>("system_id"))
        .map_err(|_| SqliteProvisioningError::InvalidIdentifier)?;
    let account = Uuid::from_slice(&row.get::<Vec<u8>, _>("account_id"))
        .map_err(|_| SqliteProvisioningError::InvalidIdentifier)?;
    Ok(RegistryEntry {
        system_id: SystemId::from_uuid(system)
            .map_err(|_| SqliteProvisioningError::InvalidIdentifier)?,
        account_id: AccountId::from_uuid(account)
            .map_err(|_| SqliteProvisioningError::InvalidIdentifier)?,
        opaque_locator: row.get("opaque_locator"),
        lifecycle: row.get("lifecycle_state"),
        updated_at: row.try_get("updated_at").unwrap_or_default(),
        registered: row.try_get("registered").unwrap_or(true),
    })
}

fn epoch_millis() -> Result<i64, SqliteProvisioningError> {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| SqliteProvisioningError::ClockBeforeUnixEpoch)?
        .as_millis();
    i64::try_from(millis).map_err(|_| SqliteProvisioningError::ClockOutOfRange)
}

struct RegistryEntry {
    system_id: SystemId,
    account_id: AccountId,
    opaque_locator: String,
    lifecycle: String,
    /// Last change of the entry; only set by [`SqliteSystemProvisioner::reconcile`].
    updated_at: i64,
    /// Whether the system was registered; only set by reconciliation.
    registered: bool,
}

/// Failure while provisioning, deprovisioning, or reconciling a system database.
#[derive(Debug, Error)]
pub enum SqliteProvisioningError {
    /// Filesystem lifecycle operation failed.
    #[error("system database filesystem operation failed: {0}")]
    Io(#[from] std::io::Error),
    /// Management or system database access failed.
    #[error("system database operation failed: {0}")]
    Sqlx(#[from] sqlx::Error),
    /// System schema migration failed.
    #[error(transparent)]
    Migration(#[from] MigrationError),
    /// The management catalog does not contain the account.
    #[error("account {0} does not exist in the management catalog")]
    AccountNotFound(String),
    /// The system is registered for another account.
    #[error("system {0} belongs to another account")]
    AccountMismatch(String),
    /// The management catalog has no routing entry for the system.
    #[error("system {0} has no database registry entry")]
    RegistryMissing(String),
    /// Existing routing metadata does not use the deterministic locator.
    #[error("system database locator mismatch: expected {expected}, found {actual}")]
    LocatorMismatch {
        /// Deterministic locator derived from the system `UUIDv7`.
        expected: String,
        /// Stored locator that cannot be trusted for activation.
        actual: String,
    },
    /// A stored locator would escape or traverse the managed root.
    #[error("unsafe system database locator: {0}")]
    UnsafeLocator(String),
    /// A lifecycle requires explicit operator recovery instead of automatic recreation.
    #[error("system {system_id} cannot be provisioned from lifecycle {lifecycle}")]
    UnsafeLifecycle {
        /// System identifier.
        system_id: String,
        /// Durable lifecycle value.
        lifecycle: String,
    },
    /// Another process owns the non-expired provisioning lease.
    #[error("system {0} is currently being provisioned by another process")]
    ProvisioningLeaseHeld(String),
    /// An active system has no physical database file.
    #[error("active system database file is missing for {0}")]
    ActiveFileMissing(String),
    /// Another file appeared at the final activation path.
    #[error("system database activation path already exists: {0}")]
    ActivationCollision(String),
    /// A quarantine file already occupies the deterministic retention path.
    #[error("system database quarantine path already exists: {0}")]
    QuarantineCollision(String),
    /// Integrity verification did not return `ok`.
    #[error("system database integrity check failed: {0}")]
    IntegrityCheckFailed(String),
    /// The physical database belongs to another system or account.
    #[error("system database identity does not match {0}")]
    SystemBindingMismatch(String),
    /// The database has the wrong schema family marker.
    #[error("expected the system schema but found {0}")]
    WrongSchemaKind(String),
    /// Registry identifiers are not valid `UUIDv7` values.
    #[error("management registry contains an invalid identifier")]
    InvalidIdentifier,
    /// The system clock cannot represent lifecycle timestamps.
    #[error("system clock is before the Unix epoch")]
    ClockBeforeUnixEpoch,
    /// The system clock cannot fit in the database timestamp representation.
    #[error("system clock is outside the supported timestamp range")]
    ClockOutOfRange,
}

impl SqliteProvisioningError {
    fn code(&self) -> &'static str {
        match self {
            Self::Io(_) => "filesystem_error",
            Self::Sqlx(_) => "database_error",
            Self::Migration(_) => "migration_error",
            Self::AccountNotFound(_) => "account_not_found",
            Self::AccountMismatch(_) => "account_mismatch",
            Self::RegistryMissing(_) => "registry_missing",
            Self::LocatorMismatch { .. } | Self::UnsafeLocator(_) => "unsafe_locator",
            Self::UnsafeLifecycle { .. } => "unsafe_lifecycle",
            Self::ProvisioningLeaseHeld(_) => "provisioning_lease_held",
            Self::ActiveFileMissing(_) => "system_file_missing",
            Self::ActivationCollision(_) => "activation_collision",
            Self::QuarantineCollision(_) => "quarantine_collision",
            Self::IntegrityCheckFailed(_) => "integrity_check_failed",
            Self::SystemBindingMismatch(_) => "system_binding_mismatch",
            Self::WrongSchemaKind(_) => "wrong_schema_kind",
            Self::InvalidIdentifier => "invalid_identifier",
            Self::ClockBeforeUnixEpoch | Self::ClockOutOfRange => "clock_error",
        }
    }
}
