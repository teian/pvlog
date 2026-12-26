# Spec Delta

## ADDED Requirements

### Requirement: Profile-scoped status definitions

Each source profile SHALL define the labels for raw device status codes and the mapping to normalized operating states together with its well-known channel keys. The system SHALL label a status value using the profile and vendor of the data source that delivered it, SHALL keep the raw code available, and SHALL return an unknown code unchanged as a number rather than applying another vendor's labels.

#### Scenario: Fronius status code is shown

- **WHEN** a Fronius-profile data source reports raw status code 7 and normalized state running
- **THEN** the UI shows the Fronius label for code 7 and does not show an SMA label for the same number

#### Scenario: smalog labels remain available

- **WHEN** a smalog-profile data source reports SMA status code 307
- **THEN** the UI shows the existing smalog label for 307

#### Scenario: Unknown code is kept raw

- **WHEN** a profile reports a status code it has no label for
- **THEN** the numeric code is shown unchanged

## MODIFIED Requirements

### Requirement: Equipment discovery proposals

When a data source reports device identity or values for a device that matches no known equipment of the system, the system SHALL record a discovery proposal with its kind, serial, manufacturer, model, firmware and observed trackers. An authorized user SHALL adopt the proposal, which creates the device of its kind and binds the related measurement channels without requiring string module data or capacity, or dismiss it.

#### Scenario: Unknown inverter serial is reported

- **WHEN** a source delivers values for an inverter serial that no inverter of the system has
- **THEN** a proposal with the reported serial, name, model, firmware and observed MPPT trackers is listed for that system and no equipment is created

#### Scenario: Proposal is adopted

- **WHEN** a user adopts a proposal for an inverter with two reporting MPPT trackers
- **THEN** an inverter with its tracker bindings is created, tracker channels are bound, and no capacity or module data is required to adopt it

#### Scenario: Meter serial is reported

- **WHEN** a source delivers values for a meter serial that matches no meter of the system
- **THEN** a meter discovery proposal with its reported role and identity is listed for that system and no equipment is created

#### Scenario: Battery serial is reported

- **WHEN** a source delivers values for a battery serial that matches no battery of the system
- **THEN** a battery discovery proposal with its reported identity is listed for that system and no equipment is created

#### Scenario: Tracker never reports power

- **WHEN** a device reports an MPPT tracker whose power has always been zero or missing
- **THEN** that tracker is not included in the proposal

#### Scenario: Tracker numbers are sparse

- **WHEN** a device reports trackers 1 and 5
- **THEN** the proposal contains two trackers that keep the numbers 1 and 5

#### Scenario: Proposal is dismissed

- **WHEN** a user dismisses a proposal
- **THEN** the same device is not proposed again unless the user resets the dismissal
