# Proposal

## Why

PVLog's ingestion contract and equipment model are shaped around SMA/smalog
inverters. Other vendors expose the same core values — identity, AC phases,
energy counters, MPPT DC inputs, batteries, meters, status and occasional
events — but differ in which fields are present, how devices are grouped and
whether values come from an inverter, a separate meter or a battery. PVLog
currently has no place for standalone meter or battery telemetry, labels every
`inv.*.status` channel with SMA codes, and requires every inverter string to
carry module count and peak power. String configuration cannot be added truly
optionally, and every new vendor would otherwise need its own exception in the
core model.

A generic schema lets adapters normalize Fronius, Deye, GoodWe, Huawei,
Kostal, Sungrow, SolarEdge and SMA sources into one contract, keeps missing
values missing, and makes optional string metadata independent of measurement
availability.

## What Changes

- Generalize device identity and ingestion to device kinds `inverter`,
  `meter`, `battery` and `sensor`, with manufacturer, model, serial/source
  identifier, firmware, transport and optional rating metadata.
- Extend per-device measurements without breaking existing smalog/SBFspot
  payloads:
  - inverters: optional AC total/apparent/reactive/frequency values, per-device
    grid and consumption energy, per-tracker lifetime energy, temperature and
    state;
  - meters: role (grid, consumption, production, submeter), per-phase
    power/current/voltage, frequency and import/export/consumption energy;
  - standalone batteries: state of charge, state of health, voltage, current,
    power with positive-while-charging sign, temperature, capacity and
    charge/discharge energy;
  - normalized operating `state` plus the vendor's raw status code and
    optional text, with status label tables scoped to the source profile or
    vendor instead of a global SMA table.
- Make system-level derivation device-kind aware: generation comes from
  inverters, grid and consumption values from a meter of that role when one
  reports them (otherwise from reporting inverters), and battery state from
  battery devices and attached batteries; explicit system values still win and
  missing values stay missing.
- Make PV string configuration genuinely optional:
  - an inverter may have zero strings and trackers exist without a string
    configuration;
  - module manufacturer/model, module count, module peak power, orientation,
    tilt, temperature coefficient and shading are individually optional;
  - capacity is derived only when module count and peak power are both known,
    otherwise it is reported as unknown rather than replaced by placeholders;
  - tracker measurements are independent of how many physical strings are
    configured over the tracker, so one MPPT may describe several parallel
    strings with their own module/orientation/tilt/shading data;
  - forecast readiness reports incomplete string inputs without blocking
    ordinary telemetry.
- Extend device discovery and adoption to meter and battery devices and to
  inverters with trackers but incomplete or absent string module data.
- Add the generic schema contract fixture and update OpenAPI, ingestion and
  smalog export documentation; keep the existing ingestion schema version
  additive because current payloads remain valid.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `telemetry-ingestion`: generic device kinds and values, meter and battery
  measurements, extended tracker values, normalized status with raw vendor
  codes, device-kind-aware system derivation and backward-compatible contract
  coverage.
- `pv-system-management`: first-class meter/battery devices with roles,
  optional string configuration without required module composition, and
  tracker-to-string binding that is independent of measurements.
- `equipment-catalog`: string module composition becomes optional; when
  supplied it still validates positive count and peak power.
- `data-source-connections`: vendor-scoped status/channel definitions and
  discovery/adoption of inverters, meters and batteries without mandatory
  string capacity.
- `web-application`: configuration and display of optional string metadata,
  tracker/string binding and non-inverter device kinds.

## Impact

- **Ingestion API/OpenAPI:** optional additive members on `devices`,
  measurement device values, trackers, status and events; new contract fixture
  for a multi-vendor generic request; capabilities still advertise schema
  version 1.
- **Backend/domain/application:** device identity and kind handling, meter and
  battery value normalization and persistence, status state mapping, channel
  typing/binding and system derivation, string validation and forecast
  readiness, discovery/adoption.
- **Storage:** additive SQLite and PostgreSQL migrations for device kind
  metadata, meter/battery values, tracker fields, status state and optional
  string columns/binding; existing rows migrate without data loss.
- **Frontend:** equipment and string editors accept optional module data,
  multiple strings per tracker and device kinds; status labels use the source
  profile mapping.
- **Documentation:** `openapi/pvlog-v1.yaml`, ingestion API guide, smalog
  export guide and the generic vendor schema design note
  (`docs/design/generic-inverter-schema.md`).
