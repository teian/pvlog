-- Account-wide state that belongs to no single system. It used to live in
-- the account's data file; with one data file per system it lives here.

CREATE TABLE account_audit_events (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    account_id BLOB NOT NULL REFERENCES accounts(id) ON DELETE CASCADE CHECK (length(account_id) = 16),
    occurred_at INTEGER NOT NULL,
    request_id BLOB CHECK (request_id IS NULL OR length(request_id) = 16),
    actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'api_credential', 'legacy_credential', 'system', 'worker')),
    actor_id BLOB CHECK (actor_id IS NULL OR length(actor_id) = 16),
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id BLOB CHECK (target_id IS NULL OR length(target_id) = 16),
    outcome TEXT NOT NULL CHECK (outcome IN ('succeeded', 'denied', 'failed')),
    previous_event_hash BLOB CHECK (previous_event_hash IS NULL OR length(previous_event_hash) = 32),
    event_hash BLOB NOT NULL CHECK (length(event_hash) = 32),
    safe_metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(safe_metadata_json)),
    UNIQUE (account_id, event_hash)
) STRICT;
CREATE INDEX account_audit_events_time_idx
    ON account_audit_events(account_id, occurred_at DESC, id);
CREATE INDEX account_audit_events_actor_idx
    ON account_audit_events(account_id, actor_type, actor_id, occurred_at DESC);
CREATE TRIGGER account_audit_events_no_update
BEFORE UPDATE ON account_audit_events
BEGIN
    SELECT RAISE(ABORT, 'account audit events are append-only');
END;
-- Deleting the account removes its audit trail with it; a single event is
-- never deleted on its own.
CREATE TRIGGER account_audit_events_no_delete
BEFORE DELETE ON account_audit_events
WHEN EXISTS (SELECT 1 FROM accounts WHERE id = OLD.account_id)
BEGIN
    SELECT RAISE(ABORT, 'account audit events are append-only');
END;

CREATE TABLE account_jobs (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    account_id BLOB NOT NULL REFERENCES accounts(id) ON DELETE CASCADE CHECK (length(account_id) = 16),
    job_kind TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending', 'leased', 'retry_wait', 'completed', 'failed', 'dead_letter', 'cancelled')),
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    idempotency_key TEXT,
    priority INTEGER NOT NULL DEFAULT 0,
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    max_attempts INTEGER NOT NULL CHECK (max_attempts > 0),
    available_at INTEGER NOT NULL,
    lease_owner TEXT,
    lease_expires_at INTEGER,
    last_heartbeat_at INTEGER,
    safe_error_code TEXT,
    safe_error_detail TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    completed_at INTEGER,
    UNIQUE (account_id, job_kind, idempotency_key)
) STRICT;
CREATE INDEX account_jobs_dispatch_idx
    ON account_jobs(account_id, state, priority DESC, available_at, lease_expires_at);

CREATE TABLE account_idempotency_records (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    account_id BLOB NOT NULL REFERENCES accounts(id) ON DELETE CASCADE CHECK (length(account_id) = 16),
    principal_type TEXT NOT NULL CHECK (principal_type IN ('user', 'api_credential', 'legacy_credential', 'system')),
    principal_id BLOB NOT NULL CHECK (length(principal_id) = 16),
    operation TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    request_hash BLOB NOT NULL CHECK (length(request_hash) = 32),
    response_status INTEGER NOT NULL CHECK (response_status BETWEEN 100 AND 599),
    response_json TEXT NOT NULL CHECK (json_valid(response_json)),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    UNIQUE (account_id, principal_type, principal_id, operation, idempotency_key),
    CHECK (expires_at > created_at)
) STRICT;
CREATE INDEX account_idempotency_records_expiry_idx
    ON account_idempotency_records(account_id, expires_at);

CREATE TABLE account_import_jobs (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    account_id BLOB NOT NULL REFERENCES accounts(id) ON DELETE CASCADE CHECK (length(account_id) = 16),
    requested_by BLOB CHECK (requested_by IS NULL OR length(requested_by) = 16),
    source_identifier TEXT,
    format TEXT NOT NULL,
    dry_run INTEGER NOT NULL DEFAULT 1 CHECK (dry_run IN (0, 1)),
    state TEXT NOT NULL CHECK (state IN ('pending', 'validating', 'ready', 'running', 'completed', 'failed', 'cancelled')),
    artifact_locator TEXT,
    artifact_checksum BLOB CHECK (artifact_checksum IS NULL OR length(artifact_checksum) = 32),
    validation_report_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(validation_report_json)),
    safe_error_code TEXT,
    safe_error_detail TEXT,
    created_at INTEGER NOT NULL,
    started_at INTEGER,
    completed_at INTEGER,
    expires_at INTEGER,
    UNIQUE (account_id, source_identifier)
) STRICT;
CREATE INDEX account_import_jobs_state_created_idx
    ON account_import_jobs(account_id, state, created_at);

CREATE TABLE account_provider_configurations (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    account_id BLOB NOT NULL REFERENCES accounts(id) ON DELETE CASCADE CHECK (length(account_id) = 16),
    provider_kind TEXT NOT NULL CHECK (provider_kind IN ('insolation', 'regional_supply', 'weather', 'export')),
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
    endpoint_url TEXT,
    credential_secret_ref TEXT,
    configuration_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(configuration_json)),
    license_metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(license_metadata_json)),
    circuit_state TEXT NOT NULL DEFAULT 'closed' CHECK (circuit_state IN ('closed', 'open', 'half_open')),
    last_success_at INTEGER,
    last_failure_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (account_id, provider_kind, name)
) STRICT;
CREATE INDEX account_provider_configurations_enabled_kind_idx
    ON account_provider_configurations(account_id, enabled, provider_kind);

CREATE TABLE account_webhook_subscriptions (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    account_id BLOB NOT NULL REFERENCES accounts(id) ON DELETE CASCADE CHECK (length(account_id) = 16),
    name TEXT NOT NULL,
    endpoint_url TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending_verification', 'active', 'disabled', 'deleted')),
    event_types_json TEXT NOT NULL CHECK (json_valid(event_types_json)),
    encryption_key_id TEXT NOT NULL,
    encrypted_signing_secret BLOB NOT NULL,
    verification_digest BLOB CHECK (verification_digest IS NULL OR length(verification_digest) = 32),
    verified_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    UNIQUE (account_id, name),
    CHECK (endpoint_url LIKE 'https://%' OR endpoint_url LIKE 'http://%')
) STRICT;
CREATE INDEX account_webhook_subscriptions_state_idx
    ON account_webhook_subscriptions(account_id, state, updated_at);

CREATE TABLE account_webhook_deliveries (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    subscription_id BLOB NOT NULL REFERENCES account_webhook_subscriptions(id) ON DELETE CASCADE CHECK (length(subscription_id) = 16),
    event_id BLOB NOT NULL CHECK (length(event_id) = 16),
    event_type TEXT NOT NULL,
    schema_version INTEGER NOT NULL CHECK (schema_version > 0),
    payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
    state TEXT NOT NULL CHECK (state IN ('pending', 'leased', 'delivered', 'retry_wait', 'dead_letter')),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    next_attempt_at INTEGER NOT NULL,
    lease_owner TEXT,
    lease_expires_at INTEGER,
    created_at INTEGER NOT NULL,
    delivered_at INTEGER,
    UNIQUE (subscription_id, event_id)
) STRICT;
CREATE INDEX account_webhook_deliveries_dispatch_idx
    ON account_webhook_deliveries(state, next_attempt_at, lease_expires_at);

CREATE TABLE account_webhook_delivery_attempts (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    delivery_id BLOB NOT NULL REFERENCES account_webhook_deliveries(id) ON DELETE CASCADE CHECK (length(delivery_id) = 16),
    attempt_number INTEGER NOT NULL CHECK (attempt_number > 0),
    started_at INTEGER NOT NULL,
    completed_at INTEGER,
    outcome TEXT NOT NULL CHECK (outcome IN ('succeeded', 'retryable_failure', 'permanent_failure', 'security_failure')),
    response_status INTEGER CHECK (response_status IS NULL OR response_status BETWEEN 100 AND 599),
    safe_error_code TEXT,
    safe_response_metadata_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(safe_response_metadata_json)),
    UNIQUE (delivery_id, attempt_number)
) STRICT;
