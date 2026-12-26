# Spec Delta

## ADDED Requirements

### Requirement: Names of numbered channels

A channel that a device schema registers for a numbered phase or tracker SHALL be named with that number. A placeholder of the schema's name pattern SHALL never appear in a stored or displayed channel name.

#### Scenario: Three-phase inverter reports phase currents

- **WHEN** a device matching a schema with the name pattern "AC phase {phase} current" reports the phases 1 to 3
- **THEN** its channels are named "AC phase 1 current", "AC phase 2 current" and "AC phase 3 current"

#### Scenario: Channel was registered before the correction

- **WHEN** a channel stored with an unresolved placeholder in its name is listed
- **THEN** the name is shown with the number taken from the channel's key
