# Spec Delta

## ADDED Requirements

### Requirement: Device schema settings workspace

The system settings workspace SHALL include a device-schema section where an
authorized user can browse system and user schemas by kind and search text,
inspect identity, attributes, channel mappings and status labels, create or
override a schema, and delete a user schema.

#### Scenario: User browses system schemas

- **WHEN** a user opens the device-schema section
- **THEN** the section lists bundled and custom schemas with their kind,
  manufacturer, model, source and mapping count

#### Scenario: User creates a schema

- **WHEN** a user fills in model identity, attributes and at least one channel
  mapping and saves
- **THEN** the new user schema appears in the list with its mappings

#### Scenario: User deletes an override

- **WHEN** a user deletes a user schema that overrides a bundled one
- **THEN** the bundled schema is shown again

#### Scenario: Read-only user

- **WHEN** a user lacks system management permission
- **THEN** schemas are viewable but create, edit and delete controls are disabled
