# Spec Delta

## ADDED Requirements

### Requirement: Generic device value kinds

The ingestion API SHALL accept device values for devices of kind `inverter`, `meter`, `battery` and `sensor`, SHALL store each value on its device, and SHALL reject a value whose shape contradicts the device's declared kind. A device without a declared kind SHALL keep the existing default of `inverter`.

#### Scenario: Meter and battery devices report in one request

- **WHEN** a request declares a meter and a battery device and sends their kind-specific values
- **THEN** the meter and battery values are stored for those devices and no inverter equipment is created for them

#### Scenario: Existing inverter payload remains valid

- **WHEN** a client submits the existing smalog fixture without a new kind-specific member
- **THEN** every value is stored as before and the response reports no rejected item

#### Scenario: Value contradicts the declared kind

- **WHEN** an inverter device reports meter-only consumption energy or a sensor reports MPPT values
- **THEN** the request is rejected with a member-specific rejection naming the item

### Requirement: Meter measurements

The ingestion API SHALL accept on a meter device an optional role (`grid`, `consumption`, `production` or `submeter`), power, current and voltage per AC phase, total power, frequency and today/lifetime import, export, consumption and production energy. The same energy counters MAY be sent on an inverter device; a missing value SHALL stay missing.

#### Scenario: Grid meter reports import and export

- **WHEN** a grid-role meter submits per-phase voltage and current, total power and import and export energy
- **THEN** all values are stored for that meter and the system's grid values reflect the meter

#### Scenario: Consumption meter reports energy

- **WHEN** a consumption-role meter submits power and lifetime consumption energy
- **THEN** the system consumption power and energy reflect that meter

#### Scenario: Meter leaves phases empty

- **WHEN** a meter reports only total power and energy without phase values
- **THEN** the total and energy are stored and the absent phase values are not stored as zero

### Requirement: Standalone battery device measurements

The ingestion API SHALL accept on a battery device state of charge, state of health, voltage, current, power, temperature, capacity, cycle count and charge/discharge energy. Power and current SHALL be positive while the battery charges and negative while it discharges, regardless of the source's vendor convention.

#### Scenario: Battery device reports state and power

- **WHEN** a battery device submits state of charge, state of health, voltage, current, power, temperature and capacity
- **THEN** all values are stored for that battery and contribute to the system battery state

#### Scenario: Battery discharges

- **WHEN** a source reports a discharging battery using a vendor convention where discharge power is positive
- **THEN** the adapter stores negative power and negative current for that battery

#### Scenario: Attached and standalone batteries coexist

- **WHEN** one measurement contains an inverter battery and a separate battery device
- **THEN** both are stored and the system state of charge is the mean of the reporting batteries

### Requirement: Extended MPPT tracker values

The ingestion API SHALL accept per inverter tracker the existing DC power, current and voltage and optional lifetime energy, temperature and operating state. Tracker numbers SHALL remain the device's own sparse numbers, SHALL NOT be renumbered, and tracker values SHALL be accepted whether or not a string configuration exists for the tracker.

#### Scenario: Tracker reports lifetime energy and temperature

- **WHEN** an inverter reports tracker 3 with power, current, voltage, lifetime energy and temperature
- **THEN** all values are stored under tracker 3 and the tracker's aggregates use them

#### Scenario: Tracker has no string configuration

- **WHEN** an inverter reports tracker 1 values but no string is configured over tracker 1
- **THEN** the values are stored and readable for the tracker without requiring a string

#### Scenario: Tracker state is reported

- **WHEN** a tracker reports a normalized operating state such as running or limited
- **THEN** the state is stored for that tracker and shown as missing when absent

### Requirement: Normalized device operating state

The ingestion API SHALL accept a normalized operating state alongside the raw numeric status code of a device, SHALL preserve the raw code unchanged, and SHALL accept an optional vendor text. The normalized state SHALL be one of off, sleeping, starting, running, limited, standby, fault, test or unknown.

#### Scenario: Vendor status code is kept raw

- **WHEN** a Fronius-like source reports state running with raw status code 7
- **THEN** the normalized state and the raw code 7 are both stored for that device

#### Scenario: State is not recognized

- **WHEN** a source reports a state name outside the normalized set
- **THEN** the request is rejected with a member-specific validation problem naming the state

#### Scenario: Raw status code is missing

- **WHEN** a device reports only a normalized state and no raw status code
- **THEN** the state is stored and the raw code remains missing

### Requirement: Generic measurement schema compatibility

Generic device kinds and values SHALL extend ingestion schema version 1 with optional members, SHALL keep all existing members and their meaning, and SHALL continue to reject members the supported schema version does not define. The capabilities response SHALL list the supported schema version.

#### Scenario: Generic contract fixture is accepted

- **WHEN** the published generic multi-vendor fixture is submitted to a test instance
- **THEN** every item is accepted and every supplied value is found on its device, tracker, meter or battery

#### Scenario: Existing fixture is unchanged

- **WHEN** the existing smalog contract fixture is submitted after this change
- **THEN** the contract test finds every fixture value unchanged

#### Scenario: Member is unknown

- **WHEN** a request contains a member the declared schema version does not define
- **THEN** the request is rejected with a field-specific problem naming the member

## MODIFIED Requirements

### Requirement: System values derived from devices

The system SHALL derive system generation power and lifetime and interval energy from inverters, grid import/export and consumption from devices of the matching meter role when present and otherwise from reporting inverters, and battery state from battery devices and attached batteries. An explicitly supplied system value SHALL win; a value no device reported SHALL stay missing; interval energy SHALL NOT be derived across a counter reset or a change in reporting devices.

#### Scenario: One of two inverters is silent

- **WHEN** a measurement contains values for only one of two known inverters
- **THEN** system power is that inverter's power, and no interval energy is derived from the lifetime sum for that measurement

#### Scenario: No phase power reported

- **WHEN** a measurement contains an inverter without any AC phase power
- **THEN** that inverter contributes nothing to system power and system power is missing if no other inverter reported

#### Scenario: Grid meter and inverters both report grid values

- **WHEN** a grid-role meter and an inverter both report grid import and export in the same measurement
- **THEN** system grid values equal the meter's values and are not the sum of both devices

#### Scenario: No grid meter reports

- **WHEN** no grid-role meter reports values and an inverter reports grid import and export
- **THEN** system grid values use the reporting inverter

#### Scenario: Two battery devices report state

- **WHEN** two battery devices report different states of charge
- **THEN** the system battery state is their unweighted mean and both values are stored per device

### Requirement: Device identity

The ingestion operations SHALL accept per device the source identifier, kind, manufacturer, device family identifier, configured name, reported name, model, firmware version, transport and optional rating metadata, SHALL keep the latest reported identity per device, and SHALL update a matched inverter's model and firmware when they change.

#### Scenario: Firmware changes

- **WHEN** a source reports a new firmware version for a serial that matches an inverter
- **THEN** the inverter shows the new firmware version and the change time

#### Scenario: Meter identity is reported

- **WHEN** a source reports a meter with manufacturer, model, serial, firmware and role
- **THEN** the meter identity and role are stored as reported without an inverter being created

#### Scenario: Battery identity is reported

- **WHEN** a source reports a battery with manufacturer, model, serial and capacity
- **THEN** the battery identity is stored as latest identity for that device

#### Scenario: Unknown device kind is reported

- **WHEN** a source reports a device kind outside inverter, meter, battery and sensor
- **THEN** the identity item is rejected and the reason names the kind member
