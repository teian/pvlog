# Spec Delta

## ADDED Requirements

### Requirement: Generic device and optional string configuration interface

The system settings equipment section SHALL present inverters, meters and batteries by device kind and SHALL let users configure PV strings over trackers with optional module manufacturer, model, module count, module peak power, orientation, tilt, temperature coefficient, shading and effective dates. Fields left empty SHALL be shown as missing rather than placeholder values, and saving SHALL NOT require module count or module peak power.

#### Scenario: User saves partial string configuration

- **WHEN** a user enters orientation, tilt and shading for a string and leaves module count and peak power empty
- **THEN** the string is saved and the view shows its module data as missing and incomplete for forecasts

#### Scenario: Inverter tracker has no string configuration

- **WHEN** a user opens an inverter that has a tracker but no configured string
- **THEN** the tracker is listed with an optional string configuration action and its measured values remain visible

#### Scenario: Meter is configured as a device

- **WHEN** a meter discovery proposal is adopted or a meter already exists
- **THEN** the equipment section lists it as a meter with its role and lets the user edit its identity without showing it as an inverter

#### Scenario: Battery is configured as a device

- **WHEN** a battery discovery proposal is adopted or a battery already exists
- **THEN** the equipment section lists it as a battery with optional capacity and its identity fields

## MODIFIED Requirements

### Requirement: Measurement channel interface

The measurement channels section SHALL list every channel of the system with its key, unit, last value, last value time and binding, SHALL highlight unassigned channels, and SHALL let an authorized user bind a channel to the system, an inverter, a tracker, a meter, a battery or a string, rename it, or retire it.

#### Scenario: Unassigned channel is bound

- **WHEN** a user binds an unassigned channel to a string and saves
- **THEN** the list shows the channel under that string and the setup status no longer counts it as unassigned

#### Scenario: Discovered equipment is offered

- **WHEN** a discovery proposal exists for the system
- **THEN** the section offers to review, adopt or dismiss the proposed inverter, meter, battery and optional trackers or strings
