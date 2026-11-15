# Design

## Context

See proposal.md for the motivation. The current state, from an inventory of the code:

- **Routing.** `SqliteAccountPoolRouter::route(account_id)` resolves `account_database_registry` in management. It keeps one lazy pool and one writer lane per account and checks `pvlog_account_identity` on every new connection. Almost every caller already has a `system_id` and derives the account from `system_registry`.
- **Account-level tables.** The account database holds 50 tables. 40 are keyed by `system_id` or are children of such tables, for example `pv_strings`, `telemetry_hot_extended_values` and `weather_data_points`. The remaining tables are account-level:
  - `webhook_*`, `account_audit_events`, `account_jobs`, `import_jobs`, `idempotency_records` and `provider_configurations`;
  - the projection outbox;
  - the identity tables.
- **Account-wide code paths.** These run without a `system_id`:
  - notifications: list alerts, update or delete an alert by id, webhooks;
  - CLI job administration: progress, cancel and retry by `JobId`;
  - `aggregation::plant_cycle` and `yield_cycle`, which route once per account and loop over its systems on one handle;
  - purges that cover every system: expired history imports, weather runs and calculation runs.
- **Provisioning.** `SqliteAccountProvisioner` provisions on a user's first session, with a reserve → lease → migrate temp file → bind → verify → rename → activate state machine and quarantine on deprovision. Nothing provisions on system creation.
- **System deletion.** Deleting a system deletes the `systems` row, which cascades to its data. The `system_registry` row is left in management.
- **PostgreSQL** is out of scope. It shares the trait signatures, so those must keep working for both backends.

## Goals / Non-Goals

**Goals:**

- One system per SQLite data file. Every system-scoped read and write goes through a route keyed by `system_id`.
- An automatic, resumable and verifiable upgrade from the per-account layout.
- Reuse the existing provisioning state machine, quarantine and identity binding, keyed by system instead of account.

**Non-Goals:**

- Changing the PostgreSQL layout.
- Cross-system SQL inside SQLite. Account-wide views are assembled in the application.
- Deleting legacy files. They are quarantined, and deleting them is left to the operator.

## Decisions

### 1. The system schema continues the account migration history

`migrations/sqlite-account` is renamed to `migrations/sqlite-system`. Checksums depend only on the SQL, so files at version 28 stay valid. A new migration `0029_system_scope` makes three changes:

- it creates `pvlog_system_identity (singleton, system_id, account_id)`;
- it drops the account-level tables listed in the proposal and `pvlog_account_identity`;
- it rebuilds `weather_data_runs` without the foreign key to `provider_configurations`.

The projection outbox stays.

_Alternative:_ a fresh `sqlite-system` baseline. It would need a second set of 28 migrations to stay in sync during the transition, and copied legacy files would not match it. Continuing the history lets a copy of a legacy file become a system database by applying the remaining migrations.

### 2. The outbox stays in the system database

Projection events must commit atomically with the system write that causes them. That is the reason the outbox exists. Its events already carry `system_id`, and reconciliation visits each system database instead of each account database.

Each system file numbers its events on its own, so the checkpoint moves to the system as well:

- `source_sequence` and `projected_sequence` of `system_database_registry` replace `account_projection_checkpoints`;
- `system_projection_inbox`, keyed by `(system_id, source_sequence)`, replaces `account_projection_inbox`.

Both account tables are dropped. Projections are idempotent, so the systems replay their outboxes into the new inbox. A system copied out of a legacy account file keeps only its own outbox events. The split renumbers them without gaps, so the sequence check of the reconciliation holds.

### 3. Account-wide state lives in management, keyed by `account_id`

New management migrations create these tables with an `account_id` column referencing `accounts(id)`:

- `account_webhook_subscriptions`, `account_webhook_deliveries` and `account_webhook_delivery_attempts`;
- `account_audit_events` and `account_jobs`;
- `account_import_jobs`, `account_idempotency_records` and `account_provider_configurations`.

The SQLite repositories for webhooks, providers, jobs, account audit and idempotency use the shared management pool. This applies to `OperationalRepository`, the account audit part of `AccountConfigurationRepository`, and the idempotency methods of `TelemetryRepository`. The writes that shared a transaction with system tables do not move: `insert_observation_transactional` writes its audit event and is used only in tests. Its audit row becomes a separate management write after the system commit.

_Alternative:_ a small account database. The user rejected it, because it keeps three kinds of files.

### 4. Router and registry

A new management table `system_database_registry` mirrors `account_database_registry`, keyed by `system_id` with `account_id`. It holds the locator, lifecycle, migration state, lease and schema version.

- `SqliteAccountPoolRouter` becomes `SqliteSystemPoolRouter`, and `route(system_id)` returns a `RoutedSqliteSystem` with `system_id()` and `account_id()`.
- Pools, writer lanes and limits are keyed by system. The limit `max_open_system_pools` keeps the default of 128 and is the number of systems with an open pool.
- `cache_size_kib` applies per connection, as today. Many small systems need less page cache each, but nothing changes automatically. The default stays 64 MB and is documented as per connection.

Call sites that compute `system_registry(system_id) → account_id → route(account_id)` become `route(system_id)`.

### 5. Provisioning per system

`SqliteAccountProvisioner` becomes `SqliteSystemProvisioner`. It runs the same state machine on `system_database_registry`, the locator is `{system_id}.sqlite3`, and the file lives in `systems_dir` with `.provisioning` and `.quarantine` beneath it.

- **Create:** system creation provisions the database first, then inserts the `systems` row, then saves `system_registry`. If the process stops between those steps, reconciliation finds either a provisioned database without a `systems` row, or a `systems` row without a registry entry. It completes or quarantines it.
- **Delete:** system deletion deprovisions, which quarantines the file and marks the registry. It also removes the `system_registry` row. Each worker cycle deletes the quarantined file and then the `system_database_registry` row of every deleted system quarantined longer than `quarantine_retention_hours` (default 48, `0` disables it).
- **First session:** account provisioning no longer creates a database. `provision_personal_account` only creates the management records.

### 6. Account-wide operations iterate systems

- Aggregation and yield cycles loop over `management.registered_systems()` and route each system. The channel aggregation already does this.
- Notifications list alerts by routing every system of the account and merging the results. Update and delete by `AlertRuleId` look the rule up in each system database until it is found; accounts have a handful of systems. Webhooks go to management.
- CLI job administration reads `account_jobs` from management.
- Purges run per system database inside the per-system cycles.

### 7. Configuration

`DatabaseTarget::Sqlite { management_path, systems_dir }`.

- The configuration gains `database.sqlite.systems_dir`, with the default `data/systems`.
- `accounts_dir` stays as the legacy source. Its default `data/accounts` is used only when that directory exists.
- Validation rejects equal paths.
- The legacy directory is not part of `DatabaseTarget`. Only `migrate apply` needs it, so the CLI passes it to the split directly. Every other code path sees the new layout alone.

### 8. Split of the legacy layout inside `migrate apply`

`apply_sqlite` runs in this order:

1. Management migrations, which include the new tables.
2. Every legacy account file is migrated up to version 28 only. The migration runner gets an upper bound for legacy files.
3. Each legacy account is split, resumably, with this procedure:
   1. Check that the free space is at least twice the legacy file size, room for the full copy of a system and its compacted result; refuse the split otherwise.
   2. Copy the account-level rows into management, in one management transaction that attaches the legacy file. `INSERT OR IGNORE` on the UUID keys makes a repeat a no-op.
   3. For each system in the legacy `systems` table:
      - reserve `system_database_registry`;
      - `VACUUM INTO` a temp file under `.provisioning`, which gives a consistent, compact copy without stopping readers;
      - on the copy, with foreign keys and triggers off, delete every other system: `DELETE … WHERE system_id <> ?` on every table with a `system_id`, then the other `systems` rows, then rows whose parent is gone, until none is left; the projection events are numbered anew without gaps, and the management projection of the system restarts from sequence 0;
      - apply the system migrations from version 29 on;
      - bind `pvlog_system_identity` and verify it, checking the observation count and the canonical hash sum against the legacy file;
      - rename the file into place and activate it.
   4. When every system is active, move the legacy file to `accounts_dir/.quarantine/legacy-{account_id}.sqlite3`, mark its `account_database_registry` entry `quarantined`, and record the transition in `account_provisioning_log`.
4. Every system database is migrated.

An interrupted split leaves the legacy file and its active account route in place. Systems whose registry is not active yet are redone. Requests are routed by system only after the split; until then a legacy account still in the registry is served unchanged, because startup rejects an incompatible schema and `migrate apply` must finish first.

_Alternative:_ copying table by table through `ATTACH` and `INSERT … SELECT` with system filters. That needs a column list per table and has to follow every schema change. `VACUUM INTO` plus a cascading delete needs no knowledge of the tables.

### 9. Tables without a production writer

`import_jobs`, `webhook_deliveries`, `webhook_delivery_attempts` and `export_jobs` have no Rust queries.

- The first three move to management as decided, so their eventual features are account-wide.
- `export_jobs` stays in the system database, because its rows name a system. Legacy rows with a NULL `system_id` are dropped and counted in the split report.

## Risks / Trade-offs

- [Split time is proportional to the number of systems times the size of the account: every copy deletes the other systems] → The common case is one system per account, which costs one `VACUUM INTO` and an empty delete. For several systems the time is reported per system. The demo has 2 systems in 1.6 GB.
- [Disk use during the split: one temp copy, and the quarantined legacy file stays] → Free space is checked before each account. The documentation tells operators they can delete the quarantined file once the split is verified.
- [Account-wide reads become N queries] → Accounts have few systems. The pools stay open and are capped by `max_open_system_pools`.
- [The audit event and the observation are no longer one transaction] → The only such writer is test-only. The audit row is written after the commit, and a crash in between loses only the audit row, never the observation.
- [The weather run's foreign key becomes an application check] → The insert path checks the configuration in management. A provider configuration is retired, never deleted, while runs reference it.
- [Many systems mean many open files] → Pools are lazy and idle pools are evicted. The probe and pool reporting count files per system.

## Migration Plan

1. Release with the split in `migrate apply`. Startup rejects any legacy account file that has not been split, just as it rejects an incompatible schema.
2. Operators take a backup, then run `pvlog migrate apply`. The split report lists systems, observation counts, verification results and quarantined files.
3. Rollback before the split is restoring the backup. After the split, the quarantined legacy files together with the management backup restore the old layout on the previous release.
4. Deleting quarantined legacy files is left to the operator, as safe upgrades require for destructive cleanup.
