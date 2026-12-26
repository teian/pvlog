-- Generic device kinds and truly optional string configuration.

ALTER TABLE account_data.reported_devices
    ADD COLUMN manufacturer TEXT,
    ADD COLUMN ac_power_watts BIGINT
        CHECK (ac_power_watts IS NULL OR ac_power_watts >= 0),
    ADD COLUMN capacity_watts BIGINT
        CHECK (capacity_watts IS NULL OR capacity_watts >= 0),
    ADD COLUMN mppt_count BIGINT
        CHECK (mppt_count IS NULL OR mppt_count BETWEEN 0 AND 255),
    ADD COLUMN role TEXT
        CHECK (role IS NULL OR role IN ('grid', 'consumption', 'production', 'submeter'));

-- Discovery proposals keep the reported kind and identity so they can be
-- listed and adopted without consulting the latest reported identity.
ALTER TABLE account_data.equipment_discovery_proposals
    ADD COLUMN kind TEXT NOT NULL DEFAULT 'inverter'
        CHECK (kind IN ('inverter', 'meter', 'battery', 'sensor')),
    ADD COLUMN manufacturer TEXT,
    ADD COLUMN role TEXT
        CHECK (role IS NULL OR role IN ('grid', 'consumption', 'production', 'submeter')),
    ADD COLUMN capacity_watts BIGINT
        CHECK (capacity_watts IS NULL OR capacity_watts >= 0);

ALTER TABLE account_data.equipment
    ADD COLUMN manufacturer TEXT,
    ADD COLUMN model TEXT,
    ADD COLUMN serial_reference TEXT,
    ADD COLUMN meter_role TEXT
        CHECK (meter_role IS NULL OR meter_role IN ('grid', 'consumption', 'production', 'submeter')),
    ADD COLUMN battery_capacity_wh BIGINT
        CHECK (battery_capacity_wh IS NULL OR battery_capacity_wh >= 0);

-- MPPT trackers exist independently of any string configuration.
CREATE TABLE account_data.inverter_trackers (
    account_id UUID NOT NULL,
    id UUID NOT NULL,
    inverter_id UUID NOT NULL,
    tracker_number INTEGER NOT NULL CHECK (tracker_number BETWEEN 1 AND 255),
    PRIMARY KEY (account_id, id),
    UNIQUE (account_id, inverter_id, tracker_number),
    FOREIGN KEY (account_id, inverter_id)
        REFERENCES account_data.inverters(account_id, id) ON DELETE CASCADE
);

CREATE INDEX inverter_trackers_inverter_idx
    ON account_data.inverter_trackers(account_id, inverter_id, tracker_number);

-- PV strings drop the mandatory module count and total peak power. Several
-- strings may reference the same tracker number.
ALTER TABLE account_data.pv_strings
    DROP CONSTRAINT IF EXISTS pv_strings_panel_count_check,
    DROP CONSTRAINT IF EXISTS pv_strings_rated_power_watts_check,
    DROP CONSTRAINT IF EXISTS pv_strings_module_composition_check,
    ALTER COLUMN panel_count DROP NOT NULL,
    ALTER COLUMN rated_power_watts DROP NOT NULL,
    ADD COLUMN tracker_number INTEGER
        CHECK (tracker_number IS NULL OR tracker_number BETWEEN 1 AND 255);

ALTER TABLE account_data.pv_strings
    ADD CONSTRAINT pv_strings_module_composition_check CHECK (
        panel_count IS NULL
        OR module_peak_power_watts IS NULL
        OR (
            total_peak_power_watts = panel_count::BIGINT * module_peak_power_watts
            AND rated_power_watts = total_peak_power_watts
        )
    ),
    ADD CONSTRAINT pv_strings_optional_module_check CHECK (
        panel_count IS NOT NULL
        OR (rated_power_watts IS NULL AND total_peak_power_watts IS NULL)
    ),
    ADD CONSTRAINT pv_strings_optional_total_check CHECK (
        module_peak_power_watts IS NOT NULL
        OR (rated_power_watts IS NULL AND total_peak_power_watts IS NULL)
        OR (panel_count IS NOT NULL AND rated_power_watts IS NOT NULL)
    );

-- Channel definitions accept tracker, meter, battery and sensor targets and
-- remember which source profile delivered the key.
-- 0011 added target_kind IN ('unassigned','plant','inverter','string') as an
-- unnamed inline check, so that constraint is dropped by lookup.
DO $$
DECLARE
    constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'account_data.channel_definitions'::REGCLASS
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%target_kind%'
          AND conname NOT LIKE '%target_check%'
    LOOP
        EXECUTE format('ALTER TABLE account_data.channel_definitions DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END $$;

ALTER TABLE account_data.channel_definitions
    DROP CONSTRAINT IF EXISTS channel_definitions_target_check,
    DROP CONSTRAINT IF EXISTS channel_definitions_target_kind_check,
    ADD COLUMN source_profile TEXT;

ALTER TABLE account_data.channel_definitions
    ADD CONSTRAINT channel_definitions_target_kind_check
        CHECK (target_kind IN ('unassigned', 'plant', 'inverter', 'tracker', 'meter', 'battery', 'sensor', 'string')),
    ADD CONSTRAINT channel_definitions_target_check CHECK (
        (target_kind IN ('inverter', 'tracker', 'meter', 'battery', 'sensor', 'string') AND target_id IS NOT NULL)
        OR (target_kind IN ('unassigned', 'plant') AND target_id IS NULL)
    );

ALTER TABLE telemetry.channel_rollups
    DROP CONSTRAINT IF EXISTS channel_rollups_target_kind_check;

ALTER TABLE telemetry.channel_rollups
    ADD CONSTRAINT channel_rollups_target_kind_check
        CHECK (target_kind IN ('plant', 'inverter', 'tracker', 'meter', 'battery', 'sensor', 'string'));

-- Backfill tracker records and string links from existing tracker-bound
-- strings and channel bindings, then move tracker channels to their tracker.
INSERT INTO account_data.inverter_trackers (account_id, id, inverter_id, tracker_number)
SELECT DISTINCT c.account_id, gen_random_uuid(), i.id,
    CAST(split_part(split_part(c.channel_key, '.mppt.', 2), '.', 1) AS INTEGER)
FROM account_data.channel_definitions c
JOIN account_data.pv_strings p
  ON p.account_id = c.account_id AND p.id = c.target_id
JOIN account_data.inverters i
  ON i.account_id = p.account_id AND i.id = p.inverter_id
WHERE c.target_kind = 'string'
  AND c.channel_key LIKE 'inv.%.mppt.%.%'
  AND i.serial_reference IS NOT NULL
  AND split_part(c.channel_key, '.', 2) = i.serial_reference
  AND CAST(split_part(split_part(c.channel_key, '.mppt.', 2), '.', 1) AS INTEGER) BETWEEN 1 AND 255
ON CONFLICT (account_id, inverter_id, tracker_number) DO NOTHING;

UPDATE account_data.pv_strings p
SET tracker_number = tracker.tracker_number
FROM account_data.channel_definitions c
JOIN account_data.inverters i
  ON i.account_id = c.account_id
  AND i.serial_reference IS NOT NULL
  AND split_part(c.channel_key, '.', 2) = i.serial_reference
JOIN account_data.inverter_trackers tracker
  ON tracker.account_id = i.account_id
  AND tracker.inverter_id = i.id
  AND tracker.tracker_number = CAST(split_part(split_part(c.channel_key, '.mppt.', 2), '.', 1) AS INTEGER)
WHERE p.account_id = c.account_id
  AND p.id = c.target_id
  AND p.tracker_number IS NULL
  AND c.target_kind = 'string'
  AND c.channel_key LIKE 'inv.%.mppt.%.%';

UPDATE account_data.channel_definitions c
SET target_kind = 'tracker',
    target_id = tracker.id,
    rollup_watermark = NULL,
    rollup_watermark_values = NULL,
    updated_at = c.updated_at + 1,
    version = c.version + 1
FROM account_data.inverters i
JOIN account_data.inverter_trackers tracker
  ON tracker.account_id = i.account_id AND tracker.inverter_id = i.id
WHERE c.target_kind = 'string'
  AND c.channel_key LIKE 'inv.%.mppt.%.%'
  AND i.account_id = c.account_id
  AND i.serial_reference IS NOT NULL
  AND split_part(c.channel_key, '.', 2) = i.serial_reference
  AND tracker.tracker_number = CAST(split_part(split_part(c.channel_key, '.mppt.', 2), '.', 1) AS INTEGER);

-- Historical rollups of tracker channels follow the channel to its tracker
-- target so they stay readable; the ordinary invalidation path still drops
-- and rebuilds them when their watermark is refreshed.
UPDATE telemetry.channel_rollups r
SET target_kind = 'tracker',
    target_id = c.target_id
FROM account_data.channel_definitions c
WHERE r.account_id = c.account_id
  AND r.channel_id = c.id
  AND c.target_kind = 'tracker';
