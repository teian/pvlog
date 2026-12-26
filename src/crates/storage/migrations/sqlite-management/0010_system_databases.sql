-- One SQLite data file per system: the route of each system to its file and
-- the state of the file's lifecycle and migrations.
CREATE TABLE system_database_registry (
    system_id BLOB PRIMARY KEY CHECK (length(system_id) = 16),
    account_id BLOB NOT NULL REFERENCES accounts(id) ON DELETE CASCADE CHECK (length(account_id) = 16),
    opaque_locator TEXT NOT NULL,
    lifecycle_state TEXT NOT NULL CHECK (lifecycle_state IN ('reserved', 'creating', 'migrating', 'verifying', 'active', 'unavailable', 'quarantined', 'deleting')),
    schema_version INTEGER NOT NULL DEFAULT 0 CHECK (schema_version >= 0),
    migration_state TEXT NOT NULL DEFAULT 'pending' CHECK (migration_state IN ('pending', 'running', 'ready', 'failed')),
    migration_owner TEXT,
    migration_lease_expires_at INTEGER,
    last_error_code TEXT,
    last_error_safe_detail TEXT,
    source_sequence INTEGER NOT NULL DEFAULT 0 CHECK (source_sequence >= 0),
    projected_sequence INTEGER NOT NULL DEFAULT 0 CHECK (projected_sequence >= 0),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    activated_at INTEGER,
    UNIQUE (opaque_locator),
    CHECK (instr(opaque_locator, '/') = 0),
    CHECK (instr(opaque_locator, '\') = 0),
    CHECK (opaque_locator NOT IN ('.', '..')),
    CHECK (projected_sequence <= source_sequence)
) STRICT;

CREATE INDEX system_database_registry_account_idx
    ON system_database_registry(account_id, lifecycle_state);
CREATE INDEX system_database_registry_state_idx
    ON system_database_registry(lifecycle_state, migration_state, updated_at);

CREATE TABLE system_provisioning_log (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    system_id BLOB NOT NULL CHECK (length(system_id) = 16),
    account_id BLOB NOT NULL REFERENCES accounts(id) ON DELETE CASCADE CHECK (length(account_id) = 16),
    transition_from TEXT,
    transition_to TEXT NOT NULL,
    attempt INTEGER NOT NULL CHECK (attempt > 0),
    safe_detail_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(safe_detail_json)),
    occurred_at INTEGER NOT NULL
) STRICT;

CREATE INDEX system_provisioning_log_system_idx
    ON system_provisioning_log(system_id, occurred_at, id);
