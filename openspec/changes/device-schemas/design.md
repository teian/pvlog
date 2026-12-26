# Design

## Context

- `DEVICE_CHANNEL_KEYS` in `channel_values.rs` defines the canonical device key
  scheme (`inv.*`, `meter.*`, `battery.*`, `sensor.*`) and typing. Source profiles
  list which canonical keys a logger sends and may carry status-code labels.
- Ingestion registers canonical channels as `unassigned` unless bound manually.
  The in-progress standard-profile assignment creates inverters and binds their
  pristine standard channels when a known source profile delivers them.
- `EquipmentCatalog` embeds a versioned inverter catalog (9 models) and a large
  PV-module catalog, validated from JSON schemas under `assets/equipment-catalog`.
- User-defined data in SQLite mode lives in the per-system database; PostgreSQL
  data lives in `account_data` keyed by `account_id` and `system_id`.

## Goals / Non-Goals

**Goals:**

- One declarative schema model for telemetry devices and passive equipment
  (PV modules), provided either by the system or by a user.
- Data-driven channel assignment: model schemas declare canonical mappings and
  status semantics; standard channels are assigned automatically and custom
  data stays available for manual binding.
- Additive persistence and APIs; existing smalog/SBFspot/Fronius payloads keep
  working when no schema exists.

**Non-Goals:**

- Parsing vendor transports (Modbus, Solar API, dongles) inside PVLog; adapters
  keep normalizing into the canonical scheme.
- A complete vendor status-code catalog; only well-known mappings ship and
  unknown codes remain raw numbers.
- Moving schema definitions across accounts; user schemas are stored for the
  system in whose database they are created.

## Decisions

### 1. Schema shape

```json
{
  "id": "fronius-symo-gen24-10-0",
  "kind": "inverter",
  "manufacturer": "Fronius",
  "model": "Symo GEN24 10.0",
  "modelAliases": ["Symo GEN24 10"],
  "revision": "pvlog-2026.12.20.1",
  "source": "system",
  "catalogEntryId": "fronius-symo-gen24-10-0",
  "attributes": {
    "ratedPowerWatts": 10000,
    "phaseCount": 3,
    "mpptCount": 2
  },
  "mappings": [
    {
      "sourceKey": "inv.{serial}.ac.power",
      "targetKey": "inv.{serial}.ac.power",
      "displayName": "AC power",
      "dataType": "integer",
      "unit": "W",
      "scale": 0,
      "aggregation": "mean",
      "targetKind": "inverter",
      "statusLabels": []
    }
  ]
}
```

Mappings declare how a source key becomes a canonical channel and how it is
typed and bound. For canonical adapters `sourceKey == targetKey`; for custom
sources `sourceKey` can name a vendor-style key such as `inv.{serial}.x.pac`
and the reading is stored under the canonical `targetKey`. Status mappings
carry optional `code -> { label, state }` entries.

### 2. Bundled and user schemas

System schemas are parsed once from
`assets/equipment-catalog/device-schemas-v1.json` and include inverter schemas
for every bundled inverter catalog entry, common battery and meter schemas, and
representative PV-module schemas that reference catalog entries. They are
read-only.

User schemas are stored per system in a `device_schemas` table as a validated
JSON document plus identity columns. A user schema with the same id as a system
schema shadows it; deleting the user schema restores the system schema. List
responses merge both sets, preferring the user version, and add the `source`
and `version` fields so clients can tell them apart.

### 3. Matching precedence

Device identity matching normalizes manufacturer and model (case-folded,
whitespace-collapsed). A schema matches when the kind is equal, the manufacturer
matches when both sides state one, and the model matches the schema model or an
alias. Exact matches rank above contained matches, user schemas above system
schemas. When a device has no manufacturer, a unique model match is accepted.

### 4. Application during ingestion

- Before registering channels, the ingestion and telemetry services resolve the
  matching schema for each reported device. Each reading key is matched against
  the schema's `sourceKey` templates; a hit registers the canonical `targetKey`
  with the mapping's data type, unit, scale, aggregation and display name.
- If a mapped status channel carries a code with a mapped normalized state and
  the source did not send a state value, the state channel is added.
- After device identities and discovery proposals are recorded, pristine
  (`version = 1`, active, unassigned) channels covered by a matched schema (or,
  for inverters without a schema, by a known source profile) are bound
  automatically. An inverter is created from an open proposal if necessary with
  its observed trackers; meters, batteries and sensors are created as equipment
  with schema/proposal attributes. Channels outside the schema stay unassigned
  for manual assignment.

### 5. Persistence

Additive migrations create `device_schemas` in the per-system SQLite database
and `account_data.device_schemas` in PostgreSQL. A `DeviceSchemaRepository`
trait mirrors the existing discovery repository; SQLite routes to the system
database and PostgreSQL scopes rows by `account_id`.
