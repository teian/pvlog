#!/usr/bin/env bun
/**
 * Imports a smalog SQLite database into PVLog through the ingestion API.
 *
 * The importer reads smalog's schema version 1 tables in the same way
 * smalog's PVLog export does: devices, measurements with AC phases, MPPT
 * trackers and batteries, site consumption, archive energy samples, daily
 * yields and device events. Values are sent in smalog's integer units and
 * missing values are omitted.
 *
 * Without --system-id and --api-key, it signs in with a local user, creates a
 * system and a smalog data source, and delivers the database to that source.
 *
 * Usage:
 *   bun scripts/import-smalog.mjs --database /path/to/smalog.db \
 *     [--server http://127.0.0.1:18087] \
 *     [--email demo@pvlog.local] [--password demo-password] \
 *     [--system-name "PV Gehann"] [--timezone Europe/Berlin] \
 *     [--latitude 50.65] [--longitude 7.89]
 *   bun scripts/import-smalog.mjs --database smalog.db \
 *     --system-id <uuid> --api-key <key> [--server http://127.0.0.1:18087]
 */

import { Database } from "bun:sqlite";
import { gzipSync } from "node:zlib";

import { signIn } from "./demo/lib/pvlogClient.mjs";

const DEFAULTS = {
  database: null,
  server: "http://127.0.0.1:18087",
  email: "demo@pvlog.local",
  password: "demo-password",
  systemName: "smalog import",
  systemDescription: "Imported from a smalog database",
  timezone: "Europe/Berlin",
  countryCode: "DE",
  locationLabel: null,
  latitude: null,
  longitude: null,
  statusIntervalSeconds: "300",
  measurementGroupWindowSeconds: null,
  sourceName: "smalog",
  smalogVersion: "0.6.0",
  batchSize: "1000",
  sampleBatchSize: "5000",
  summaryBatchSize: "1000",
  eventBatchSize: "1000",
  systemId: null,
  apiKey: null,
};

function parseOptions(argv) {
  const values = { ...DEFAULTS };
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    if (key === "--help" || key === "-h") {
      console.log(
        "Usage: bun scripts/import-smalog.mjs --database <smalog.db> [options]",
      );
      process.exit(0);
    }
    if (!key?.startsWith("--") || index + 1 >= argv.length) {
      throw new Error(`unknown or incomplete option ${key}`);
    }
    const camel = key
      .slice(2)
      .replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    if (!(camel in values)) throw new Error(`unknown option ${key}`);
    values[camel] = argv[index + 1];
  }
  if (!values.database) throw new Error("--database is required");
  return values;
}

function present(value) {
  return value !== null && value !== undefined ? value : undefined;
}

function cleanText(value, limit) {
  if (value === null || value === undefined) return undefined;
  const text = String(value);
  if (
    text.trim() === "" ||
    text.length > limit ||
    /[\u0000-\u001f\u007f-\u009f]/u.test(text)
  ) {
    return undefined;
  }
  return text;
}

function addValue(target, key, value) {
  if (value !== null && value !== undefined) target[key] = value;
}

function devicePayload(row) {
  const device = { id: String(row.serial_number), kind: "inverter" };
  addValue(device, "familyId", present(row.susy_id));
  addValue(device, "configuredName", cleanText(row.configured_name, 120));
  addValue(device, "reportedName", cleanText(row.device_name, 120));
  addValue(device, "model", cleanText(row.model, 120));
  addValue(device, "firmware", cleanText(row.firmware_version, 120));
  addValue(device, "transport", cleanText(row.transport, 120));
  return device;
}

function phasePayload(phase, power, current, voltage) {
  if (power == null && current == null && voltage == null) return null;
  const payload = { phase };
  addValue(payload, "powerW", present(power));
  addValue(payload, "currentMa", present(current));
  addValue(payload, "voltageMv", present(voltage));
  return payload;
}

function deviceValuesPayload(row) {
  const device = { id: String(row.serial_number) };
  const phases = [
    [1, row.ac_power_l1_w, row.ac_current_l1_ma, row.ac_voltage_l1_mv],
    [2, row.ac_power_l2_w, row.ac_current_l2_ma, row.ac_voltage_l2_mv],
    [3, row.ac_power_l3_w, row.ac_current_l3_ma, row.ac_voltage_l3_mv],
  ]
    .map((values) => phasePayload(...values))
    .filter((phase) => phase !== null);
  if (phases.length > 0) device.ac = phases;
  addValue(device, "gridFrequencyMhz", present(row.grid_frequency_mhz));
  addValue(device, "gridImportPowerW", present(row.grid_import_power_w));
  addValue(device, "gridExportPowerW", present(row.grid_export_power_w));
  addValue(device, "energyTodayWh", present(row.energy_today_wh));
  addValue(device, "energyLifetimeWh", present(row.energy_total_wh));
  addValue(device, "operatingTimeS", present(row.operating_time_s));
  addValue(device, "feedInTimeS", present(row.feed_in_time_s));
  addValue(device, "statusCode", present(row.device_status_code));
  addValue(device, "gridRelayStatusCode", present(row.grid_relay_status_code));
  addValue(
    device,
    "temperatureMillicelsius",
    present(row.temperature_millicelsius),
  );
  addValue(device, "signalPermille", present(row.bluetooth_signal_permille));
  device.trackers = [];
  return device;
}

function trackerPayload(row) {
  const tracker = { number: Number(row.tracker_number) };
  addValue(tracker, "powerW", present(row.dc_power_w));
  addValue(tracker, "currentMa", present(row.dc_current_ma));
  addValue(tracker, "voltageMv", present(row.dc_voltage_mv));
  return tracker;
}

function batteryPayload(row) {
  if (
    row.state_of_charge_permille == null &&
    row.battery_voltage_mv == null &&
    row.battery_current_ma == null &&
    row.battery_temperature_millicelsius == null
  ) {
    return null;
  }
  const battery = {};
  addValue(
    battery,
    "stateOfChargePermille",
    present(row.state_of_charge_permille),
  );
  addValue(battery, "voltageMv", present(row.battery_voltage_mv));
  addValue(battery, "currentMa", present(row.battery_current_ma));
  addValue(
    battery,
    "temperatureMillicelsius",
    present(row.battery_temperature_millicelsius),
  );
  return battery;
}

async function failure(response, what) {
  const text = await response.text();
  return new Error(`${what} failed with ${response.status}: ${text}`);
}

async function deliver(target, body) {
  const payload = gzipSync(JSON.stringify({ schemaVersion: 1, ...body }));
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(
      `${target.baseUrl}/api/v1/systems/${target.systemId}/ingest`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${target.apiKey}`,
          "content-type": "application/json",
          "content-encoding": "gzip",
        },
        body: payload,
      },
    );
    if (response.ok) return response.json();
    if ((response.status === 429 || response.status === 503) && attempt < 8) {
      const wait = Number(response.headers.get("retry-after") ?? 2);
      await Bun.sleep(Math.max(1, wait) * 1000);
      continue;
    }
    throw await failure(response, "ingest");
  }
}

function commissionDate(database, timezone) {
  const row = database
    .query("SELECT MIN(measured_at) AS first FROM inverter_measurements")
    .get();
  if (row?.first == null) return undefined;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(row.first * 1000));
}

async function createTarget(settings) {
  const server = settings.server.replace(/\/+$/u, "");
  if (settings.systemId && settings.apiKey) {
    return {
      baseUrl: server,
      systemId: settings.systemId,
      apiKey: settings.apiKey,
    };
  }
  const session = await signIn(server, settings.email, settings.password);
  let systemId = settings.systemId;
  if (!systemId) {
    const body = {
      name: settings.systemName,
      description: settings.systemDescription,
      statusIntervalSeconds: Number(settings.statusIntervalSeconds),
      timezone: settings.timezone,
      countryCode: settings.countryCode,
    };
    const date = settings.commissioningDate;
    if (date) body.commissioningDate = date;
    if (settings.locationLabel) body.locationLabel = settings.locationLabel;
    if (settings.latitude != null && settings.longitude != null) {
      body.latitudeMicrodegrees = Math.round(Number(settings.latitude) * 1e6);
      body.longitudeMicrodegrees = Math.round(Number(settings.longitude) * 1e6);
    }
    const system = await session.request("POST", "/api/v1/systems", body);
    systemId = system.id;
    console.log(`Created system ${systemId} (${settings.systemName})`);
  }
  const source = await session.request(
    "POST",
    `/api/v1/systems/${systemId}/data-sources`,
    { name: settings.sourceName, profile: "smalog" },
  );
  console.log(
    `Created data source ${source.dataSource.id} (${source.dataSource.name})`,
  );
  return {
    baseUrl: server,
    systemId,
    apiKey: source.configuration.apiKey,
  };
}

async function importDevices(database, target, source) {
  const rows = database
    .query(
      "SELECT serial_number, susy_id, configured_name, device_name, model, firmware_version, transport FROM inverters ORDER BY inverter_id",
    )
    .all();
  const devices = rows.map(devicePayload);
  await deliver(target, { source, devices });
  console.log(`Delivered ${devices.length} device(s)`);
  return devices;
}

/**
 * Groups per-device smalog rows into PVLog measurements.
 *
 * smalog polls the inverters of a plant one after another, so their rows of
 * one polling cycle carry timestamps a few seconds apart. PVLog expects the
 * devices of one cycle in one measurement; splitting them makes every
 * observation a partial plant value and breaks interval-energy derivation.
 * Rows whose timestamps lie within the group window of the cycle start belong
 * to the same measurement.
 */
function groupWindowSeconds(settings) {
  if (settings.measurementGroupWindowSeconds != null) {
    const value = Number(settings.measurementGroupWindowSeconds);
    if (!Number.isFinite(value) || value <= 0)
      throw new Error("--measurement-group-window-seconds must be positive");
    return value;
  }
  // Half the polling interval, capped so short cycles are not merged.
  return Math.max(
    1,
    Math.min(45, Math.floor(Number(settings.statusIntervalSeconds) / 2)),
  );
}

async function importMeasurements(
  database,
  target,
  source,
  batchSize,
  window,
  devices,
) {
  const consumption = database
    .query(
      "SELECT measured_at, consumed_power_w, consumed_energy_wh FROM site_consumption_measurements ORDER BY measured_at",
    )
    .all();
  let consumptionIndex = 0;
  /** Attaches site consumption rows of one cycle to its measurement. */
  function cycleConsumption(cycleStart) {
    let system = null;
    while (
      consumptionIndex < consumption.length &&
      consumption[consumptionIndex].measured_at < cycleStart - window
    )
      consumptionIndex += 1;
    while (
      consumptionIndex < consumption.length &&
      consumption[consumptionIndex].measured_at <= cycleStart + window
    ) {
      const row = consumption[consumptionIndex];
      consumptionIndex += 1;
      const values = {};
      addValue(values, "consumptionPowerW", present(row.consumed_power_w));
      addValue(
        values,
        "consumptionLifetimeWh",
        present(row.consumed_energy_wh),
      );
      if (Object.keys(values).length > 0)
        system = { ...(system ?? {}), ...values };
    }
    return system;
  }

  const rows = database.query(
    `SELECT m.measurement_id, m.measured_at, i.serial_number,
            m.ac_power_l1_w, m.ac_current_l1_ma, m.ac_voltage_l1_mv,
            m.ac_power_l2_w, m.ac_current_l2_ma, m.ac_voltage_l2_mv,
            m.ac_power_l3_w, m.ac_current_l3_ma, m.ac_voltage_l3_mv,
            m.grid_frequency_mhz, m.grid_import_power_w, m.grid_export_power_w,
            m.energy_today_wh, m.energy_total_wh, m.operating_time_s,
            m.feed_in_time_s, m.device_status_code, m.grid_relay_status_code,
            m.temperature_millicelsius, m.bluetooth_signal_permille,
            mp.tracker_number, mp.dc_power_w, mp.dc_current_ma, mp.dc_voltage_mv,
            b.state_of_charge_permille,
            b.voltage_mv AS battery_voltage_mv,
            b.current_ma AS battery_current_ma,
            b.temperature_millicelsius AS battery_temperature_millicelsius
     FROM inverter_measurements m
     JOIN inverters i ON i.inverter_id = m.inverter_id
     LEFT JOIN mppt_measurements mp ON mp.measurement_id = m.measurement_id
     LEFT JOIN battery_measurements b ON b.measurement_id = m.measurement_id
     -- Time 0 stems from a device whose clock was not set.
     WHERE m.measured_at > 0
     ORDER BY m.measured_at, i.serial_number, mp.tracker_number`,
  );

  let batch = [];
  let cycleStart = null;
  let measurement = null;
  let device = null;
  let currentMeasurementId = null;
  const cycleSerials = new Set();
  let total = 0;
  let reported = 0;
  let stored = 0;
  let unchanged = 0;
  const started = Date.now();

  const flush = async () => {
    if (batch.length === 0) return;
    const result = await deliver(target, {
      source,
      devices,
      measurements: batch,
    });
    stored += result.measurements.stored;
    unchanged += result.measurements.unchanged;
    total += batch.length;
    if (result.measurements.rejected.length > 0) {
      console.warn(
        `  rejected in batch: ${JSON.stringify(result.measurements.rejected.slice(0, 5))}`,
      );
    }
    batch = [];
    if (total - reported >= 50000) {
      reported = total;
      console.log(
        `  measurements: ${total} sent (${stored} stored, ${unchanged} unchanged, ${Math.round((Date.now() - started) / 1000)} s)`,
      );
    }
  };

  const finishCycle = async () => {
    if (!measurement) return;
    currentDeviceFinish(device);
    batch.push(measurement);
    measurement = null;
    device = null;
    currentMeasurementId = null;
    cycleSerials.clear();
    if (batch.length >= batchSize) await flush();
  };

  for (const row of rows.iterate()) {
    const serial = String(row.serial_number);
    // One polling cycle holds one measurement per device. Rows whose
    // timestamp lies within the window of the cycle start, or a later repeat
    // of a device already in this cycle, begin a new cycle.
    if (
      measurement === null ||
      row.measured_at - cycleStart > window ||
      (row.measurement_id !== currentMeasurementId && cycleSerials.has(serial))
    ) {
      await finishCycle();
      cycleStart = row.measured_at;
      measurement = { measuredAt: cycleStart, devices: [] };
      const system = cycleConsumption(cycleStart);
      if (system) measurement.system = system;
    }
    if (row.measurement_id !== currentMeasurementId) {
      currentDeviceFinish(device);
      currentMeasurementId = row.measurement_id;
      cycleSerials.add(serial);
      device = deviceValuesPayload(row);
      measurement.devices.push(device);
    }
    if (!device || device.id !== serial) {
      currentDeviceFinish(device);
      device = deviceValuesPayload(row);
      measurement.devices.push(device);
    }
    if (row.tracker_number != null) {
      device.trackers.push(trackerPayload(row));
    }
    const battery = batteryPayload(row);
    if (battery && !device.battery) device.battery = battery;
  }
  await finishCycle();
  await flush();
  console.log(
    `Delivered ${total} measurement(s): ${stored} stored, ${unchanged} unchanged in ${Math.round((Date.now() - started) / 1000)} s`,
  );
}

function currentDeviceFinish(device) {
  if (device && device.trackers.length === 0) delete device.trackers;
}

async function importSamples(database, target, source, batchSize) {
  const rows = database.query(
    `SELECT i.serial_number, s.measured_at, s.total_energy_wh, s.power_w
     FROM inverter_energy_samples s
     JOIN inverters i ON i.inverter_id = s.inverter_id
     WHERE s.measured_at > 0
     ORDER BY s.measured_at, i.serial_number`,
  );
  let batch = [];
  let total = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    await deliver(target, { source, energySamples: batch });
    total += batch.length;
    batch = [];
  };
  for (const row of rows.iterate()) {
    if (row.total_energy_wh == null && row.power_w == null) continue;
    const sample = {
      deviceId: String(row.serial_number),
      measuredAt: row.measured_at,
    };
    addValue(sample, "energyLifetimeWh", present(row.total_energy_wh));
    addValue(sample, "powerW", present(row.power_w));
    batch.push(sample);
    if (batch.length >= batchSize) await flush();
  }
  await flush();
  console.log(`Delivered ${total} energy sample(s)`);
}

async function importSummaries(database, target, source, batchSize) {
  const rows = database.query(
    `SELECT i.serial_number, y.yield_date, y.daily_energy_wh, y.total_energy_wh, y.is_complete
     FROM inverter_daily_yields y
     JOIN inverters i ON i.inverter_id = y.inverter_id
     ORDER BY y.yield_date, i.serial_number`,
  );
  let batch = [];
  let total = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    await deliver(target, { source, dailySummaries: batch });
    total += batch.length;
    batch = [];
  };
  for (const row of rows.iterate()) {
    const summary = {
      deviceId: String(row.serial_number),
      date: row.yield_date,
      complete: Boolean(row.is_complete),
    };
    addValue(summary, "energyWh", present(row.daily_energy_wh));
    addValue(summary, "energyLifetimeWh", present(row.total_energy_wh));
    batch.push(summary);
    if (batch.length >= batchSize) await flush();
  }
  await flush();
  console.log(`Delivered ${total} daily summary(ies)`);
}

async function importEvents(database, target, source, batchSize) {
  const rows = database.query(
    `SELECT i.serial_number, e.device_event_id, e.occurred_at, e.event_code,
            e.event_type, e.category, e.event_group, e.tag, e.old_value,
            e.new_value, e.user_group
     FROM inverter_events e
     JOIN inverters i ON i.inverter_id = e.inverter_id
     ORDER BY e.occurred_at, e.device_event_id`,
  );
  let batch = [];
  let total = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    await deliver(target, { source, events: batch });
    total += batch.length;
    batch = [];
  };
  for (const row of rows.iterate()) {
    const event = {
      deviceId: String(row.serial_number),
      occurredAt: row.occurred_at,
    };
    addValue(event, "eventId", present(row.device_event_id));
    addValue(event, "code", present(row.event_code));
    addValue(event, "type", cleanText(row.event_type, 500));
    addValue(event, "category", cleanText(row.category, 500));
    addValue(event, "group", cleanText(row.event_group, 500));
    addValue(event, "message", cleanText(row.tag, 500));
    addValue(event, "oldValue", cleanText(row.old_value, 500));
    addValue(event, "newValue", cleanText(row.new_value, 500));
    addValue(event, "userGroup", cleanText(row.user_group, 500));
    batch.push(event);
    if (batch.length >= batchSize) await flush();
  }
  await flush();
  console.log(`Delivered ${total} event(s)`);
}

const settings = parseOptions(process.argv.slice(2));
const database = new Database(settings.database, { readonly: true });
try {
  settings.commissioningDate = commissionDate(database, settings.timezone);
  const target = await createTarget(settings);
  const source = {
    name: settings.sourceName,
    version: settings.smalogVersion,
  };
  console.log(`Importing ${settings.database} into system ${target.systemId}`);
  const devices = await importDevices(database, target, source);
  await importMeasurements(
    database,
    target,
    source,
    Number(settings.batchSize),
    groupWindowSeconds(settings),
    devices,
  );
  await importSamples(
    database,
    target,
    source,
    Number(settings.sampleBatchSize),
  );
  await importSummaries(
    database,
    target,
    source,
    Number(settings.summaryBatchSize),
  );
  await importEvents(database, target, source, Number(settings.eventBatchSize));
  console.log("Import complete");
} finally {
  database.close();
}
