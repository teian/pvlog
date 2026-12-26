-- no-transaction
-- Generic device kinds and truly optional string configuration.
PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

-- Latest reported identity gains the generic metadata.
ALTER TABLE reported_devices ADD COLUMN manufacturer TEXT;
ALTER TABLE reported_devices ADD COLUMN ac_power_watts INTEGER
    CHECK (ac_power_watts IS NULL OR ac_power_watts >= 0);
ALTER TABLE reported_devices ADD COLUMN capacity_watts INTEGER
    CHECK (capacity_watts IS NULL OR capacity_watts >= 0);
ALTER TABLE reported_devices ADD COLUMN mppt_count INTEGER
    CHECK (mppt_count IS NULL OR mppt_count BETWEEN 0 AND 255);
ALTER TABLE reported_devices ADD COLUMN role TEXT
    CHECK (role IS NULL OR role IN ('grid', 'consumption', 'production', 'submeter'));

-- Discovery proposals keep the reported kind and identity so they can be
-- listed and adopted without consulting the latest reported identity.
ALTER TABLE equipment_discovery_proposals ADD COLUMN kind TEXT NOT NULL DEFAULT 'inverter'
    CHECK (kind IN ('inverter', 'meter', 'battery', 'sensor'));
ALTER TABLE equipment_discovery_proposals ADD COLUMN manufacturer TEXT;
ALTER TABLE equipment_discovery_proposals ADD COLUMN role TEXT
    CHECK (role IS NULL OR role IN ('grid', 'consumption', 'production', 'submeter'));
ALTER TABLE equipment_discovery_proposals ADD COLUMN capacity_watts INTEGER
    CHECK (capacity_watts IS NULL OR capacity_watts >= 0);

-- First-class meter and battery equipment attributes.
ALTER TABLE equipment ADD COLUMN meter_role TEXT
    CHECK (meter_role IS NULL OR meter_role IN ('grid', 'consumption', 'production', 'submeter'));
ALTER TABLE equipment ADD COLUMN battery_capacity_wh INTEGER
    CHECK (battery_capacity_wh IS NULL OR battery_capacity_wh >= 0);

-- MPPT trackers exist independently of any string configuration.
CREATE TABLE inverter_trackers (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    inverter_id BLOB NOT NULL REFERENCES inverters(id) ON DELETE CASCADE CHECK (length(inverter_id) = 16),
    tracker_number INTEGER NOT NULL CHECK (tracker_number BETWEEN 1 AND 255),
    UNIQUE (inverter_id, tracker_number)
) STRICT;

-- PV strings drop the mandatory module count and total peak power.
-- Several strings may reference the same tracker number.
CREATE TABLE pv_strings_rebuilt (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    inverter_id BLOB NOT NULL REFERENCES inverters(id) ON DELETE CASCADE CHECK (length(inverter_id) = 16),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    tracker_number INTEGER CHECK (tracker_number IS NULL OR tracker_number BETWEEN 1 AND 255),
    panel_count INTEGER CHECK (panel_count IS NULL OR panel_count > 0),
    panel_manufacturer TEXT,
    panel_model TEXT,
    rated_power_watts INTEGER CHECK (rated_power_watts IS NULL OR rated_power_watts > 0),
    orientation_degrees INTEGER CHECK (orientation_degrees IS NULL OR orientation_degrees BETWEEN 0 AND 359),
    tilt_degrees INTEGER CHECK (tilt_degrees IS NULL OR tilt_degrees BETWEEN 0 AND 90),
    effective_from INTEGER NOT NULL,
    effective_to INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    value_provenance TEXT NOT NULL DEFAULT 'manual'
        CHECK (value_provenance IN ('manual', 'catalog_copied', 'catalog_customized')),
    module_specification_snapshot_json TEXT
        CHECK (module_specification_snapshot_json IS NULL OR json_valid(module_specification_snapshot_json)),
    module_catalog_entry_id TEXT,
    module_catalog_revision TEXT,
    module_peak_power_watts INTEGER
        CHECK (module_peak_power_watts IS NULL OR module_peak_power_watts > 0),
    total_peak_power_watts INTEGER
        CHECK (total_peak_power_watts IS NULL OR total_peak_power_watts > 0),
    temperature_coefficient_ppm_per_celsius INTEGER
        CHECK (temperature_coefficient_ppm_per_celsius IS NULL
            OR temperature_coefficient_ppm_per_celsius BETWEEN -20000 AND 0),
    shading_json TEXT NOT NULL DEFAULT '[]'
        CHECK (json_valid(shading_json) AND json_type(shading_json) = 'array'),
    CHECK (effective_to IS NULL OR effective_to > effective_from),
    CHECK (panel_count IS NOT NULL OR rated_power_watts IS NULL),
    CHECK (panel_count IS NOT NULL OR total_peak_power_watts IS NULL)
) STRICT;

INSERT INTO pv_strings_rebuilt (
    id, inverter_id, name, tracker_number, panel_count, panel_manufacturer, panel_model,
    rated_power_watts, orientation_degrees, tilt_degrees, effective_from, effective_to,
    created_at, updated_at, version, value_provenance,
    module_specification_snapshot_json, module_catalog_entry_id, module_catalog_revision,
    module_peak_power_watts, total_peak_power_watts,
    temperature_coefficient_ppm_per_celsius, shading_json
)
SELECT
    id, inverter_id, name, NULL, panel_count, panel_manufacturer, panel_model,
    rated_power_watts, orientation_degrees, tilt_degrees, effective_from, effective_to,
    created_at, updated_at, version, value_provenance,
    module_specification_snapshot_json, module_catalog_entry_id, module_catalog_revision,
    module_peak_power_watts, total_peak_power_watts,
    temperature_coefficient_ppm_per_celsius, shading_json
FROM pv_strings;

DROP TRIGGER pv_strings_catalog_snapshot_insert_guard;
DROP TRIGGER pv_strings_catalog_snapshot_update_guard;
DROP TABLE pv_strings;
ALTER TABLE pv_strings_rebuilt RENAME TO pv_strings;
CREATE INDEX pv_strings_inverter_effective_idx
    ON pv_strings(inverter_id, effective_from, effective_to, id);

CREATE TRIGGER pv_strings_catalog_snapshot_insert_guard
BEFORE INSERT ON pv_strings
WHEN NEW.panel_count IS NOT NULL AND NEW.module_peak_power_watts IS NOT NULL
BEGIN
    SELECT CASE
        WHEN NEW.panel_count IS NULL
          OR NEW.total_peak_power_watts IS NULL
          OR NEW.total_peak_power_watts <> NEW.panel_count * NEW.module_peak_power_watts
          OR NEW.rated_power_watts IS NULL
          OR NEW.rated_power_watts <> NEW.total_peak_power_watts
        THEN RAISE(ABORT, 'PV string total peak power does not match module composition')
    END;
END;

CREATE TRIGGER pv_strings_catalog_snapshot_update_guard
BEFORE UPDATE OF panel_count, module_peak_power_watts, total_peak_power_watts, rated_power_watts
ON pv_strings
WHEN NEW.panel_count IS NOT NULL AND NEW.module_peak_power_watts IS NOT NULL
BEGIN
    SELECT CASE
        WHEN NEW.panel_count IS NULL
          OR NEW.total_peak_power_watts IS NULL
          OR NEW.total_peak_power_watts <> NEW.panel_count * NEW.module_peak_power_watts
          OR NEW.rated_power_watts IS NULL
          OR NEW.rated_power_watts <> NEW.total_peak_power_watts
        THEN RAISE(ABORT, 'PV string total peak power does not match module composition')
    END;
END;

-- Channel definitions accept tracker, meter, battery and sensor targets and
-- remember which source profile delivered the key.
CREATE TABLE channel_definitions_rebuilt (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    system_id BLOB NOT NULL REFERENCES systems(id) ON DELETE CASCADE CHECK (length(system_id) = 16),
    channel_key TEXT NOT NULL,
    display_name TEXT NOT NULL,
    data_type TEXT NOT NULL CHECK (data_type IN ('integer', 'decimal', 'boolean', 'counter')),
    unit TEXT NOT NULL,
    scale INTEGER NOT NULL CHECK (scale BETWEEN -12 AND 12),
    minimum_value INTEGER,
    maximum_value INTEGER,
    lifecycle TEXT NOT NULL DEFAULT 'active' CHECK (lifecycle IN ('active', 'retired')),
    effective_from INTEGER NOT NULL,
    effective_to INTEGER,
    display_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(display_json)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    target_kind TEXT NOT NULL DEFAULT 'unassigned'
        CHECK (target_kind IN ('unassigned', 'plant', 'inverter', 'tracker', 'meter', 'battery', 'sensor', 'string')),
    target_id BLOB CHECK (target_id IS NULL OR length(target_id) = 16),
    tracks_power INTEGER NOT NULL DEFAULT 1 CHECK (tracks_power IN (0, 1)),
    tracks_energy INTEGER NOT NULL DEFAULT 0 CHECK (tracks_energy IN (0, 1)),
    discovered_at INTEGER,
    last_value_at INTEGER,
    aggregation TEXT NOT NULL DEFAULT 'mean'
        CHECK (aggregation IN ('mean', 'sum', 'min', 'max', 'last', 'counter_delta')),
    rollup_watermark INTEGER,
    rollup_watermark_values INTEGER,
    first_nonzero_at INTEGER,
    last_value INTEGER,
    last_value_measured_at INTEGER,
    source_profile TEXT,
    UNIQUE (system_id, channel_key),
    CHECK (minimum_value IS NULL OR maximum_value IS NULL OR minimum_value <= maximum_value),
    CHECK (effective_to IS NULL OR effective_to > effective_from)
) STRICT;

INSERT INTO channel_definitions_rebuilt (
    id, system_id, channel_key, display_name, data_type, unit, scale, minimum_value,
    maximum_value, lifecycle, effective_from, effective_to, display_json, created_at,
    updated_at, version, target_kind, target_id, tracks_power, tracks_energy, discovered_at,
    last_value_at, aggregation, rollup_watermark, rollup_watermark_values, first_nonzero_at,
    last_value, last_value_measured_at, source_profile
)
SELECT
    id, system_id, channel_key, display_name, data_type, unit, scale, minimum_value,
    maximum_value, lifecycle, effective_from, effective_to, display_json, created_at,
    updated_at, version, target_kind, target_id, tracks_power, tracks_energy, discovered_at,
    last_value_at, aggregation, rollup_watermark, rollup_watermark_values, first_nonzero_at,
    last_value, last_value_measured_at, NULL
FROM channel_definitions;

DROP TRIGGER channel_definitions_target_insert_guard;
DROP TRIGGER channel_definitions_target_update_guard;
DROP TABLE channel_definitions;
ALTER TABLE channel_definitions_rebuilt RENAME TO channel_definitions;
CREATE INDEX channel_definitions_system_lifecycle_idx
    ON channel_definitions(system_id, lifecycle, effective_from);
CREATE INDEX channel_definitions_target_idx
    ON channel_definitions(system_id, target_kind, target_id);

CREATE TRIGGER channel_definitions_target_insert_guard
BEFORE INSERT ON channel_definitions
BEGIN
    SELECT CASE
        WHEN NEW.target_kind NOT IN ('unassigned', 'plant') AND NEW.target_id IS NULL
        THEN RAISE(ABORT, 'channel target requires an equipment identifier')
        WHEN NEW.target_kind IN ('unassigned', 'plant') AND NEW.target_id IS NOT NULL
        THEN RAISE(ABORT, 'channel target does not accept an equipment identifier')
    END;
END;

CREATE TRIGGER channel_definitions_target_update_guard
BEFORE UPDATE OF target_kind, target_id ON channel_definitions
BEGIN
    SELECT CASE
        WHEN NEW.target_kind NOT IN ('unassigned', 'plant') AND NEW.target_id IS NULL
        THEN RAISE(ABORT, 'channel target requires an equipment identifier')
        WHEN NEW.target_kind IN ('unassigned', 'plant') AND NEW.target_id IS NOT NULL
        THEN RAISE(ABORT, 'channel target does not accept an equipment identifier')
    END;
END;

-- Rollup targets follow the channel target kinds.
CREATE TABLE channel_rollups_rebuilt (
    system_id BLOB NOT NULL REFERENCES systems(id) ON DELETE CASCADE CHECK (length(system_id) = 16),
    channel_id BLOB NOT NULL REFERENCES channel_definitions(id) ON DELETE CASCADE CHECK (length(channel_id) = 16),
    target_kind TEXT NOT NULL CHECK (target_kind IN ('plant', 'inverter', 'tracker', 'meter', 'battery', 'sensor', 'string')),
    target_id BLOB CHECK (target_id IS NULL OR length(target_id) = 16),
    resolution TEXT NOT NULL CHECK (resolution IN ('fifteen_minute', 'hour', 'day', 'month', 'year')),
    bucket_start INTEGER NOT NULL,
    bucket_end INTEGER NOT NULL,
    point_count INTEGER NOT NULL CHECK (point_count > 0),
    value_sum INTEGER NOT NULL,
    value_min INTEGER NOT NULL,
    value_max INTEGER NOT NULL,
    value_first INTEGER NOT NULL,
    value_last INTEGER NOT NULL,
    counter_delta INTEGER,
    calculated_at INTEGER NOT NULL,
    PRIMARY KEY (channel_id, resolution, bucket_start),
    CHECK (bucket_end > bucket_start),
    CHECK ((target_kind = 'plant') = (target_id IS NULL))
) STRICT, WITHOUT ROWID;

INSERT INTO channel_rollups_rebuilt
SELECT system_id, channel_id, target_kind, target_id, resolution, bucket_start, bucket_end,
    point_count, value_sum, value_min, value_max, value_first, value_last, counter_delta,
    calculated_at
FROM channel_rollups ORDER BY channel_id, resolution, bucket_start;
DROP TABLE channel_rollups;
ALTER TABLE channel_rollups_rebuilt RENAME TO channel_rollups;

-- Backfill tracker records and string links from existing tracker-bound strings
-- and channel bindings, then move tracker channels to their tracker target.
INSERT OR IGNORE INTO inverter_trackers (id, inverter_id, tracker_number)
SELECT randomblob(16), i.id,
    CAST(substr(substr(c.channel_key, instr(c.channel_key, '.mppt.') + 6), 1,
        instr(substr(c.channel_key, instr(c.channel_key, '.mppt.') + 6), '.') - 1) AS INTEGER)
FROM channel_definitions c
JOIN pv_strings p ON p.id = c.target_id
JOIN inverters i ON i.id = p.inverter_id
WHERE c.target_kind = 'string'
  AND c.channel_key LIKE 'inv.%.mppt.%.%'
  AND i.serial_reference IS NOT NULL
  AND substr(c.channel_key, 5, instr(substr(c.channel_key, 5), '.') - 1) = i.serial_reference
  AND CAST(substr(substr(c.channel_key, instr(c.channel_key, '.mppt.') + 6), 1,
      instr(substr(c.channel_key, instr(c.channel_key, '.mppt.') + 6), '.') - 1) AS INTEGER) BETWEEN 1 AND 255
GROUP BY i.id, 3;

UPDATE pv_strings SET tracker_number = (
    SELECT t.tracker_number
    FROM channel_definitions c
    JOIN inverters i ON i.id = pv_strings.inverter_id
    JOIN inverter_trackers t ON t.inverter_id = i.id
    WHERE c.target_kind = 'string' AND c.target_id = pv_strings.id
      AND c.channel_key LIKE 'inv.%.mppt.%.%'
      AND i.serial_reference IS NOT NULL
      AND substr(c.channel_key, 5, instr(substr(c.channel_key, 5), '.') - 1) = i.serial_reference
      AND CAST(substr(substr(c.channel_key, instr(c.channel_key, '.mppt.') + 6), 1,
          instr(substr(c.channel_key, instr(c.channel_key, '.mppt.') + 6), '.') - 1) AS INTEGER) = t.tracker_number
    ORDER BY t.tracker_number LIMIT 1
)
WHERE tracker_number IS NULL AND EXISTS (
    SELECT 1 FROM channel_definitions c
    WHERE c.target_kind = 'string' AND c.target_id = pv_strings.id
      AND c.channel_key LIKE 'inv.%.mppt.%.%'
);

UPDATE channel_definitions
SET target_kind = 'tracker',
    target_id = (
        SELECT t.id
        FROM pv_strings p
        JOIN inverters i ON i.id = p.inverter_id
        JOIN inverter_trackers t ON t.inverter_id = i.id
        WHERE p.id = channel_definitions.target_id
          AND i.serial_reference IS NOT NULL
          AND i.serial_reference = substr(channel_definitions.channel_key, 5,
              instr(substr(channel_definitions.channel_key, 5), '.') - 1)
          AND t.tracker_number = CAST(substr(substr(channel_definitions.channel_key,
              instr(channel_definitions.channel_key, '.mppt.') + 6), 1,
              instr(substr(channel_definitions.channel_key,
                  instr(channel_definitions.channel_key, '.mppt.') + 6), '.') - 1) AS INTEGER)
        ORDER BY t.tracker_number LIMIT 1
    ),
    rollup_watermark = NULL,
    rollup_watermark_values = NULL,
    updated_at = updated_at + 1,
    version = version + 1
WHERE target_kind = 'string'
  AND channel_key LIKE 'inv.%.mppt.%.%'
  AND EXISTS (
      SELECT 1 FROM pv_strings p
      JOIN inverters i ON i.id = p.inverter_id
      JOIN inverter_trackers t ON t.inverter_id = i.id
      WHERE p.id = channel_definitions.target_id
        AND i.serial_reference IS NOT NULL
        AND i.serial_reference = substr(channel_definitions.channel_key, 5,
            instr(substr(channel_definitions.channel_key, 5), '.') - 1)
        AND t.tracker_number = CAST(substr(substr(channel_definitions.channel_key,
            instr(channel_definitions.channel_key, '.mppt.') + 6), 1,
            instr(substr(channel_definitions.channel_key,
                instr(channel_definitions.channel_key, '.mppt.') + 6), '.') - 1) AS INTEGER)
  );

-- Historical rollups of tracker channels follow the channel to its tracker
-- target so they stay readable; the ordinary invalidation path still drops
-- and rebuilds them when their watermark is refreshed.
UPDATE channel_rollups
SET target_kind = 'tracker',
    target_id = (
        SELECT target_id FROM channel_definitions
        WHERE channel_definitions.id = channel_rollups.channel_id
    )
WHERE channel_id IN (
    SELECT id FROM channel_definitions WHERE target_kind = 'tracker'
);

COMMIT;
PRAGMA foreign_keys = ON;
