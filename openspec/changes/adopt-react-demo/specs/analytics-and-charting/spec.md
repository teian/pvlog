# Spec Delta

## ADDED Requirements

### Requirement: Calendar reports state their measured days

Statistics and seasonal reports SHALL state for each month how many local days contributed a value, whether the value was computed from readings or supplied by the source, and SHALL state the first and last measured local date of the system.

#### Scenario: History was imported as daily summaries

- **WHEN** a system's history consists of supplied daily summaries without interval readings
- **THEN** each month reports its measured days, and its coverage by days is not reported as zero

#### Scenario: Seasonal values of one year are requested

- **WHEN** a client reads the seasonal report of a system with several years of history
- **THEN** the report contains energy and measured days for every measured month with its year, so that any year can be evaluated on its own

#### Scenario: Peak power of a month

- **WHEN** at least one day of a month reports a peak power
- **THEN** the month reports the highest of them, and a month without any reports the peak as missing

### Requirement: Reports leave out readings without a valid date

Statistics and seasonal reports SHALL leave out readings and days dated before 1990-01-01, because such a date stems from a device clock that was never set. The stored readings SHALL remain unchanged.

#### Scenario: Device sent a reading with an unset clock

- **WHEN** a system holds a reading dated 1970-01-01 beside its regular history
- **THEN** statistics and seasonal reports contain no month or year for it

## MODIFIED Requirements

### Requirement: Missing and suspect data

The system SHALL identify expected-but-missing intervals, duplicate/conflicting source data, invalid or suspect values, counter resets, and incomplete aggregate coverage without fabricating raw observations.

#### Scenario: Uploader stops reporting

- **WHEN** no accepted observation arrives for expected intervals during the configured active window
- **THEN** the query and web application expose a gap with its start, duration, and quality classification

#### Scenario: Energy was derived from a counter

- **WHEN** an accepted reading carries no quality mark other than that its energy was derived from a lifetime counter
- **THEN** the reading is not reported as suspect
