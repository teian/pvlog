-- User-defined device schemas stored for one system.
CREATE TABLE account_data.device_schemas (
    account_id UUID NOT NULL,
    system_id UUID NOT NULL,
    id TEXT NOT NULL CHECK (char_length(id) > 0),
    kind TEXT NOT NULL CHECK (kind IN ('inverter', 'meter', 'battery', 'sensor', 'solar_module')),
    manufacturer TEXT NOT NULL CHECK (char_length(btrim(manufacturer)) > 0),
    model TEXT NOT NULL CHECK (char_length(btrim(model)) > 0),
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
    document JSONB NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
    PRIMARY KEY (account_id, system_id, id),
    FOREIGN KEY (account_id, system_id)
        REFERENCES account_data.systems(account_id, id) ON DELETE CASCADE
);

CREATE INDEX device_schemas_system_kind_idx
    ON account_data.device_schemas(account_id, system_id, kind, manufacturer, model);
