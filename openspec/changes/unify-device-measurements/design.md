# Design

## Context

See `proposal.md` for the motivation and
`docs/design/generic-inverter-schema.md` for the vendor comparison that led to
this change. The relevant current constraints are:

- The ingestion API v1 (`IngestRequest`) carries devices, measurements
  (`ac`, `trackers`, `battery`, `grid*`, `energy*`, `statusCode`,
  `gridRelayStatusCode`, `extra`), energy samples, daily summaries and events.
  smalog and SBFspot already depend on its existing member names and the
  `smalog-schema-v1.request.json` fixture.
- `reported_devices` already has a `kind` column, but telemetry values,
  equipment discovery and channel keys are inverter-centric. `equipment` has
  generic `meter`, `battery`, `sensor` and `other` kinds without roles or
  telemetry values.
- Channel definitions bind to `plant`, `inverter` or `string`; status labels
  live in the global `DEVICE_STATUS_LABELS` table in `channel_values.rs` and
  therefore apply SMA meanings to every profile.
- `pv_strings` requires `panel_count` and `rated_power_watts`/module peak
  power, an inverter requires at least one string, and discovery adoption
  requires a capacity for each string. Tracker numbers are sparse and already
  preserved in channel keys (`inv.{serial}.mppt.{n}.*`).
- Both SQLite and PostgreSQL storage must receive the same additive schema
  changes; system databases hold per-system tables, management/account tables
  live separately.

## Goals / Non-Goals

**Goals:**

- One vendor-neutral ingestion and equipment contract that accepts all values
  from the schema document without changing the meaning of existing fields.
- First-class meter and battery devices, normalized operating states with
  profile-scoped labels, and kind-aware system derivation.
- Truly optional string configuration and tracker/string separation, with
  unknown capacity kept distinct from zero.
- Additive, rollback-safe schema changes and contract fixtures for both the
  existing smalog payload and a generic multi-vendor payload.

**Non-Goals:**

- Implementing vendor adapters or talking to Fronius, Deye, GoodWe, Huawei,
  Kostal, Sungrow, SolarEdge or cloud APIs in PVLog. Adapters normalize into
  this schema outside the server.
- Adding new vendor-specific UI pages or charts; the existing settings and
  telemetry views gain the generic device/string concepts.
- Changing the ingestion cursor, idempotency, backpressure, compression or
  credential model.
- Defining an exhaustive status-code catalogue for every vendor in this
  change. The contract and label scoping are implemented; label tables can be
  extended with profile data.

## Decisions

### 1. Extend schema version 1 additively

All new device kinds and value members are optional additions to ingestion
schema version 1. Existing members keep their names, units and meanings, so
smalog, SBFspot and any existing generic uploader continue unchanged. The
server advertises schema version 1 in `GET /api/v1/ingest/capabilities` and
publishes a second contract fixture for the generic payload next to the
existing smalog fixture.

_Alternative considered:_ introduce `schemaVersion: 2` and reorganize device
values by kind. Rejected for now: the breaking cost is not justified while the
new fields can be optional. A future breaking change (for example changing the
sign convention of an existing member) must still bump the version.

### 2. Device kinds and identity

Device identity keeps the existing `id` (source identifier, normally the
serial) and adds optional `manufacturer` and rating metadata (`acPowerW`,
`capacityWh`, `mpptCount`). `kind` is one of `inverter`, `meter`, `battery`,
`sensor`; absent kind remains `inverter` for backward compatibility. Unknown
kinds are rejected by item validation.

- `reported_devices` keeps the latest identity per device and gains
  manufacturer and rating/role metadata needed by discovery and UI.
- Equipment records gain typed kind-specific attributes:
  - meter: `role` in `grid`, `consumption`, `production`, `submeter`
    (nullable; unknown role does not contribute to system derivation);
  - battery: optional `capacity_wh` and state-of-health support;
  - both keep existing manufacturer/model/serial/effective dates.
- Telemetry values stay channel-based, so existing storage and aggregation
  continue to work. New namespaces:
  - `inv.{serial}.state`, `inv.{serial}.ac.*`, extended
    `inv.{serial}.mppt.{n}.energy.lifetime|temperature|state`;
  - `meter.{serial}.role`, `meter.{serial}.ac.l{phase}.power|current|voltage`,
    `meter.{serial}.ac.power|frequency`,
    `meter.{serial}.energy.import|export|consumption|production`;
  - `battery.{serial}.soc|soh|voltage|current|power|temperature|capacity|
    cycle_count|energy.charge|discharge`.
- A channel definition's target kind is extended with `tracker`, `meter` and
  `battery`; meter and battery channel targets reference the corresponding
  equipment record.

### 3. Device-kind-aware system derivation

For each measurement the existing derivation rules are extended with an
explicit precedence:

1. A value stated in `system` wins.
2. Grid import/export and consumption use devices of the matching meter role
   (grid or consumption) when such a meter reports in the measurement.
3. Only when no matching meter reports does an inverter's grid values feed
   system grid values; inverters' AC phases feed generation in all cases.
4. Battery state is the unweighted mean across reporting battery devices and
   inverters with attached batteries; lifetime/interval energy and charge
   energy sum across devices.
5. A quantity no device reported stays missing. Interval energy is never
   derived across a counter reset or a change in reporting devices.

This prevents double counting when an installation reports both an inverter's
internal grid meter and an external grid meter. The existing system-level
override remains the adapter escape hatch when a vendor exposes only
site-level values.

### 4. Normalized state and profile-scoped labels

Add a normalized operating state with the SunSpec-inspired set `off`,
`sleeping`, `starting`, `running`, `limited`, `standby`, `fault`, `test`,
`unknown`. It is stored as a typed state channel (`...state`) alongside the
raw numeric status code channel (`...status`); optional vendor text is kept in
`extra` or the status channel label if present. Existing `statusCode` and
`gridRelayStatusCode` remain unchanged for smalog/SBFspot.

Status code label tables move from the global `channel_values.rs` table to
source-profile/vendor definitions. The SMA/SBFspot/smalog profiles keep the
existing labels for their own keys; the generic profile defines no vendor
labels and displays raw codes until a profile/vendor mapping is registered.
Raw codes are always preserved. The `status` channel definition's
`status_labels` is therefore resolved from the source's profile (and
vendor/manufacturer when present), never from channel key alone.

_Alternative considered:_ keep a single global numeric table and namespace
codes by vendor in the key (`inv.{serial}.status.fronius`). Rejected: it
changes existing keys and still loses the source attribution needed for
display.

### 5. Trackers, strings and optional configuration

A tracker is the electrical DC input of an inverter, identified by the
device's sparse `tracker_number`. A physical PV string is an optional
configuration attached to a tracker; an inverter can have zero strings, a
tracker can have zero or several parallel strings, and strings carry
module/manufacturer/model/catalog snapshot, module count, module peak power,
orientation, tilt, temperature coefficient, shading entries and effective
dates independently.

- Storage adds an `inverter_trackers` record (inverter, tracker number) and a
  nullable tracker reference on `pv_strings`; the existing string identifier
  remains stable for forecast inputs and references. Channels of
  `inv.{serial}.mppt.{n}.*` bind to the tracker target; tracker aggregation is
  independent of how many string configurations reference it.
- Existing tracker-bound strings keep their identifiers. Migration creates a
  tracker record for each existing (inverter, tracker number) referenced by a
  string/channel binding, links the string to it, and rebinds tracker channels
  from the old string target to the tracker target; historical rollups remain
  readable and affected aggregates are rebuilt through the existing
  invalidation path.
- Validation: `name` and effective dates stay required for a string; panel
  count and module peak power are optional independently. Capacity is derived
  only when both are positive; otherwise capacity is `None`. A declared system
  capacity remains effective while no derivable string capacity exists.
- Forecast readiness checks each configured string; incomplete strings are
  reported with missing-input reasons and do not block telemetry. A tracker
  without a string simply has no forecast contribution until configured.
- Discovery adoption creates an inverter with tracker bindings and no required
  strings or capacity; meter and battery proposals create the matching
  equipment kind. Adding string configuration later is optional.

### 6. Ingestion value model

The wire additions follow the existing camelCase integer-unit style:

- Meter values: `role`, `ac[]`, `acTotal`/total power, `frequencyMhz`,
  `energy.importWh`, `exportWh`, `consumptionWh`, `productionWh` and optional
  today/lifetime variants.
- Battery values: `stateOfChargePermille`, `sohPermille`, `voltageMv`,
  `currentMa`, `powerW`, `temperatureMillicelsius`, `capacityWh`,
  `cycleCount`, `chargeEnergyWh`, `dischargeEnergyWh` (+ today/lifetime where
  the source supplies both).
- Tracker additions: `energyLifetimeWh`, `temperatureMillicelsius`, `state`.
- Status addition: `state` (normalized enum) and optional `statusText`;
  existing `statusCode` remains the raw code. Per-device grid/consumption
  energy counters are optional on inverter values.
- Sign convention: positive battery power and current mean charging; adapters
  negate vendor conventions. Positive grid import means buying from the grid.

Unknown members continue to be rejected; missing members never become zero.
The OpenAPI schema documents optional members and the generic fixture exercises
all four kinds, status, tracker extensions, optional string data and system
derivation.

### 7. Validation and limits

Validation follows existing rules: device values are checked against the
device kind; ranges for SOC/SOH (0..1000 ‰), power factor, capacity and
energy counters apply; tracker numbers remain 1..255; meter roles and
normalized states use closed enums; duplicate device ids and duplicate tracker
numbers in one measurement are rejected. Existing limits (`extra` per device,
devices per measurement, etc.) remain unchanged unless a new list needs a
documented bound (e.g. trackers per device).

## Risks / Trade-offs

- **Vendor status catalogues lag behind devices** → preserve raw codes, show
  the code when no label exists, and keep profile label tables additive.
- **Double counting meter and inverter values** → fixed precedence by device
  kind/role; explicit system values remain the override; tests cover both
  reporting.
- **Migration of tracker targets changes channel bindings** → preserve string
  ids, create tracker rows before rebinding, keep historical rollups readable,
  and validate SQLite and PostgreSQL migrations with both existing fixtures.
- **Optional string data makes capacity/forecast incomplete** → report
  unknown capacity and missing inputs explicitly; never substitute placeholder
  values; tests cover partially configured strings.
- **Parallel strings over one tracker cannot be measured separately** → keep
  one electrical measurement per tracker and describe parallel strings as
  configuration/forecast segments, never fabricate per-string measurements.
- **Additive v1 could become a compatibility trap** → reject unknown members,
  document each addition, and require a schema version bump for any semantic
  change to existing fields.

## Migration Plan

1. Additive storage migrations on SQLite and PostgreSQL: device identity
   fields, equipment role/capacity columns, tracker records and nullable
   string tracker links, channel target kinds and profile/vendor status label
   metadata. No existing column changes meaning or is dropped.
2. Backfill tracker records and bindings for existing tracker-bound strings
   and channels; rebuild affected aggregates. Existing smalog fixture values
   read back unchanged.
3. Deploy API/application changes accepting optional generic members while
   keeping old payloads valid; publish the generic contract fixture and
   updated capabilities.
4. Update web application equipment/string/status views. Existing SMA strings
   continue to display and edit; new optional fields and device kinds become
   available.
5. Rollback: the previous release ignores additive columns and new channel
   namespaces; it cannot interpret newly introduced device kinds, so operators
   should keep the generic adapter disabled until rollback is complete.
