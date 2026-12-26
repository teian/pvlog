# Proposal

## Why

PVLog's device key scheme and source profiles define a generic telemetry format,
but there is no model-level description of which channels a concrete inverter,
meter or battery provides, how its status codes should be interpreted, or which
technical defaults belong to it. Operators therefore have to bind standard
channels by hand after a device is discovered, and a custom vendor model cannot
be described at all.

The bundled equipment catalog already covers inverter and solar-module technical
data, but it is read-only and carries no channel mappings. Device schemas extend
that idea into a single, extendable model: the system ships schemas for common
models, users can define or override schemas for their own models, and the same
schema concept covers inverters, meters, batteries, sensors and PV modules.

## What Changes

- Add a **device schema** model with stable identifier, device kind, manufacturer,
  model (with optional aliases), description, optional equipment-catalog
  reference, kind-specific technical attributes and a list of channel mappings.
- Ship bundled system schemas for the common inverter models in the equipment
  catalog, for common batteries, meters and representative PV modules. System
  schemas are read-only and identified by `source: system`.
- Allow users to create, replace and delete custom system schemas (`source: user`)
  through the API and the system-settings UI. A user schema with the same
  identifier overrides the bundled schema of that model.
- Validate schema identity, attributes, mapping keys, data types, units, scales,
  aggregations, target kinds and status-code labels.
- Match reported devices to the most specific schema and apply it during
  ingestion: schema-mapped source keys register under their canonical target
  key with the mapping's typing and display name; status mappings derive the
  normalized operating state when the source did not send one; standard mapped
  channels are bound automatically to the device or its trackers, while
  unmapped "special" channels remain unassigned for manual binding.
- Extend the system settings workspace with a device-schema section that lists,
  filters, inspects, creates, overrides and deletes schemas, and document the
  endpoints in OpenAPI.

## Capabilities

### New Capabilities

- `device-schemas`: Model-level schemas provided by the system or defined by a
  user, with channel mappings, technical attributes, validation, matching and
  automatic channel assignment across inverter, meter, battery, sensor and
  PV-module kinds.

### Modified Capabilities

- `telemetry-ingestion`: Schema mappings normalize source keys and typing,
  derive normalized state from mapped status codes, and auto-bind mapped
  standard channels to discovered equipment while leaving special channels
  unassigned.
- `web-application`: System settings gains a device-schema workspace, and the
  measurement-channel and equipment views reflect schema-derived names and
  defaults.

## Impact

- **Backend/domain/application:** new schema types, bundled schema asset,
  validation, pattern matching and mapping helpers.
- **Storage:** additive SQLite (system database) and PostgreSQL migrations for
  user-defined system schemas, with SQLite and PostgreSQL repositories.
- **API/OpenAPI:** new authenticated `/api/v1/systems/{system_id}/device-schemas`
  endpoints and component schemas; generated OpenAPI fixture and checksums.
- **Frontend:** new device-schema settings section with localized German and
  English strings and UI tests.
- **Documentation:** device-schema guide and ingestion/API notes.
