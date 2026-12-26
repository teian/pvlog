# Generic inverter telemetry schema

Status: design proposal (2026-12-19). No API, database or UI change yet.

This note follows the Codex design session that produced
`docs/design/plant-data-viewer.html` and the existing smalog ingestion
contract. The question is whether Fronius, Deye, GoodWe and comparable
inverter vendors expose enough of the same data to define one vendor-neutral
schema in PVLog, and what that schema needs to cover.

## Starting point

The agreed equipment hierarchy is:

```text
PV system (aggregation)
├── inverter 1 (serial, data source, ...)
│   ├── MPPT 1 → string
│   └── MPPT 2 → string
└── inverter 2
    ├── MPPT 1 → string
    └── MPPT 3 → string
```

- One data source/logger can carry several inverters (smalog) or one data
  source can belong to one inverter (a vendor dongle). A system can have
  several data sources.
- A system aggregates the AC yields of its inverters. DC values remain per
  MPPT and can be bound to strings.
- smalog schema v1 is the reference model: `inverters`,
  `inverter_measurements`, `mppt_measurements`, `battery_measurements`,
  `inverter_energy_samples`, `inverter_daily_yields`, `inverter_events`,
  `site_consumption_measurements`. PVLog ingestion API v1 already maps it
  (see `docs/guides/smalog-export.md`).
- The last open requirement from the session: string configuration should be
  optional and include the PV modules used, the count per string, orientation,
  tilt, shading and similar installation data.

## Short answer

Yes — the core data is similar across vendors, but not identical. All
vendors surveyed expose a serial/device identity, AC power, energy counters
and some DC or string information. Per-MPPT voltage and current are common;
per-MPPT power is often either provided or derivable, while per-MPPT lifetime
energy, per-phase AC power, meter separation, historical events and firmware
are unevenly available.

A generic schema is therefore feasible if it is a **superset of optional
fields** with a few normalized concepts (device kind, AC phases, MPPT/DC
inputs, energy counters, battery, meter, normalized status plus raw vendor
code, events/alarms). It must not require every vendor field. SunSpec already
defines close analogues (models 101/103/113, 160, 201–204, 802) and can serve
as a naming cross-check, but most vendors do not speak SunSpec natively.

## Vendor comparison

Legend: ✓ available; ~ partial / model- or firmware-dependent; — not exposed
locally or not applicable; "derive" means the vendor gives other values from
which it must be computed.

| Capability | SMA / smalog | Fronius | Deye | GoodWe | Huawei | Kostal | Sungrow | SolarEdge |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Identity (serial, model, firmware) | ✓ serial, model, firmware, family/SUSy, transport | ✓ UniqueID/DT/PVPower; model via SunSpec/other; firmware not in Solar API v1 | ~ serial/model/firmware depend on model; cloud has device list | ✓ 35000 block: serial, model, DSP/ARM firmware | ✓ model, serial, firmware | ✓ SunSpec model 1 / native | ✓ serial, model, firmware | ✓ SunSpec model 1 / cloud |
| AC total power | ✓ sum of phases | ✓ `PAC` | ✓ | ✓ | ✓ 32080 | ✓ | ✓ | ✓ |
| AC per-phase V / I | ✓ per phase | ✓ 3PInverterData `UAC_Lx`/`IAC_Lx` | ~ 3-phase models: grid voltages, some currents documented but not reliable on all models | ✓ L1–L3 voltage/current/frequency/power | ✓ per-phase V/I (L1–L3) | ✓ model 103/113 + native | ✓ phase V/I; total P | ✓ model 103 |
| AC per-phase power | ✓ | derive (V×I) | ~ mostly total grid power | ✓ per-phase grid power | ~ total active power; derive phases | derive | ~ meter per phase; inverter total P | derive / meter |
| DC per MPPT V/I | ✓ MPPT 1..255, sparse | ✓ GEN24/Tauro/Verto `IDC_x`/`UDC_x` (`x`=2..4; tracker 1 is `IDC`/`UDC`); SnapINverter only aggregate | ✓ PV1..PV4 V/I (register map varies by model/firmware) | ✓ PV1..PV4 V/I/P; larger platform PV5..PV16 V/I and MPPT1..8 P/I | ✓ up to 24 strings V/I | ✓ SunSpec 160 / native | ✓ MPPT V/I | — local; per-optimizer/string data is cloud-only; model 160 only on Synergy units |
| DC per MPPT power | ✓ | ~ computed from V×I in Solar API v1; ✓ SunSpec model 160 `DCW` | ✓ PV power registers | ✓ PV1..4 `P`, MPPT power array | ~ total DC power; derive per string | ✓ model 160 `DCW` | ~ total DC power; derive | aggregate inverter DC only |
| DC per MPPT lifetime energy | — | ~ SunSpec 160 `DCWH` (optional) | — | — | — | ~ model 160 `DCWH` | — | — |
| Energy today / lifetime | ✓ | ✓ `DAY_ENERGY`/`TOTAL_ENERGY` (null on some GEN24/Tauro/Verto) | ✓ (0.1 kWh units) | ✓ (0.1 kWh units) | ✓ (0.01 kWh units) | ✓ | ✓ | ✓ |
| Grid import/export | ✓ per-inverter power; meter/consumption via site values | separate Smart Meter device: per-phase power, import/export energy | ~ total grid power and some counters | ~ meter block when meter/CT installed; per-phase power | ✓ meter via inverter registers; total grid/import/export | ~ model 203 meter | ~ smart meter per-phase power/energy | ✓ SunSpec meter models |
| Site consumption / load | ✓ site consumption measurements | Smart Meter (`Meter_Location_Current` load vs grid) | ✓ load power/counters | ✓ load/backup power and counters | ~ inverter-side loads, meter | ✓ with meter | ~ load/backup counters | ~ via meter |
| Battery | ✓ SOC, V, I, temperature per inverter | ✓ `GetStorageRealtimeData`: SOC, V, I, temperature, capacity, cycles, status | ✓ SOC, V, I, power, temperature | ✓ battery + BMS: SOC, SOH, V, I, power, temperature, cycles (some models) | ✓ via inverter registers (firmware-dependent) | ✓ SunSpec model 802 | ✓ SOC, SOH, V, I, power, temperature, capacity | ~ via SunSpec battery/cloud |
| Status / fault codes | ✓ numeric status + grid relay code, SMA labels | ✓ `DeviceStatus` status/error code + inverter state | ✓ work mode/fault registers; cloud alert list | ✓ work mode, error/warning bitfields | ✓ state, fault code, alarm bitfields | ✓ SunSpec `St`/`Evt` | ✓ state/fault/alarm registers | ✓ SunSpec `St`/`Evt` |
| Historical events | ✓ full event log | — Solar API v1 gives current status/error only | ~ cloud `device/alertList` | ~ cloud `getAlarmList`; local current error/warning bits | ~ current alarm bitfields; cloud history | ~ SunSpec event bits | ~ current fault/alarm registers | ~ cloud only |
| Local transport | Speedwire / Bluetooth (SMA Data 2 Plus) | HTTP JSON Solar API v1; SunSpec Modbus TCP | Modbus RTU / Solarman V5 dongle (no native Modbus TCP on many units) | Modbus RTU / Modbus TCP (port 502, unit 247) | Modbus TCP/RTU (proprietary map) | SunSpec Modbus TCP (port 1502, unit 71) | Modbus TCP/RTU (proprietary map) | SunSpec Modbus TCP |
| Cloud alternative | — (local only) | Solar.web / newer OpenAPI | Deye Cloud OpenAPI | GoodWe OpenAPI / legacy SEMS | FusionSolar OpenAPI | — | iSolarCloud | SolarEdge Monitoring API |

Other vendors follow the same pattern: SolaX and Growatt expose proprietary
Modbus maps with PV1..n voltage/current/power, per-phase AC on three-phase
models, battery, counters and status registers; Growatt TL-X does not expose
per-string lifetime energy, and some SolaX dongle firmwares remove local
Modbus TCP. Victron is not a single inverter: Venus OS exposes MPPT charge
controllers, inverters/VE.Bus, batteries and meters separately over Modbus
TCP/MQTT/DBus and is best treated as an integration that maps those
components into the same generic model.

## Vendor access notes

### Fronius

- Local HTTP Solar API v1: `GetInverterRealtimeData.cgi` with
  `CommonInverterData`, `3PInverterData`, `CumulationInverterData`;
  `GetInverterInfo.cgi`; `GetMeterRealtimeData.cgi`;
  `GetPowerFlowRealtimeData.fcgi`; `GetStorageRealtimeData.cgi`.
- `CommonInverterData` carries total `PAC`, `IAC`, `UAC`, `FAC`, aggregate
  `IDC`/`UDC`, `DAY_ENERGY`/`YEAR_ENERGY`/`TOTAL_ENERGY` and `DeviceStatus`.
  GEN24/Tauro/Verto additionally expose `IDC_2..4`/`UDC_2..4` per MPPT;
  tracker 1 uses the unsuffixed fields. There is no `PDC` per tracker in
  Solar API v1, so calculate it from `U×I`.
- `3PInverterData` gives per-phase voltage and current, not per-phase power.
- Smart Meter and battery are separate devices/endpoints; the meter reports
  grid vs load location, per-phase power/current/voltage, frequency, and
  import/export energy. `GetPowerFlowRealtimeData` gives site power flow and
  battery SOC per inverter.
- SunSpec Modbus TCP/RTU on GEN24/Tauro/Verto exposes inverter models
  101–103/111–113 and model 160 (per-MPPT `DCA`, `DCV`, `DCW`, `DCWH`, state,
  temperature). Model 160 is the right source for per-MPPT power and energy.
- Firmware is not in Solar API v1 (`GetLoggerInfo` returns datalogger
  firmware, not inverter firmware); model names may need SunSpec model 1 or
  the newer device OpenAPI. Solar API v1 has no historical event log; only
  current `DeviceStatus`/error code. GEN24 ships with Solar API disabled in
  recent bundles and should be checked as a configuration prerequisite.

### Deye

- Local Modbus RTU (9600 8N1) or Solarman V5 over the Wi-Fi dongle; there is
  no standard Modbus TCP endpoint on many models. Register maps differ between
  single-phase (e.g. SG01LP1) and three-phase (SG04LP3/HP3) models and between
  firmware versions.
- PV inputs expose PV1..PV4 voltage/current (0.1 V / 0.1 A) and power
  registers (single-phase and three-phase maps differ); some models only
  publish aggregate PV power. Some documented grid-current registers do not
  hold real current on real units; calculate current from power/voltage when
  needed. Grid power is often aggregate only; per-phase voltage is available
  on three-phase models.
- Energy counters are commonly in 0.1 kWh units. Battery SOC, voltage,
  current/power and temperature are available; work mode, fault/temperature
  registers vary by model.
- Deye Cloud OpenAPI (`developer.deyecloud.com`, regional base URLs) has
  `POST /v1.0/device/latest`, `/device/measurePoints`, `/device/history`,
  `/device/historyRaw`, `/device/list` and `/device/alertList`. Latest data
  is a generic `dataList[]` of `{key, unit, value}`; the valid keys are
  per-device and must be read from `measurePoints`. Updates are roughly every
  3–5 minutes; up to 10 serials per latest request. Cloud alerts provide the
  historical event stream that local Modbus lacks.

### GoodWe

- Local Modbus RTU (9600 8N1) or Modbus TCP (port 502; default unit ID 247)
  for ET/EH/BT/BH platforms. Registers are firmware/platform-dependent and
  documented by GoodWe's Third-Party EMS Protocol.
- PV1..PV4 voltage, current and power at 35103–35117; larger platforms add
  PV5..PV16 voltage/current and MPPT1..MPPT8 power/current in the 35300 block.
  Three-phase grid voltage/current/frequency/power per phase at 35121–35135;
  total inverter power and active power at 35138–35144. Backup/load phases
  and totals follow at 35145–35173.
- Battery 1 voltage/current/power/mode at 35180–35184; BMS block 37000–37023
  includes SOC, SOH, charge/discharge limits, cell temperatures and
  versions. Energy counters (total/day/import/export/load/battery) are
  32-bit values in 0.1 kWh. Meter registers 36000+ are only valid with a
  GoodWe meter/CT.
- Identity/firmware block at 35000: model, 16-character serial, AC output
  type, DSP/ARM versions. Work mode, error code and warning code are at
  35185–35189 (bitfields); local Modbus has no historical event log.
- GoodWe's cloud OpenAPI provides real-time metrics, alarm list
  (`getAlarmList`, occurrence/recovery times, severity) and a device list
  with optional firmware attributes.

### SMA / smalog

- The smalog schema is the richest local model in this comparison: AC power,
  current and voltage per phase, grid frequency and grid import/export power,
  energy today/lifetime, operating and feed-in time, device status and grid
  relay codes, temperature and signal; MPPT trackers (sparse numbers 1..255)
  with power/current/voltage; battery SOC/voltage/current/temperature;
  archive energy samples; daily yields with completeness; full event log;
  site consumption.
- It has no per-tracker lifetime energy and no separate meter/battery device
  kind; values are attached to the inverter (consumption is a system-level
  row). This is a good reference but the generic schema should not inherit
  SMA-specific status labels.

### Huawei (SUN2000)

- Modbus TCP/RTU proprietary map (not SunSpec): model/serial/firmware and
  rated power at 30000–30077; PV1..PVn voltage/current at 32016+ (up to
  20–24 strings depending on model); total DC
  power at 32064; per-phase voltage/current, total active power, frequency,
  efficiency, temperature and insulation resistance around 32066–32088;
  status/fault code and alarm bitfields at 32089–32154; energy counters at
  32106–32118; battery and meter (DTSU666) through the inverter registers.
- Per-string power and per-phase power are derived, not direct. Battery
  registers and available features depend on firmware/model.

### Kostal (PLENTICORE)

- SunSpec Modbus TCP (port 1502, unit 71, byte order configurable) implements
  models 1, 103/113 (three-phase inverter), 120, 123, 160 (MPPT DC current,
  voltage, power, lifetime energy, temperature, state), 203 (meter) and 802
  (battery); native registers repeat per-phase and per-string values. This is
  the closest to a ready-made generic wire model.

### Sungrow

- Modbus TCP/RTU proprietary map. MPPT voltage/current (up to 10 inputs),
  total DC power, per-phase grid voltages and currents, total active power,
  backup and meter phase power, battery SOC/SOH/voltage/current/power/temp/
  capacity/energy, firmware strings and alarm/fault registers. Per-MPPT power
  is derived (V×I); per-phase power is direct only for the meter block.

### SolarEdge

- SunSpec Modbus exposes inverter-level AC/DC values and meters/batteries;
  model 160 is only meaningful on Synergy units (per Synergy unit, firmware
  4.13+). Per-optimizer and per-string telemetry exists only in the cloud
  Monitoring API, which is rate-limited. A generic schema must therefore
  treat MPPT/string measurements as optional.

## Proposed generic schema

### Modeling rules

1. **Reported vs configured.** Telemetry (measurements, energy samples, daily
   summaries, events) comes from a data source. Equipment and string
   configuration (module model/count, orientation, tilt, shading) is operator
   configuration with effective dates. They are stored in separate APIs and
   joined by device serial / tracker number.
2. **Optional superset.** Every source-specific capability is optional.
   Absence means missing, never zero. A vendor that has no per-MPPT data or
   no event history still produces a valid stream.
3. **Canonical units.** Integers in explicit sub-units: W, Wh, mV, mA,
   mHz, s, ‰, m°C, basis points. Vendor decimal values are converted by the
   adapter (rounding only if a vendor gives finer resolution than the
   canonical unit; document the loss). Epoch seconds for instants; local
   `YYYY-MM-DD` for daily summaries.
4. **Stable identity.** A device is identified by the source's serial or
   persistent key. Include `manufacturer` and `model` in device identity so
   mixed-vendor systems and status-label mapping are unambiguous.
5. **Multiple device kinds.** Inverters, meters, batteries and sensors are
   devices of a system; a source may carry any mix. System totals are derived
   from the devices that reported the relevant values.
6. **Vendor-neutral state + raw code.** Normalize the operating state (e.g.
   `off`, `sleeping`, `starting`, `running`, `limited`, `standby`, `fault`,
   `test`, `unknown` — broadly the SunSpec `St` set) and keep the vendor's
   raw numeric status/error code separately. Label lookup for the raw code is
   scoped to the vendor/source profile, never global.
7. **Sparse numbering.** MPPT/tracker numbers are the device's own numbers
   (1..255, gaps allowed) and are never renumbered. A tracker is an
   electrical DC input; its string configuration may describe one or more
   parallel physical strings.

### Equipment model

```text
System
├── inverter (id, manufacturer, model, serialReference, ratedPowerW,
│             firmwareVersion, effective period, specification snapshot)
│   ├── tracker/MPPT (number)  ← reported by measurements, not user-created
│   └── string configuration (optional)
│       ├── name, trackerNumbers[]
│       ├── modules { catalogEntryId?, manufacturer?, model?, peakPowerW?,
│       │             count?, temperatureCoefficientPpmPerC?, snapshot? }
│       ├── orientationDegrees?  (0..359, convention documented once)
│       ├── tiltDegrees?         (0..90)
│       ├── shading[] { fromMinuteOfDay, toMinuteOfDay, lossBasisPoints,
│       │               label }
│       └── effectiveFrom/To
├── meter (id, manufacturer, model, serial, role: grid|consumption|
│          production|submeter, effective period)
├── battery (id, manufacturer, model, serial, capacityWh?, effective period)
└── sensor/other (existing equipment kinds)
```

The current `account_data.inverters` / `pv_strings` rows already cover most
of the inverter/string fields. Meter and battery are currently generic
`equipment` rows; they need optional role/identity fields to act as
first-class telemetry devices if meters and batteries become standalone
devices in the generic model.

### Telemetry model (additive to `POST /api/v1/systems/{id}/ingest`)

Keep the existing request envelope (measurements, energy samples, daily
summaries, events, cursor marks). Add optional members rather than changing
existing ones:

```jsonc
{
  "schemaVersion": 1,
  "source": { "name": "adapter", "version": "1.0.0" },
  "devices": [
    {
      "id": "SN/unique-source-key",
      "kind": "inverter",            // inverter | meter | battery | sensor
      "manufacturer": "Fronius",     // new optional identity field
      "model": "Symo GEN24 10.0",
      "firmware": "1.24.3-1",
      "configuredName": "WR Dach",
      "reportedName": "...",
      "transport": "solar-api",
      "rating": { "acPowerW": 10000, "mpptCount": 2 }   // optional
    }
  ],
  "measurements": [
    {
      "measuredAt": 1800000000,
      "system": { "consumptionPowerW": 420 },           // overrides only
      "devices": [
        {
          "id": "SN/unique-source-key",
          "kind": "inverter",
          "temperatureMillicelsius": 41500,
          "status": {
            "state": "running",                         // normalized
            "code": 307,                                // vendor raw numeric
            "text": "Ok"                                // optional vendor text
          },
          "ac": [
            { "phase": 1, "powerW": 800, "currentMa": 3478, "voltageMv": 230100 }
          ],
          "acTotal": { "powerW": 2400, "frequencyMhz": 49980,
                       "apparentVa": 2440, "reactiveVar": 0,
                       "powerFactorBasisPoints": 9980 },
          "energy": { "todayWh": 4200, "lifetimeWh": 10000000 },
          "operatingTimeS": 86400000,
          "feedInTimeS": 80000000,
          "grid": { "importPowerW": 0, "exportPowerW": 1900,
                    "importEnergyTodayWh": 0, "exportEnergyTodayWh": 1200 },
          "trackers": [
            { "number": 1, "powerW": 1300, "currentMa": 3400,
              "voltageMv": 384120, "energyLifetimeWh": 9990000,
              "temperatureMillicelsius": 36000, "state": "mppt" }
          ],
          "battery": { "stateOfChargePermille": 815, "sohPermille": 960,
                       "voltageMv": 51200, "currentMa": -4300,
                       "powerW": -220, "temperatureMillicelsius": 24000 },
          "extra": { "dc.isolation": { "value": 1.25, "unit": "MΩ" } }
        },
        {
          "id": "METER-1",
          "kind": "meter",
          "role": "grid",
          "ac": [
            { "phase": 1, "powerW": 700, "currentMa": 3040, "voltageMv": 230000 }
          ],
          "acTotal": { "powerW": 2100, "frequencyMhz": 49980 },
          "energy": { "importWh": 8400000, "exportWh": 5200000,
                      "importEnergyTodayWh": 300, "exportEnergyTodayWh": 4100 }
        },
        {
          "id": "BAT-1",
          "kind": "battery",
          "battery": { "stateOfChargePermille": 815, "voltageMv": 51200,
                       "currentMa": -4300, "powerW": -220,
                       "temperatureMillicelsius": 24000, "capacityWh": 10000,
                       "chargeEnergyTodayWh": 1200,
                       "dischargeEnergyTodayWh": 800 }
        }
      ]
    }
  ],
  "energySamples": [ /* existing, deviceId */ ],
  "dailySummaries": [ /* existing, deviceId or system, plus meter/battery counters optional */ ],
  "events": [
    {
      "deviceId": "SN/unique-source-key",
      "eventId": "E-G3-209-8-0002",       // string or integer
      "occurredAt": 1799996400,
      "recoveredAt": null,
      "code": 10100,
      "severity": "warning",             // normalized: info|warning|error|critical
      "type": "Event", "category": "Warning", "group": "Grid",
      "message": "...", "oldValue": "...", "newValue": "...", "userGroup": "..."
    }
  ]
}
```

The existing wire names (`ac`, `trackers`, `battery`, `energyTodayWh`, ...)
stay valid. The example above shows the additions needed for a generic
schema; the exact spelling should follow the existing camelCase convention
in `openapi/pvlog-v1.yaml`.

### Channel key scheme

Extend the existing `inv.*` scheme with explicit non-inverter namespaces and
optional tracker keys:

| Key pattern | Meaning |
| --- | --- |
| `inv.{serial}.ac.l{phase}.power` / `.current` / `.voltage` | Existing per-phase AC values |
| `inv.{serial}.ac.frequency` (or existing `grid.frequency`) | AC frequency |
| `inv.{serial}.energy.today` / `.lifetime` | Existing |
| `inv.{serial}.grid.import_power` / `.export_power` | Existing; add energy counters if the source provides them |
| `inv.{serial}.state` | Normalized operating state (enum-like) |
| `inv.{serial}.status` | Raw vendor code; labels come from the source/vendor profile |
| `inv.{serial}.mppt.{n}.power` / `.current` / `.voltage` | Existing |
| `inv.{serial}.mppt.{n}.energy.lifetime` | Optional per-tracker energy |
| `inv.{serial}.mppt.{n}.temperature` / `.state` | Optional tracker temperature/state |
| `meter.{serial}.ac.l{phase}.power` / `.current` / `.voltage` | Meter phase values |
| `meter.{serial}.ac.power` / `.frequency` | Meter totals |
| `meter.{serial}.energy.import` / `.export` / `.consumption` | Meter energy (today/lifetime variants) |
| `battery.{serial}.soc` / `.soh` / `.voltage` / `.current` / `.power` / `.temperature` | Standalone battery values |
| `battery.{serial}.energy.charge` / `.discharge` | Battery energy counters |

Status code labels must move from the global `DEVICE_STATUS_LABELS` table in
`channel_values.rs` to per-vendor/source-profile definitions. The generic
profile registers the generic keys without SMA labels.

### String configuration (optional)

The last Codex requirement is already mostly present in PVLog's backend and
OpenAPI (`PvStringInput`): panel count, module manufacturer/model, module peak
power, specification snapshot/catalog provenance, orientation, tilt,
temperature coefficient, `StringShading` time windows and effective dates.
What is needed for a truly optional generic configuration:

- Allow a string/tracker to exist **without** module count and module peak
  power. Capacity becomes unknown rather than requiring a placeholder
  (`panel_count = 1`, `module_peak_power_watts = capacity` as discovery
  currently does). Forecast readiness continues to report which fields are
  missing.
- Separate the **tracker binding** from the **physical string description**:
  one MPPT can have several parallel physical strings (same electrical DC
  measurement) with possibly different module counts, orientations, tilts
  and shading. Measurements remain per MPPT; string metadata is attached to
  the tracker.
- Keep module catalog lookup optional; store only the snapshot the owner
  confirmed. A string configuration is useful without a catalog entry.
- Shading currently supports recurring daily time windows with a loss in
  basis points. That covers simple fixed obstructions; a future extension
  may add seasonal/date ranges or horizon profiles, but should remain
  optional.
- Make orientation convention explicit in the API (the existing
  `orientationDegrees` 0..359 and `tiltDegrees` 0..90 ranges are sufficient;
  state whether 0 is north or south in one place).

### Compatibility and versioning

Most of the generic model can be added to ingestion schema version 1 as
optional members because unknown members are rejected only when a client
sends them to an older server; a server that supports the new optional
members remains compatible with existing smalog/SBFspot payloads. The only
structurally new parts are device kinds with their own value objects
(`meter`, `battery`) and a normalized `status` object. If those are added as
optional members next to the existing inverter fields, a schema version bump
to 2 is optional; if existing field semantics change (for example battery
sign convention or status codes), bumping to 2 and advertising it through
`GET /api/v1/ingest/capabilities` is cleaner. In either case:

- Adapters convert vendor values to canonical integer units and epoch seconds
  before sending; no arithmetic is required by PVLog beyond deriving system
  totals.
- One adapter per vendor/transport (Solar API, SunSpec Modbus, Deye Modbus,
  GoodWe Modbus, Huawei Modbus, cloud APIs) is preferable to teaching PVLog
  every vendor register map. The generic schema is the adapter contract.
- Cloud-only data (Deye alerts, GoodWe alarm list, SolarEdge optimizers) can
  arrive through the same ingestion API as a separate source/adapter; no
  cloud credentials need to live in PVLog.

## What changes in PVLog to support this

Current state (as of 2026-12-19):

- `IngestDevice` has `id`, `kind`, `familyId`, configured/reported name,
  model, firmware and transport, but no `manufacturer` or `rating`.
- `IngestDeviceValues` is inverter-shaped: AC phases, grid frequency,
  import/export power, energy today/lifetime, operating/feed-in time, status
  codes, temperature, signal, trackers (power/current/voltage only),
  battery (SOC/voltage/current/temperature), `extra`. It has no standalone
  meter or battery values, no per-device grid/consumption energy, no
  per-tracker lifetime energy/temperature/state and no normalized state.
- `channel_values.rs` labels any `inv.{serial}.status` with SMA codes; a
  Fronius/Deye/GoodWe status code would be mislabeled or show its raw number.
- Discovery adopts only inverters and requires a capacity per string; it
  creates one string per tracker and cannot represent a tracker without
  module configuration.
- Equipment has `inverter` and `pv_string` tables plus generic `equipment`
  kinds (`meter`, `battery`, `sensor`, `other`), but meter/battery rows are
  not linked to telemetry devices or their roles.

Suggested order of work:

1. Agree the generic field set and sign conventions (battery power positive
   while charging; grid import positive; orientation/azimuth convention).
2. Add the optional members to the ingestion API/OpenAPI as an additive
   schema (or a versioned schema 2), with a generic contract fixture similar
   to `smalog-schema-v1.request.json`.
3. Make status labels source/vendor-scoped; add normalized state.
4. Add meter/battery device values and system aggregation; keep inverter
   attached values working unchanged.
5. Relax string configuration: optional module/count fields, tracker/string
   binding separate from physical string metadata, multiple strings per MPPT.
6. Implement vendor adapters (starting with the local transports that need no
   cloud credentials: Fronius Solar API/SunSpec, GoodWe Modbus, Deye Modbus,
   Kostal/SMA SunSpec, Huawei/Sungrow Modbus).

## Sources

- Fronius Solar API V1 operating instructions:
  <https://www.fronius.com/en/~/downloads/Solar%20Energy/Operating%20Instructions/42,0410,2012.pdf>
- Fronius GEN24 Modbus TCP/RTU instructions:
  <https://www.fronius.com/de/~/downloads/Solar%20Energy/Operating%20Instructions/42,0410,2649.pdf>
- SunSpec information models (model 160 JSON):
  <https://github.com/sunspec/models/blob/master/json/model_160.json>
- Deye Modbus register overview:
  <https://svitgrid.app/deye/modbus> and the Deye Modbus protocol PDF
  (V1.18) referenced by it.
- Deye Cloud OpenAPI:
  <https://developer.deyecloud.com/api>
- GoodWe Third-Party EMS Protocol / open-source register definitions:
  <https://github.com/marcelblijleven/goodwe/blob/master/goodwe/et.py> and
  <https://plcbytes.com/devices/goodwe-et-eh/>
- GoodWe OpenAPI:
  <https://openapi.goodwe.com/>
- SMA SunSpec Modbus interface technical information:
  <https://files.sma.de/downloads/STP60_SHP75_STPS60-SunSpec_Modbus-TI-en-15.pdf>
- Huawei SUN2000 Modbus register map:
  <https://mbmap.nobrega.me/devices/huawei/sun2000/>
- Kostal PLENTICORE SunSpec Modbus description:
  <https://www.kostal-solar-electric.com/fileadmin/downloadcenter/kse/BA/Protokollbeschreibung/BA%5FKOSTAL%5FInterface%5FMODBUS-TCP%5FSunSpec%5Fwith%5FControl.pdf>
- Sungrow residential/hybrid Modbus communication protocol:
  <https://info-support.sungrowpower.com/general-material/2d6b9595-3579-4124-a82c-68482d545d8c.pdf>
- SolarEdge SunSpec logging technical note:
  <https://knowledge-center.solaredge.com/sites/kc/files/sunspec-implementation-technical-note.pdf>
- Growatt Modbus protocol map:
  <https://0xaha.github.io/Growatt_ModbusTCP/developer/protocol-v139/>
