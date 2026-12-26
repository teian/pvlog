# Spec Delta

## MODIFIED Requirements

### Requirement: Reproducible deployment profiles

The project SHALL provide versioned unprivileged container images and documented Compose profiles for SQLite and PostgreSQL, with immutable application images, persistent data volumes, an `.env.example`, and provider-neutral OIDC/OAuth2 connector configuration. The SQLite profile SHALL place the management database and opaque per-system database files beneath separately identifiable managed paths in the persistent data volume.

#### Scenario: Fresh SQLite deployment starts

- **WHEN** an operator follows the documented SQLite Compose quickstart with generated secrets
- **THEN** the server, worker, migration, and readiness checks succeed with a management database, an empty managed system directory, persistent storage, and no external database dependency

#### Scenario: First system is created

- **WHEN** a user creates their first system on a fresh SQLite deployment
- **THEN** a verified database for that system is provisioned and activated before the system is reported as created

### Requirement: Controlled schema migrations

The system SHALL provide explicit migration planning/status/application commands, acquire database migration locks, record checksums and versions, and prevent incompatible application startup against an unsupported schema. SQLite tooling SHALL report and migrate the management database and every registered system database independently with bounded concurrency and resumable per-system state.

#### Scenario: Two replicas attempt migration

- **WHEN** two instances attempt to migrate the same database concurrently
- **THEN** only the lock holder applies migrations and the other exits or waits without duplicating schema changes

#### Scenario: One account migration fails

- **WHEN** the migration of a legacy SQLite account database or its split fails while other accounts succeed
- **THEN** the failed account keeps its legacy database and route with an actionable status and healthy accounts are not rolled back

#### Scenario: One system migration fails

- **WHEN** a SQLite system database fails migration or verification while other system migrations succeed
- **THEN** the failed system remains isolated with an actionable status and healthy migrated systems are not rolled back or silently served through the old schema

### Requirement: Operational maintenance

The system SHALL provide administrator commands and scheduled jobs for per-file SQLite WAL checkpoints/integrity, orphaned/missing system database reconciliation, bounded pool and file-descriptor reporting, PostgreSQL partition horizon and index maintenance, compaction, rollup reconciliation, job retry/dead-letter handling, credential rotation, and storage capacity reporting.

#### Scenario: Future partition is missing

- **WHEN** PostgreSQL partition monitoring detects that the configured future horizon is below threshold
- **THEN** the system creates or reports the required partition before ingestion reaches the uncovered range

#### Scenario: Orphaned system database is found

- **WHEN** reconciliation finds a system database file that no registered system routes to
- **THEN** the file is moved to quarantine and reported, never deleted

## ADDED Requirements

### Requirement: Automatic split of per-account SQLite databases

Applying migrations SHALL convert a SQLite installation that stores one database per account into one database per system. Every system SHALL receive its own verified database, account-wide state SHALL be copied into the management database, and each legacy account database SHALL be moved to quarantine only after all of its systems are verified and routed.

#### Scenario: Account with two systems is upgraded

- **WHEN** an operator applies migrations to an installation whose account database holds two systems
- **THEN** both systems are served from their own databases with the same observation counts and hashes as before, and the account's webhooks, jobs and audit events are readable from management

#### Scenario: Split is interrupted

- **WHEN** the split stops before an account's systems are all verified
- **THEN** the legacy account database stays in place and routing is unchanged, and applying migrations again completes the split without duplicating rows

#### Scenario: Not enough disk space

- **WHEN** the free space in the managed path is smaller than twice the legacy account database that is about to be split
- **THEN** the split of that account is refused with an actionable error before any file is written
