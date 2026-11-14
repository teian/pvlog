# Proposal

## Why

The SQLite backend keeps one data file per account. An account with several
systems therefore shares one writer lock, one file and one backup unit across
all of them. Deleting, restoring, moving or measuring a single system means
working on a file that also holds every other system of the account. A file
per system makes the system the unit of isolation, backup and deletion,
because nearly every read and write already names exactly one system.

## What Changes

- **BREAKING** (SQLite only): the layout changes. It used to be one management
  database plus one database per account. It becomes one global management
  database plus one database per system. PostgreSQL keeps its single shared
  database.
- Account-wide state moves into the management database:
  - webhook subscriptions, deliveries and delivery attempts;
  - account audit events;
  - account jobs and import jobs;
  - idempotency records;
  - provider configurations.
- Each system database holds the system and everything that belongs to it:
  - equipment, channels and telemetry;
  - rollups and summaries;
  - alerts, tariffs, imports and exports;
  - forecasting data;
  - its transactional projection outbox.
- A system database is created when the system is created. When the system is
  deleted, its database is quarantined and the system's routing entry is
  removed. Today the routing entry is left behind. The worker deletes the
  quarantined database after a configurable retention, 48 hours by default.
- Requests are routed by system, not by account. A system database is bound to
  its system and account by a durable identity that is checked on every
  connection.
- Operations that span all systems of an account visit each system database in
  turn, or read the management database:
  - listing alerts;
  - the aggregation and yield cycles;
  - job administration.
- `pvlog migrate apply` splits existing account databases automatically:
  - every system gets its own verified database;
  - account-wide rows are copied into the management database;
  - the legacy account file is quarantined, not deleted.
- A weather run's reference to its provider configuration is checked by the
  application instead of a foreign key, because the configuration now lives in
  another database.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `time-series-storage`: the SQLite separation requirement changes from
  management plus per-account databases to management plus per-system
  databases. Account-wide state now lives in management. Provisioning and
  restore become per system.
- `self-hosting-operations`: migration, reconciliation and fresh-deployment
  requirements now refer to per-system databases. The legacy per-account
  layout is split automatically on upgrade.

## Impact

- Storage crate:
  - the router;
  - provisioning, reconciliation and quarantine;
  - migration discovery and apply;
  - the legacy split;
  - the probe;
  - every SQLite repository that holds an account handle;
  - the operational, projection and account repositories, which move to
    management.
- Migrations:
  - `sqlite-account` is renamed to `sqlite-system`;
  - a new system migration drops the account tables and binds the system
    identity;
  - new management tables for the system database registry and the
    account-wide state.
- The pvlog crate: every SQLite call site routes by system, about 30 files:
  - notifications;
  - aggregation and the yield cycle;
  - the operator CLI;
  - the operator bundle;
  - setup and system lifecycle.
- Configuration: `database.sqlite.accounts_dir` is replaced by `systems_dir`
  (default `data/systems`). The old key is still read to find legacy account
  files.
- Tests: 29 test files and about 85 SQLite tests that build account databases
  or assert the file layout.
- Operations: upgrading needs free disk space for one copy of the largest
  account database. Documentation for backup, restore and the operator bundle
  changes to per-system files.
