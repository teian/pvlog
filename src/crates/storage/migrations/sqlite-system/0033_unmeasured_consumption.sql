-- Aggregates used to state zero for consumption that was never measured. A
-- system without any consumption reading consumed an unknown amount, not zero.
-- Systems with archived readings are left alone, because their readings are no
-- longer all in telemetry_hot.
UPDATE system_daily_summaries SET consumption_energy_wh = NULL
WHERE consumption_energy_wh = 0
    AND NOT EXISTS (SELECT 1 FROM telemetry_hot WHERE consumption_energy_wh IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM archived_segments);

UPDATE system_lifetime_summaries SET consumption_energy_wh = NULL
WHERE consumption_energy_wh = 0
    AND NOT EXISTS (SELECT 1 FROM telemetry_hot WHERE consumption_energy_wh IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM archived_segments);

UPDATE telemetry_rollups SET consumption_energy_sum_wh = NULL
WHERE consumption_energy_sum_wh = 0
    AND NOT EXISTS (SELECT 1 FROM telemetry_hot WHERE consumption_energy_wh IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM archived_segments);
