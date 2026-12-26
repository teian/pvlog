# Spec Delta

## ADDED Requirements

### Requirement: Schema-driven channel normalization

Ingestion SHALL apply a matching device schema to the channel keys and typing
of each reported device. A key matching a mapping's source pattern SHALL be
stored under the mapping's canonical target key with its data type, unit,
scale and aggregation; a mapping's display name SHALL name a newly registered
channel.

#### Scenario: Mapped source key becomes canonical channel

- **WHEN** a request reports a device matched to a schema whose mapping maps a
  source key to a canonical device channel
- **THEN** the reading is registered and stored under the canonical channel with
  the mapping's definition

### Requirement: Schema-derived operating state

When a status mapping declares a normalized operating state for a reported code
and the device did not report a state value, ingestion SHALL write the derived
state to the device's state channel.

#### Scenario: Vendor status code yields normalized state

- **WHEN** a matched device reports a mapped status code with a state mapping
  and no state value
- **THEN** the state channel receives the normalized state for that code
