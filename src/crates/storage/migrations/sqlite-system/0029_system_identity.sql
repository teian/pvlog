-- A data file holds exactly one system. The binding is written once when
-- the file is provisioned and checked on every connection, so a file can
-- never be served for another system or account.
CREATE TABLE pvlog_system_identity (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    system_id BLOB NOT NULL CHECK (length(system_id) = 16),
    account_id BLOB NOT NULL CHECK (length(account_id) = 16),
    bound_at INTEGER NOT NULL
) STRICT;

CREATE TRIGGER pvlog_system_identity_immutable
BEFORE UPDATE ON pvlog_system_identity
BEGIN
    SELECT RAISE(ABORT, 'system identity is immutable');
END;
