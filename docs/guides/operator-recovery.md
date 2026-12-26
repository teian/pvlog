# Operator, backup, and recovery guide

## Deployment topology

SQLite uses `management.sqlite3` for instance state and account-wide state, such
as webhooks, jobs and the account audit, and one opaque file per system for the
system's data. PostgreSQL keeps account ownership in every key. Run migrations
under the built-in lock before starting upgraded servers; never copy live SQLite
files directly. Monitor readiness, job lag, storage integrity, WAL/checkpoints,
disk capacity, provider freshness, and dead letters.

## Backup and restore

An account backup includes a versioned manifest, checksums, configuration,
telemetry segments, correction overlays, and audit metadata. A full SQLite set
coordinates the management database and every active account checkpoint.
PostgreSQL deployments integrate logical/native backups with the same manifest.
Use encryption and retention hooks supplied by the deployment environment.

For SQLite, `pvlog export OUTPUT` takes online `VACUUM INTO` snapshots and writes
a coordinated checksum manifest; `--system-database OPAQUE_FILE` limits the set
to one system. Bundles of format 1 hold one database per account; restore them
with the release that wrote them, then upgrade as described below. For PostgreSQL, create a transactionally consistent custom
archive with the deployment's pinned `pg_dump`, then package and checksum it with
`pvlog export OUTPUT --postgres-archive ARCHIVE`. Run `pvlog verify BUNDLE`, an
isolated `pvlog import BUNDLE --dry-run`, and a test restore before retention.
Encryption-at-rest and retention are deliberate post-export/pre-delete hooks:
encrypt the entire immutable bundle, record the key identifier in the external
backup catalog, verify the encrypted copy, and delete only after policy approval.

Restore into an isolated destination, verify every checksum and schema version,
run `pvlog doctor`, storage integrity and projection reconciliation, then perform
sample raw/rollup queries before activation. Account transfer and
SQLite-to-PostgreSQL imports begin with dry run and are resumable. Drill both one
account and full-instance recovery on a schedule.

## Upgrade, rollback, and maintenance

Before upgrade, record free space, estimated migration duration, current build,
backup identifier, and rollback window. Migration lock contention or failure is
fatal and must leave the prior schema usable. After upgrade, verify health,
version, storage, queues, compaction, reconciliation, indexes/partitions, provider
caches, and credential rotation schedules. Defer destructive cleanup until the
rollback window closes.

### Upgrading SQLite from one database per account

Earlier releases kept one SQLite file per account in `database.sqlite.accounts_dir`
(default `data/accounts`). This release keeps one file per system in
`database.sqlite.systems_dir` (default `data/systems`) and the account-wide state,
such as webhooks, jobs, provider configurations and the account audit, in the
management database. `pvlog migrate apply` converts an installation by itself:

1. Stop the server and the worker, and take a backup with `pvlog export`.
2. Make sure the file system of `systems_dir` has free space of at least twice
   the largest account file. The split refuses an account before writing
   anything when there is less.
3. Set `systems_dir` and keep `accounts_dir` pointing at the old files. The two
   paths must differ.
4. Run `pvlog migrate apply`. For each account it migrates the old file up to
   the last per-account version, copies the account-wide rows into management,
   gives every system a verified copy of its own data, and then moves the old
   file to `accounts_dir/.quarantine/legacy-<account>.sqlite3`. Standard error
   lists each split account and system and every account that was not split.
5. Start the server and the worker. They refuse to start while an account still
   awaits its split.

A split that stops part way leaves the old file and its route in place; running
`pvlog migrate apply` again finishes it without copying rows twice. An account
whose split fails keeps its old file, and the other accounts continue.

To roll back, restore the backup from step 1 with the previous release. The
quarantined account files are kept as they were before the split; delete them
once the new layout has served for the rollback window and a fresh backup with
`pvlog export` has been verified.

Server startup does not apply migrations. When a database has pending,
changed, dirty or unknown migrations, the server and worker refuse to start and
list each blocking database and migration in their error output. Pending
migrations are applied with `pvlog migrate apply`; a changed, dirty or unknown
migration points at the backup taken before the upgrade or the release that
wrote the database instead, because this release must not apply on top of it.

Maintenance ownership is explicit: `pvlog migrate plan/status/apply` owns schema,
partition-horizon, and index changes; the continuous worker owns leased
compaction, rollup/projection reconciliation, provider-cache refresh, and bounded
dead-letter retries; `pvlog doctor` owns read-only schema checks, and
`pvlog doctor --integrity` reads every page of every SQLite database with
`integrity_check`, which takes seconds per gigabyte; and
the system router owns bounded WAL checkpoints and idle-pool eviction. At start
the worker reconciles the system databases: it completes or rolls back an
interrupted creation or deletion, moves unknown files to quarantine, and checks
that each active file exists and is bound to its system. It does not read every
page: a new file passes the full check before it is activated, SQLite reports a
damaged page when it is read, and `pvlog doctor --integrity` checks on demand. Deleting a
system moves its database to `systems_dir/.quarantine`; the worker deletes it
for good once `database.sqlite.quarantine_retention_hours` (default 48, `0`
keeps it forever) have passed. Take a backup before that time if the data may
still be needed. Unknown files moved to quarantine are never deleted
automatically. Inspect
dead letters before administrative replay. Rotate API credentials and connector
secret references through their scoped administration resources, never by
editing hashes. Capacity maintenance uses the health surfaces and the certified
profile thresholds; a failing integrity result produces a repair plan rather
than silent mutation.

Troubleshooting order: readiness problem details, correlated request/job ID,
secret-redacted logs and traces, database reachability, disk/WAL state, queue
lag/dead letters, corrupt-segment repair plan, then external provider/webhook
circuit state. Repair commands must not silently mutate unverifiable data.

## Observability baseline

Production logs are structured JSON and authorization/cookie headers are marked
sensitive. Preserve `x-request-id` through the reverse proxy and include the job
ID in worker events. When telemetry is enabled, PVLog exports HTTP request spans,
request counts, and duration histograms through provider-neutral OTLP/HTTP. The
browser exporter is independently disabled by default and must target the same
trusted collector without embedding collector credentials in source.

Dashboards should chart request/error latency, ingestion rejection/backpressure,
job and projection lag, webhook/provider circuit state, compaction throughput,
WAL/checkpoint age, database/disk capacity, and integrity results. Alert on
readiness loss, sustained p95 regression, exhausted capacity, dead-letter growth,
stale backups, and failed integrity checks; avoid labels containing users,
tokens, request bodies, or high-cardinality observation IDs.

## Log output format

The server writes human-readable text logs by default. Inside a container that
collects structured logs (Docker or Kubernetes) it writes one JSON object per
line instead; detection uses `PVLOG_CONTAINER=1` or the container marker files
and cgroup. Set `PVLOG_LOGGING__FORMAT=text` or `json` to choose explicitly.
The Compose deployment sets `PVLOG_CONTAINER=1`.
