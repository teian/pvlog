# Tasks

## 1. Management schema for systems and account-wide state

- [x] 1.1 Add a management migration with `system_database_registry`, which mirrors `account_database_registry` keyed by `system_id` and carries `account_id`. Verify with a migrations test that asserts the table, the keys and the lifecycle check constraint.
- [x] 1.2 Add a management migration with the account-wide tables, each carrying `account_id` and referencing `accounts(id)`:
  - `account_webhook_subscriptions`, `account_webhook_deliveries`, `account_webhook_delivery_attempts`;
  - `account_audit_events`, `account_jobs`, `account_import_jobs`;
  - `account_idempotency_records`, `account_provider_configurations`.

  Verify with a schema test that asserts every table is present with its account key.

## 2. System schema

- [x] 2.1 Rename `migrations/sqlite-account` to `migrations/sqlite-system`, the migrator, and `MigrationKind::SqliteAccount` to `SqliteSystem`. Verify that `cargo check` is clean and the migration tests pass with unchanged checksums.
- [x] 2.2 Add two system migrations. `0029_system_identity` creates `pvlog_system_identity` and lands with the routing in group 3. `0030_system_scope` lands with group 4, because the code must stop reading the account-level tables from system files first. It does two things:
  - drops the account-level tables and `pvlog_account_identity`;
  - rebuilds `weather_data_runs` without the foreign key to `provider_configurations`.

  Verify with a schema test that asserts the identity table, that the account-level tables are gone and that the outbox tables remain.

- [x] 2.3 Give the SQLite migration runner an upper version bound (`apply_sqlite_database_to`), used for legacy account files. The test that a legacy file stops at 28 while a system file reaches the newest version lands with the split in 7.1, its first caller.

## 3. Routing and provisioning by system

- [x] 3.1 Change the configuration and `DatabaseTarget::Sqlite` to `systems_dir` (default `data/systems`). The configuration keeps `accounts_dir` as the legacy source for the split, which the CLI passes on directly. Validation rejects equal paths. Verify with the config tests and a documented example in the configuration reference.
- [x] 3.2 Replace `SqliteAccountPoolRouter`/`RoutedSqliteAccount` with `SqliteSystemPoolRouter::route(system_id)`/`RoutedSqliteSystem`:
  - resolution goes through `system_database_registry`;
  - every connection is checked against `pvlog_system_identity`;
  - pools and writer lanes are keyed by system.

  Verify that the routing tests cover a foreign file, an inactive route and pool eviction.

- [x] 3.3 Turn `SqliteAccountProvisioner` into `SqliteSystemProvisioner`, with the locator `{system_id}.sqlite3` and `.provisioning`/`.quarantine` under `systems_dir`. It covers provision, deprovision and reconcile. Verify with the provisioning tests: lease, resume, quarantine and orphan.
- [x] 3.4 Change every SQLite repository holding an account handle to a `RoutedSqliteSystem` built from `route(system_id)`, and every pvlog call site that derived the account to route by system. Verify that `cargo check` has zero warnings and the ingest, telemetry, channel, discovery, device-event, history-import, inverter, data-source, setup, sharing, dashboard, reporting, analytics, insights and forecasting tests pass.

## 4. Account-wide state in management

- [x] 4.1 Move these SQLite parts to the management pool, keyed by account:
  - webhooks, provider configurations and jobs of `OperationalRepository`;
  - the account audit of `AccountConfigurationRepository`;
  - the idempotency methods of `TelemetryRepository`.

  Verify that the operational, account configuration and telemetry repository tests pass on SQLite and PostgreSQL.

- [x] 4.2 Check the provider configuration in management before a weather run is stored. Verify with a test that a run for an unknown configuration is rejected.

## 5. Account-wide flows over several systems

- [x] 5.1 Aggregation `plant_cycle` and `yield_cycle` route each registered system and skip one that cannot be routed. The weather and calculation purges have no caller yet; they take a routed system when they get one. Verify that the aggregation and yield job tests pass with two systems of one account in separate files.
- [x] 5.2 Notifications assemble alerts from every system of the account, find an alert by id across them, and read webhooks from management. Verify with a notifications test over two systems.
- [x] 5.3 CLI job progress, cancel and retry read `account_jobs` from management. Verify with the worker/job tests.

## 6. System lifecycle

- [x] 6.1 Creating a system provisions and activates its database before the `systems` row and the `system_registry` entry are written. Verify with a lifecycle test that the file exists, is bound and is routable after creation.
- [x] 6.2 Deleting a system deprovisions it into quarantine and removes its `system_registry` entry. Verify with a test that the file is quarantined, the route is gone and the account's webhooks survive.
- [x] 6.3 Account provisioning on the first session creates only management records, and reconciliation handles a system interrupted between provisioning and registration. Verify with an authentication bootstrap test and a reconcile test.

## 7. Split of the legacy layout

- [x] 7.1 `migrate apply` migrates legacy account files up to version 28. It then splits each one:
  - check the free space;
  - copy the account-level rows into management;
  - for every system: `VACUUM INTO`, delete the other systems, migrate from 29 on, bind, verify counts and hashes, activate;
  - quarantine the legacy file.

  Verify with a migrations test on an account file with two systems that counts, hashes, webhooks and jobs match afterwards.

- [x] 7.2 Make the split resumable and refuse it without enough space. Verify with tests that interrupt after the first system and that simulate low free space.
- [x] 7.3 Document the upgrade in the upgrade and backup documentation: space needs, the split report, rollback through quarantined files, and when the legacy files can be deleted. Verify that the documented commands run as written against the demo data.

## 8. Operator tooling

- [x] 8.1 Update the operator bundle export/import, `probe_sqlite`, checkpoint/integrity commands and storage capacity reporting to system files. Verify with the operator bundle and runtime smoke tests.
- [x] 8.2 Update the README, the deploy and Compose documentation, and `.env.example` to the per-system layout. Verify that the SQLite Compose quickstart reaches readiness with an empty `systems` directory.
- [x] 8.3 Delete the quarantined databases of deleted systems after `database.sqlite.quarantine_retention_hours` (default 48, `0` keeps them) in every worker cycle. Verify with provisioning tests that only expired, unregistered systems are purged, sidecars go with them and an interrupted purge finishes.
- [x] 8.4 Start reconciliation checks only that each active file exists and is bound to its system and schema; the full `integrity_check` runs before activation and on demand with `pvlog doctor --integrity`. Verify with a test that a damaged system file is named while the others pass.

## 9. Integration

- [x] 9.1 Run the whole suite with PostgreSQL: `cargo test --workspace --all-features` with `TEST_POSTGRES_URL`, `cargo clippy-all` and `cargo fmt --check`, all clean.
- [x] 9.2 Split the demo database with `pvlog migrate apply`. Verify integrity and observation counts per system, restart server, worker and simulator, and confirm the chart, load and burst measurements match the previous results.

## Workflow follow-up

- Archive the change once it is implemented and reviewed.
