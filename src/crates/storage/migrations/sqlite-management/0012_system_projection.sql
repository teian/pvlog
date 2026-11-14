-- Each system database numbers its projection events on its own, so the
-- applied events are recorded per system. The checkpoint is the pair
-- source_sequence/projected_sequence of the system's registry entry.
CREATE TABLE system_projection_inbox (
    system_id BLOB NOT NULL CHECK (length(system_id) = 16),
    account_id BLOB NOT NULL REFERENCES accounts(id) ON DELETE CASCADE CHECK (length(account_id) = 16),
    source_sequence INTEGER NOT NULL CHECK (source_sequence > 0),
    event_id BLOB NOT NULL CHECK (length(event_id) = 16),
    event_kind TEXT NOT NULL CHECK (event_kind IN ('upsert', 'invalidate', 'delete')),
    payload_hash BLOB NOT NULL CHECK (length(payload_hash) = 32),
    received_at INTEGER NOT NULL,
    applied_at INTEGER NOT NULL,
    PRIMARY KEY (system_id, source_sequence),
    UNIQUE (system_id, event_id)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER system_projection_inbox_no_update
BEFORE UPDATE ON system_projection_inbox
BEGIN
    SELECT RAISE(ABORT, 'projection inbox records are append-only');
END;

-- Deleting the account removes its records with it; a single record is never
-- deleted on its own.
CREATE TRIGGER system_projection_inbox_no_delete
BEFORE DELETE ON system_projection_inbox
WHEN EXISTS (SELECT 1 FROM accounts WHERE id = OLD.account_id)
BEGIN
    SELECT RAISE(ABORT, 'projection inbox records are append-only');
END;

-- The account-keyed checkpoint and inbox counted the events of one shared
-- account file. Projections are idempotent, so the systems replay their
-- outboxes into the new inbox.
DROP TABLE account_projection_inbox;
DROP TABLE account_projection_checkpoints;
