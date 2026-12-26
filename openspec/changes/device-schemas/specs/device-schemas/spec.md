# Spec Delta

## ADDED Requirements

### Requirement: System-provided device schemas

PVLog SHALL ship read-only device schemas for common inverter, meter, battery
and PV-module models. A schema SHALL provide an identifier, device kind,
manufacturer, model, optional model aliases, revision, kind-specific technical
attributes and zero or more channel mappings.

#### Scenario: Bundled inverter schema is available

- **WHEN** an authenticated user lists device schemas for a system
- **THEN** the response includes the bundled schemas for the inverter models in
  the equipment catalog with `source: system` and their channel mappings

#### Scenario: PV module and battery schemas are represented

- **WHEN** a user filters device schemas by kind `solar_module` or `battery`
- **THEN** the response includes the bundled schemas for those kinds with their
  technical attributes and no inverter-only fields

### Requirement: User-defined device schemas

An authorized user SHALL be able to create, replace and delete a custom device
schema for a system. A user schema SHALL have `source: user`, a positive
version, and SHALL override a system schema with the same identifier.

#### Scenario: User defines a schema for a custom inverter

- **WHEN** an authorized user saves an inverter schema with manufacturer, model,
  attributes and channel mappings
- **THEN** the schema is stored for the system and returned when the user lists
  or reads it

#### Scenario: User overrides a bundled schema

- **WHEN** a user saves a schema whose identifier equals a bundled schema
- **THEN** the listing shows the user version as `source: user`; deleting it
  restores the bundled schema

#### Scenario: Unauthorized schema change

- **WHEN** a user without system management permission attempts to save or
  delete a schema
- **THEN** the request is denied without changing stored schemas

### Requirement: Schema validation

The system SHALL validate schema identifiers, identity fields, attributes,
mapping keys, data types, units, scales, aggregations, target kinds and status
label entries, and SHALL reject an invalid schema without storing it.

#### Scenario: Invalid mapping is rejected

- **WHEN** a schema mapping has an unknown data type, aggregation or target
  kind, or a target key outside the device key scheme
- **THEN** the request fails with a validation error and the schema is not saved

#### Scenario: Conflicting status labels are rejected

- **WHEN** a mapping defines the same status code twice or uses an unknown
  normalized state
- **THEN** the schema is rejected

### Requirement: Device schema matching and application

The system SHALL match a reported device to the most specific schema by kind,
manufacturer and model or alias, preferring user schemas and exact matches.
During ingestion, mapped source keys SHALL register under their canonical
target key with the mapping's typing and display name, and mapped status codes
SHALL derive the normalized state when it is missing.

#### Scenario: Custom source key is mapped to a canonical channel

- **WHEN** a device matched to a schema reports `inv.{serial}.x.pac` and the
  schema maps it to `inv.{serial}.ac.power`
- **THEN** the value is stored on the canonical AC power channel with the
  mapping's unit, scale and aggregation

#### Scenario: Status code derives normalized state

- **WHEN** a matched device reports status code `307` mapped to state `running`
  and does not report a state value
- **THEN** the device's state channel receives the `running` state value

### Requirement: Automatic assignment of mapped channels

Pristine channels declared by a matched schema SHALL be assigned automatically
to the device and its trackers, creating equipment from an open discovery
proposal when needed. Channels not declared by a schema SHALL remain
unassigned for manual assignment.

#### Scenario: Standard channels are assigned automatically

- **WHEN** a discovered device matches an inverter schema and reports mapped AC
  and MPPT channels
- **THEN** the inverter and its trackers are created if needed and the mapped
  channels are bound to them

#### Scenario: Special channel stays manual

- **WHEN** a matched device reports a channel not declared by its schema
- **THEN** that channel remains unassigned

#### Scenario: Owner override is preserved

- **WHEN** a user already changed a channel's binding or retired it
- **THEN** automatic assignment does not overwrite that decision
