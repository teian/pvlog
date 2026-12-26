# Spec Delta

## ADDED Requirements

### Requirement: Optional PV string configuration

A PV string configuration SHALL allow each of module manufacturer, module model, module catalog snapshot, module peak power, module count, orientation, tilt, temperature coefficient and shading entries to be absent or present independently. The server SHALL derive string capacity only when module count and peak power per module are both present, and SHALL report capacity as unknown otherwise without storing placeholder values.

#### Scenario: String with name only is saved

- **WHEN** an owner saves a string with a name and effective date and no module or orientation data
- **THEN** the string is stored, its capacity is unknown, and forecast readiness reports the missing forecast inputs

#### Scenario: Partial module data is saved

- **WHEN** an owner saves a string with a module model and module count but no peak power per module
- **THEN** the string is stored, its capacity remains unknown, and no placeholder peak power is stored

#### Scenario: Complete module data derives capacity

- **WHEN** an owner saves a string with 8 modules at 420 W per module, orientation and tilt
- **THEN** the server reports a derived capacity of 3360 W and the saved string values

#### Scenario: Empty orientation and shading

- **WHEN** an owner saves a string without orientation, tilt or shading entries
- **THEN** the absent values are returned as missing and the string remains valid for telemetry

### Requirement: Tracker-to-string configuration

An inverter SHALL expose zero or more MPPT trackers identified by the device's own sparse number. String configuration SHALL be independent of tracker measurement binding: trackers MAY exist without a string configuration, one tracker MAY have several parallel physical string configurations with their own module, orientation, tilt and shading data, and editing or removing string metadata SHALL NOT change which measurement channels belong to the tracker.

#### Scenario: Tracker exists without string

- **WHEN** an inverter reports tracker 1 values and no string configuration is present
- **THEN** the tracker is shown as unconfigured and its measurements remain readable

#### Scenario: Parallel strings share one tracker

- **WHEN** an owner configures two physical strings on MPPT 1 with different orientation and tilt
- **THEN** both string configurations are stored for MPPT 1 and the tracker's measured DC values are not duplicated between them

#### Scenario: String metadata is edited

- **WHEN** an owner changes orientation or shading of a configured string
- **THEN** the tracker's existing measurement channel binding is preserved

#### Scenario: Sparse tracker numbers remain sparse

- **WHEN** an inverter reports trackers 1 and 3
- **THEN** both trackers keep their device numbers and no tracker 2 is created

### Requirement: Meter and battery device records

The system SHALL store meters and batteries as first-class system devices with manufacturer, model, serial reference, effective dates and kind-specific attributes. A meter SHALL have an optional role of grid, consumption, production or submeter; a battery SHALL have an optional capacity; neither SHALL be represented as an inverter or bypass the inverter/string hierarchy for generation equipment.

#### Scenario: Grid meter is registered

- **WHEN** an owner registers a meter with role grid, manufacturer and serial
- **THEN** the meter is stored as a meter device of the system with its role and is not listed as an inverter

#### Scenario: Battery is registered

- **WHEN** an owner registers a battery with serial, model and optional capacity
- **THEN** the battery is stored as a battery device of the system and its capacity remains missing when not given

## MODIFIED Requirements

### Requirement: System aggregate and equipment model

The PV system SHALL be the aggregate root for zero or more inverters, meters, batteries, sensors and other devices. An inverter SHALL own zero or more PV strings and zero or more MPPT trackers. Strings SHALL own optional module metadata, orientation, tilt, temperature coefficient, shading and effective dates. Meter and battery devices SHALL stay attached to the system without bypassing the inverter/string ownership hierarchy for generation equipment.

#### Scenario: System hierarchy is changed

- **WHEN** an owner adds or updates a PV string
- **THEN** the change is validated and persisted through its containing inverter and system aggregate, and a string cannot belong to an inverter from another system

#### Scenario: Connected-array power is submitted

- **WHEN** a client supplies panel count and rated watts per panel for an inverter's connected array
- **THEN** the server derives and returns total array power and rejects contradictory catalog snapshot values without requiring the client to repeat calculated totals

#### Scenario: Inverter is removed from the submitted configuration

- **WHEN** an owner removes an existing inverter in the management interface and saves the system
- **THEN** the inverter and its connected array records are deleted instead of remaining as hidden stale configuration

#### Scenario: Capacity changes over time

- **WHEN** an owner records an additional string with a past or future effective date
- **THEN** statistics and physical validation use the capacity configuration effective for each measurement date

#### Scenario: System has no equipment

- **WHEN** a system without inverters receives telemetry
- **THEN** system-level readings are stored and shown, and views that need strings report equipment as the missing input

#### Scenario: Inverter has no strings

- **WHEN** an owner saves an inverter without any PV string configuration
- **THEN** the inverter is stored and its trackers and measurements remain usable without mandatory string data

#### Scenario: Meter and battery belong to the system

- **WHEN** an owner registers a meter and a battery for a system
- **THEN** both are stored as system devices with their roles and are not required to belong to an inverter

### Requirement: Declared system capacity

The system SHALL store an optional declared capacity per PV system. It SHALL use the declared capacity for display and physical validation while no string has a derivable capacity, SHALL use the sum of derivable string capacities once at least one string has one, and SHALL report the declared value as overridden only when derived capacity exists.

#### Scenario: Capacity without equipment

- **WHEN** a system has a declared capacity and no strings
- **THEN** the system reports that capacity and marks it as declared

#### Scenario: Strings are added later

- **WHEN** strings with complete module composition are added to a system that has a declared capacity
- **THEN** the reported capacity is the sum derived from the strings and the declared value is marked overridden

#### Scenario: Only incomplete strings exist

- **WHEN** a system has a declared capacity and its only effective strings lack module count or peak power
- **THEN** the declared capacity remains the reported capacity and no derived override is reported

### Requirement: Channel binding and aggregation

The system SHALL let an authorized user bind a measurement channel to the system, an inverter, a tracker, a meter, a battery or a string of the same system, and SHALL aggregate bound channels at their target according to their aggregation kind. Rebinding a channel SHALL rebuild the affected aggregates.

#### Scenario: Channel is bound to an inverter

- **WHEN** a user binds a power channel to an inverter
- **THEN** that inverter's aggregates include the channel's values

#### Scenario: Channel is bound to a tracker

- **WHEN** a user binds a DC power channel to a tracker of an inverter
- **THEN** that tracker's aggregates include the channel's values independently of string configuration

#### Scenario: Channel targets foreign equipment

- **WHEN** a binding names an inverter, tracker, meter, battery or string of another system
- **THEN** the system rejects the binding
