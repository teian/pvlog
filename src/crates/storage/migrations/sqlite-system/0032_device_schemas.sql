-- no-transaction
-- User-defined device schemas stored for one system.
PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

CREATE TABLE device_schemas (
    id TEXT NOT NULL CHECK (length(id) > 0),
    system_id BLOB NOT NULL REFERENCES systems(id) ON DELETE CASCADE CHECK (length(system_id) = 16),
    kind TEXT NOT NULL CHECK (kind IN ('inverter', 'meter', 'battery', 'sensor', 'solar_module')),
    manufacturer TEXT NOT NULL CHECK (length(trim(manufacturer)) > 0),
    model TEXT NOT NULL CHECK (length(trim(model)) > 0),
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
    document_json TEXT NOT NULL CHECK (json_valid(document_json) AND json_type(document_json) = 'object'),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    PRIMARY KEY (system_id, id)
) STRICT;

CREATE INDEX device_schemas_system_kind_idx
    ON device_schemas(system_id, kind, manufacturer, model);

COMMIT;
PRAGMA foreign_keys = ON;
