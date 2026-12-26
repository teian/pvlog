# Spec Delta

## MODIFIED Requirements

### Requirement: String module composition and capacity

When a PV string configuration states module composition it SHALL include a positive module count, module manufacturer, module model and peak power per module in watts. The system SHALL derive total string peak power as module count multiplied by per-module peak power and SHALL use the derived value for installed-capacity calculations. A string configuration MAY omit module composition; then no string capacity SHALL be derived and forecast readiness reports it incomplete.

#### Scenario: String is configured manually

- **WHEN** an authorized user configures a string with 18 modules from a stated manufacturer and model at 450 W per module
- **THEN** the system stores the confirmed module composition and returns a total string peak power of 8100 W

#### Scenario: Module catalog entry prefills the string

- **WHEN** a user selects a 450 W module catalog entry during string setup
- **THEN** manufacturer, model, and 450 W per-module power are prefilled while module count remains required and every prefilled value remains editable

#### Scenario: Client submits a contradictory total

- **WHEN** a client submits 18 modules at 450 W per module together with a total other than 8100 W
- **THEN** the server rejects the contradictory total or ignores it and returns the server-derived 8100 W value

#### Scenario: Invalid module count or power is entered

- **WHEN** module count or per-module peak power is zero, negative, outside configured bounds, or their product overflows
- **THEN** the system rejects the string configuration with a field-specific validation error

#### Scenario: Module composition is omitted

- **WHEN** an owner saves a string configuration without module manufacturer, model, count or peak power
- **THEN** the string is accepted, no string capacity is derived, and forecast readiness reports the missing inputs
