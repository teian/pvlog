-- How far a system's plant-wide, inverter and string aggregates are built.
--
-- calculated_at is the time stamped on the newest aggregates; readings
-- received later are pending. A rebuild that spans several local years runs one
-- year per aggregation cycle: next_start says where it continues and range_end
-- where it ends. Both are absent while no rebuild is running.
--
-- The rollups are partitioned by month over decades, so the newest
-- calculated_at is kept here instead of being searched in every partition.
CREATE TABLE telemetry.aggregation_progress (
    account_id UUID NOT NULL,
    system_id UUID NOT NULL,
    calculated_at BIGINT NOT NULL,
    next_start BIGINT,
    range_end BIGINT,
    PRIMARY KEY (account_id, system_id),
    FOREIGN KEY (account_id, system_id)
        REFERENCES account_data.systems(account_id, id) ON DELETE CASCADE,
    CHECK ((next_start IS NULL) = (range_end IS NULL)),
    CHECK (range_end > next_start)
);
