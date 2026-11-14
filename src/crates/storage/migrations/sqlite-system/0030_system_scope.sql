-- no-transaction
-- A system database holds the data of one system. The account-wide tables
-- moved to the management database, so they are dropped here; the split of a
-- legacy account database copies their rows into management before a system
-- file reaches this version.
--
-- A weather run names its provider configuration, which now lives in
-- management. The reference is checked by the application, so the table is
-- rebuilt without the foreign key. Foreign keys stay off while the table is
-- swapped, or dropping the old table would cascade into its data points.
PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

CREATE TABLE weather_data_runs_rebuilt (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    system_id BLOB NOT NULL REFERENCES systems(id) ON DELETE CASCADE CHECK (length(system_id) = 16),
    provider_configuration_id BLOB NOT NULL CHECK (length(provider_configuration_id) = 16),
    source_run_key TEXT NOT NULL CHECK (length(trim(source_run_key)) > 0),
    data_kind TEXT NOT NULL CHECK (data_kind IN ('forecast', 'observed', 'reanalysis')),
    issued_at INTEGER,
    fetched_at INTEGER NOT NULL,
    valid_from INTEGER NOT NULL,
    valid_to INTEGER NOT NULL,
    resolution_seconds INTEGER NOT NULL CHECK (resolution_seconds > 0),
    spatial_kind TEXT NOT NULL CHECK (spatial_kind IN ('point', 'provider_region')),
    latitude_e6 INTEGER CHECK (latitude_e6 IS NULL OR latitude_e6 BETWEEN -90000000 AND 90000000),
    longitude_e6 INTEGER CHECK (longitude_e6 IS NULL OR longitude_e6 BETWEEN -180000000 AND 180000000),
    provider_region TEXT,
    adapter TEXT NOT NULL CHECK (length(trim(adapter)) > 0),
    source_url TEXT NOT NULL,
    license_identifier TEXT NOT NULL CHECK (length(trim(license_identifier)) > 0),
    attribution TEXT NOT NULL CHECK (length(trim(attribution)) > 0),
    provenance_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(provenance_json)),
    retention_class TEXT NOT NULL DEFAULT 'working' CHECK (retention_class IN ('working', 'issued', 'referenced')),
    retain_until INTEGER,
    referenced_at INTEGER,
    created_at INTEGER NOT NULL,
    CHECK (valid_to > valid_from),
    CHECK (data_kind <> 'forecast' OR issued_at IS NOT NULL),
    CHECK (
        (spatial_kind = 'point' AND latitude_e6 IS NOT NULL AND longitude_e6 IS NOT NULL AND provider_region IS NULL)
        OR
        (spatial_kind = 'provider_region' AND latitude_e6 IS NULL AND longitude_e6 IS NULL AND provider_region IS NOT NULL)
    ),
    UNIQUE (provider_configuration_id, source_run_key)
) STRICT;
INSERT INTO weather_data_runs_rebuilt (id, system_id, provider_configuration_id, source_run_key, data_kind, issued_at, fetched_at, valid_from, valid_to, resolution_seconds, spatial_kind, latitude_e6, longitude_e6, provider_region, adapter, source_url, license_identifier, attribution, provenance_json, retention_class, retain_until, referenced_at, created_at)
    SELECT id, system_id, provider_configuration_id, source_run_key, data_kind, issued_at, fetched_at, valid_from, valid_to, resolution_seconds, spatial_kind, latitude_e6, longitude_e6, provider_region, adapter, source_url, license_identifier, attribution, provenance_json, retention_class, retain_until, referenced_at, created_at FROM weather_data_runs;
DROP TABLE weather_data_runs;
ALTER TABLE weather_data_runs_rebuilt RENAME TO weather_data_runs;
CREATE INDEX weather_data_runs_selection_idx
    ON weather_data_runs(system_id, data_kind, issued_at DESC, valid_from, valid_to);
CREATE INDEX weather_data_runs_retention_idx
    ON weather_data_runs(retention_class, retain_until, referenced_at);
CREATE TRIGGER weather_data_runs_no_update
BEFORE UPDATE OF id, system_id, provider_configuration_id, source_run_key, data_kind,
    issued_at, fetched_at, valid_from, valid_to, resolution_seconds, spatial_kind,
    latitude_e6, longitude_e6, provider_region, adapter, source_url,
    license_identifier, attribution, provenance_json, created_at
ON weather_data_runs
BEGIN
    SELECT RAISE(ABORT, 'weather data runs are immutable');
END;

DROP TABLE webhook_delivery_attempts;
DROP TABLE webhook_deliveries;
DROP TABLE webhook_subscriptions;
DROP TABLE account_audit_events;
DROP TABLE account_jobs;
DROP TABLE import_jobs;
DROP TABLE idempotency_records;
DROP TABLE provider_configurations;
DROP TABLE pvlog_account_identity;

COMMIT;
PRAGMA foreign_keys = ON;
