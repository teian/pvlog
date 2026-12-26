# Spec Delta

## ADDED Requirements

### Requirement: Uniform page frame

Every authenticated page SHALL begin with one page header that holds its only top-level heading, a short description and the page's main actions, and SHALL use the same spacing between its panels. No two navigation destinations SHALL share a title.

#### Scenario: Overview and systems list

- **WHEN** a user opens the overview and then the systems list
- **THEN** the pages are titled differently and each title matches its navigation entry's subject

#### Scenario: Page is opened on a phone

- **WHEN** any page is opened at a width of 390 pixels
- **THEN** the page itself does not scroll sideways; only wide tables scroll within their panel

#### Scenario: Section navigation

- **WHEN** a user opens the system settings or the administration
- **THEN** both present their sections in the same kind of navigation and mark the open section the same way, and no section list appears twice

### Requirement: Uniform value presentation

The web application SHALL format numbers, percentages and units by the selected language, SHALL show a missing value as a dash rather than as zero, and SHALL show times of a system in that system's timezone.

#### Scenario: German percentage

- **WHEN** a coverage of 99.4 percent is shown in German
- **THEN** it reads "99,4 %"

#### Scenario: Capacity is unknown

- **WHEN** a system has neither a declared nor a derived capacity
- **THEN** its capacity is shown as a dash and not as "0 kWp"

#### Scenario: Browser and system are in different timezones

- **WHEN** a user in another timezone reads the last reception or a weather hour of a system
- **THEN** the time is given in the system's timezone

#### Scenario: Exactly one item

- **WHEN** a system has one inverter and one string
- **THEN** both counts use the singular form

### Requirement: Long-term statistics view

The statistics page SHALL let a user choose one calendar year or all years and SHALL show generation, consumption, peak power and day coverage of that period, a chart, a table with a totals row, and a comparison of all years that opens a year when selected.

#### Scenario: Current year is opened

- **WHEN** a user opens the statistics of a system with readings in the current year
- **THEN** the current year is selected, marked as running, and its months are listed with a totals row

#### Scenario: All years are selected

- **WHEN** a user selects all years
- **THEN** chart and table show one entry per year, and selecting a year in the table opens it

#### Scenario: Prior year is compared

- **WHEN** a user turns on the comparison for the current year
- **THEN** generation is compared with the same months of the prior year, and the running month counts only up to the same day

#### Scenario: Statistics are exported

- **WHEN** a user exports the shown period as CSV
- **THEN** the file holds readable periods, localized decimal numbers and the same rows as the table

### Requirement: Seasonal comparison view

The seasons page SHALL let a user choose one calendar year or all years and switch between the average per measured day and the total, and SHALL show key figures, one card per meteorological season, a value per month and a table of all years.

#### Scenario: Average is shown

- **WHEN** the average is selected and a season has measured days
- **THEN** its value is the season's energy divided by its measured days, and days without a value do not count as zero

#### Scenario: Season without readings

- **WHEN** the chosen year has no measured day in a season
- **THEN** that season shows a dash and is not considered for the best season

### Requirement: Weather outlook view

The weather page SHALL show for each forecast day of the system's timezone its condition, highest and lowest temperature, cloud cover and expected yield, SHALL state when and by whom the forecast was issued, and SHALL offer the hours of the chosen day as charts and as a table.

#### Scenario: Cloudy and sunny days

- **WHEN** two forecast days have clearly different daytime cloud cover
- **THEN** their cards show different conditions in both text and icon

#### Scenario: No forecast exists

- **WHEN** no forecast was read for the chosen system
- **THEN** the page explains this and links an authorized user to the system's location settings

### Requirement: Systems list view

The systems page SHALL list each system with location, capacity, equipment counts, data sources, last reception and status, SHALL offer its plant data and settings, and SHALL support search, a status filter, sorting and resetting them. Systems that need attention SHALL be listed with the reason.

#### Scenario: Filter leaves some systems

- **WHEN** a user searches or filters the list
- **THEN** the list states how many of all systems it shows and offers to reset the filters

#### Scenario: System without a data source

- **WHEN** an active system has no data source
- **THEN** it is listed as needing attention with the hint to connect one and a link to its data sources

#### Scenario: User may not manage systems

- **WHEN** a user without system management permission opens the list
- **THEN** no action to add a system is offered

### Requirement: Fleet status reflects active systems

The overview SHALL count and chart active systems only and SHALL state how many of them deliver outdated data or none. An archived system SHALL be shown as archived wherever a system status is shown.

#### Scenario: One system is archived

- **WHEN** an account has one archived and three active systems
- **THEN** the overview counts three systems and does not report the archived one as lacking data

#### Scenario: Readings were imported late

- **WHEN** a system's latest reading was measured two days ago but received today
- **THEN** the overview shows the time of the reading as last data and labels the system as outdated

### Requirement: Restricted administration sections

An administration section whose settings the session may not read SHALL state that the role does not allow it, and SHALL NOT present an empty panel or an action that would be refused.

#### Scenario: Account owner opens instance settings

- **WHEN** a user without instance administration opens the weather feed, e-mail or backup settings
- **THEN** each panel states that the current role does not allow viewing it

### Requirement: Leaving the guided setup

The guided setup SHALL offer a way back to the systems list at every step without creating or deleting anything.

#### Scenario: User cancels before a system exists

- **WHEN** a user cancels at the first step
- **THEN** no system is created and the systems list opens

### Requirement: Language selection in the account

The account page SHALL let a user choose German or English, SHALL apply the choice at once and SHALL keep it on this device.

#### Scenario: User switches to English

- **WHEN** a user selects English on the account page
- **THEN** the interface switches without a reload and stays English after one

### Requirement: Identifiable data quality findings

The data quality view SHALL name the data source or device of each finding instead of its identifier and SHALL divide long lists into pages.

#### Scenario: Many findings in one period

- **WHEN** a period contains more findings than one page holds
- **THEN** the view shows the first page, the total and controls for the other pages

## MODIFIED Requirements

### Requirement: Per-system settings area

The web application SHALL provide for each system one settings area with the sections general, data sources, equipment, measurement channels, device schemas, tariffs and sharing, each addressable by its own URL. Every system-specific setting SHALL be editable in exactly one of these sections and nowhere else.

#### Scenario: User edits a system

- **WHEN** a user with system management permission opens a system's settings
- **THEN** all seven sections are reachable and the general section edits name, description, location, timezone, status interval, commissioning date and declared capacity

#### Scenario: User without management permission opens settings

- **WHEN** a user who may only read a system opens its settings
- **THEN** the sections are shown read-only without edit, create or delete actions

#### Scenario: Equipment is edited from administration

- **WHEN** a user opens the instance administration
- **THEN** it contains no system equipment editor and no per-system resource view

### Requirement: Setup checklist and honest data states

The web application SHALL show each system's setup status as a checklist with a link to the place where each open item is completed. It SHALL present a system without any reading as having no data yet and a system whose latest reading is older than three status intervals as stale, and SHALL NOT present either as live or online.

#### Scenario: Dashboard for a system without data

- **WHEN** a user opens the dashboard for a system that has never received a reading
- **THEN** the dashboard shows a no-data state with the recommended next step instead of live indicators and zero values

#### Scenario: Account without systems

- **WHEN** a user without any system opens the dashboard or a report
- **THEN** the view explains that no system exists and offers to add one if the user is permitted to

#### Scenario: Status in lists

- **WHEN** the system list or an equipment card shows a status
- **THEN** the status reflects whether readings are current, stale or absent

#### Scenario: Checklist is complete

- **WHEN** every setup item of a system is done or dismissed by the user
- **THEN** the checklist is no longer shown on the system page

#### Scenario: User works in another tab of the system

- **WHEN** a user opens the inverters, forecast, data quality or settings tab of a system with open setup items
- **THEN** the checklist is not repeated there and remains available on the plant data tab
