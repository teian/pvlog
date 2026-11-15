# Web Application Specification

## Purpose

TBD - created by archiving change build-self-hosted-pv-platform. Update Purpose after archive.

## Requirements

### Requirement: Guided onboarding

The web application SHALL guide a user through creating a system, connecting a data source and verifying the first reading in one resumable flow in which only the system name is required. It SHALL open this flow automatically for a signed-in user who may manage systems and has none, and SHALL offer the same flow for every additional system.

#### Scenario: First system receives data

- **WHEN** a user completes the system step, creates a data source and the source or a test reading delivers data
- **THEN** the UI confirms ingestion, displays the normalized reading and the data source it arrived through, and links to uploader and troubleshooting documentation

#### Scenario: User without a system signs in

- **WHEN** a user who may manage systems and owns no system signs in
- **THEN** the application opens the guided setup instead of an empty dashboard

#### Scenario: Only the name is entered

- **WHEN** a user enters a system name and continues without any other input
- **THEN** the system is created and the flow proceeds to the data source step

#### Scenario: Uploader configuration is shown

- **WHEN** a user creates a data source in the setup
- **THEN** the UI shows the server URL, the system identifier, the credential and a profile-specific configuration, each with a copy action, and warns that the credential is shown only once

#### Scenario: Setup waits for data

- **WHEN** the verification step is open and no reading has arrived
- **THEN** the UI shows a waiting state that updates without a reload and offers to send a test reading or to finish without data

#### Scenario: Setup is resumed

- **WHEN** a user returns to a system whose setup was interrupted
- **THEN** the system's checklist offers to continue at the next open step

### Requirement: Operational dashboard

The web application SHALL provide system selection, current power/energy status, freshness, daily and lifetime KPIs, recent alerts, data quality, ingestion health, and responsive light/dark layouts.

#### Scenario: Latest data is stale

- **WHEN** the most recent expected reading is older than the configured threshold
- **THEN** the dashboard visibly labels it stale with the last received time and does not imply that old power is live

### Requirement: Interactive historical charts

The web application SHALL provide keyboard-operable range, resolution, series, aggregation, timezone, comparison, zoom, and export controls for generation, consumption, grid, battery, environmental, financial, and extended data.

#### Scenario: User selects a long range

- **WHEN** a user changes a chart from one day to 25 years
- **THEN** the UI requests a bounded point budget, displays the returned resolution and coverage, and remains interactive without loading every raw observation

### Requirement: Data quality and correction workflows

Authorized users SHALL be able to inspect missing/suspect intervals, source conflicts, rejected ingestion, counter resets, and aggregate lag, then submit audited corrections or initiate reprocessing within their permissions.

#### Scenario: User corrects a suspect point

- **WHEN** a manager edits a suspect historical reading and confirms the change
- **THEN** the UI uses optimistic concurrency, displays reconciliation progress, and eventually shows corrected charts and statistics

### Requirement: Administration workflows

The web application SHALL expose authorized management for local users, invitations, password recovery/disablement, roles and permission assignments, linked identities, generic external OIDC/OAuth2 connectors, Google/GitHub/Facebook/X setup presets, sessions, memberships, systems/equipment, credentials, tariffs, channels, alerts, webhooks, imports/exports, jobs, storage health, backups, and instance configuration.

#### Scenario: Non-administrator opens instance settings

- **WHEN** a regular system owner navigates to instance administration
- **THEN** the UI and API deny access without exposing configuration or secret metadata

#### Scenario: Administrator configures external login

- **WHEN** an instance administrator selects a supported preset or generic OIDC/OAuth2 connector and completes its required fields
- **THEN** the UI tests the protocol-neutral configuration, stores secrets only through the backend secret mechanism, and enables login only after validation succeeds

### Requirement: Frontend architecture and runtime boundaries

The frontend SHALL use `src/ui/` itself as the React/Vite source root, with Feature-Sliced Design directories such as `app/`, `pages/`, `widgets/`, `features/`, `entities/`, and `shared/` directly beneath it and no nested `src/ui/src/` directory. It SHALL use strict TypeScript, native `fetch` through TanStack Query, Zod validation at external boundaries, Zustand only for ephemeral UI state, local package/assets, and deployment configuration loaded from `/runtime-config.json`. All frontend test files, fixtures, mocks, and test-support source SHALL live beneath the repository-root `tests/` directory rather than beside production UI code.

#### Scenario: API response violates its schema

- **WHEN** a frontend data boundary receives a response that fails its Zod schema
- **THEN** the feature reports a safe localized error and telemetry signal rather than rendering unchecked data

#### Scenario: Frontend test discovery runs

- **WHEN** the frontend unit, component, or browser test commands execute
- **THEN** they discover test code beneath `tests/ui/` or `tests/e2e/` and no test-only module is required beneath `src/ui/`

#### Scenario: Frontend source layout is validated

- **WHEN** the repository structure check examines the UI
- **THEN** it accepts production modules directly beneath `src/ui/` and rejects creation of a nested `src/ui/src/` source root

### Requirement: Internationalization and accessibility

The web application SHALL ship English and German translations, use localized dates/numbers/units, and conform to WCAG 2.1 AA with semantic landmarks, keyboard access, visible focus, sufficient contrast, reduced motion, accessible names, and non-visual chart alternatives.

#### Scenario: Chart is used without a pointer

- **WHEN** a keyboard or screen-reader user interacts with a chart
- **THEN** the user can select series/range and access an equivalent localized data summary or table without relying only on color or hover

### Requirement: Frontend performance and resilience

The production application SHALL target initial usable load below two seconds on the documented reference client/network, cancel obsolete requests, bound cached/query data, and preserve actionable error/retry states during API or network failures.

#### Scenario: User rapidly changes chart ranges

- **WHEN** several chart requests are superseded by a newer selection
- **THEN** obsolete requests are cancelled or ignored and only the newest selection updates the view

### Requirement: Accessible yield forecast and performance experience

The web application SHALL provide responsive English/German views for forward power and energy forecasts, expected-versus-actual historical generation, forecast realization, and generation performance at supported system and inverter scopes. Charts SHALL have keyboard-accessible data-table and textual-summary alternatives and SHALL expose units, time range, freshness, issue time, uncertainty, coverage, configuration/model version, provenance, and missing/partial/unavailable reasons.

#### Scenario: User reviews tomorrow's forecast

- **WHEN** an authorized user opens a system with a current weather forecast
- **THEN** the interface shows the forecast curve and energy summary with issue time, horizon, uncertainty, provider attribution, and last-update state

#### Scenario: User investigates underperformance

- **WHEN** actual and historical expected generation have sufficient compatible coverage
- **THEN** the interface compares both energy values and labels their ratio as generation performance without calling it inverter efficiency

#### Scenario: Forecast is stale or unavailable

- **WHEN** the latest forecast is stale, partial, or unavailable
- **THEN** the interface shows the relevant state and reason without plotting missing values as zero or hiding existing actual-generation data

#### Scenario: User accesses the data without a chart

- **WHEN** a keyboard or assistive-technology user selects the tabular alternative
- **THEN** the interface exposes the same intervals, values, units, uncertainty, freshness, coverage, and provenance in a logical reading and focus order

### Requirement: Forecast configuration guidance

The web application SHALL let authorized users review forecast-input completeness and manage bounded loss/calibration settings while preserving catalog-prefilled equipment values as editable confirmed snapshots. It SHALL explain which inputs affect nameplate capacity, forecast generation, expected generation, generation performance, and inverter efficiency.

#### Scenario: Configuration is incomplete

- **WHEN** a string lacks required location, orientation, tilt, module, or model input
- **THEN** the interface identifies the exact missing fields, links to the relevant configuration, and leaves ordinary telemetry functions available

#### Scenario: User changes a loss assumption

- **WHEN** an authorized user saves a valid effective-dated loss or calibration setting
- **THEN** the interface confirms the effective boundary, invalidates affected modeled results, and shows recalculation progress without changing actual telemetry

### Requirement: Consolidated account settings

The authenticated web application SHALL provide one `/account` page for personal data, local password changes, and API-key management. It SHALL let the user edit their display name, show their login email as read-only, require and validate current password, new password, and confirmation for password changes, and provide clear success and problem feedback. The former `/account/api-keys` location SHALL redirect to `/account`. The API-key section SHALL only be shown to sessions with credential-management authority.

#### Scenario: User updates their display name

- **WHEN** the user saves a valid changed display name
- **THEN** the page shows the updated value and refreshes the displayed session identity

#### Scenario: Password confirmation does not match

- **WHEN** the user enters different new-password and confirmation values
- **THEN** the page explains the mismatch and does not send a password-change request

#### Scenario: User lacks credential-management authority

- **WHEN** an authenticated user without credential-management authority opens `/account`
- **THEN** personal data and password settings remain available and the API-key controls are not rendered

### Requirement: Complete German and English localization

The authenticated web application SHALL provide German and English values for every user-facing interface element and accessibility label. Locale catalogs SHALL contain the same keys. Navigation and reporting labels and known backend metadata values SHALL be presented in the selected language instead of leaking untranslated English labels or raw enum identifiers. Unknown extensible server values SHALL remain readable through a safe fallback.

#### Scenario: User opens reporting in German

- **WHEN** German is the active language
- **THEN** navigation, reporting headings, lifecycle states, and administration metadata are displayed in German

#### Scenario: User opens the same views in English

- **WHEN** English is the active language
- **THEN** the same elements and accessible names are available in English without missing-key output

#### Scenario: Translation catalogs change

- **WHEN** automated UI checks run
- **THEN** they reject missing DE/EN counterparts and missing statically referenced translation keys

### Requirement: Account API-key management

The authenticated web application SHALL let an account owner create, list, and revoke multiple API keys without exposing a separate account selector. The creation interface SHALL explain each available permission, require at least one permission, make system-changing access visually explicit, and support optional expiry. It SHALL display a newly created key once with a copy action and warning and SHALL never persist that cleartext value in cached query state or redisplay it later.

#### Scenario: Owner creates an upload-only key

- **WHEN** an owner names a key, selects only PV data upload, and confirms creation
- **THEN** the UI displays the new secret once and the resulting list entry identifies only the telemetry-write permission

#### Scenario: Owner creates different keys for different integrations

- **WHEN** an owner creates several keys with different names and permissions
- **THEN** the UI lists each credential independently with its scopes, creation time, optional expiry, and status

#### Scenario: Owner revokes a key

- **WHEN** the owner confirms revocation of a listed key
- **THEN** the UI removes or marks that key revoked, reports success, and does not affect other credentials

#### Scenario: Invalid creation is explained

- **WHEN** the owner omits the name or selects no permissions
- **THEN** the UI prevents submission and identifies the fields that require attention

### Requirement: Per-system settings area

The web application SHALL provide for each system one settings area with the sections general, data sources, equipment, measurement channels, tariffs and sharing, each addressable by its own URL. Every system-specific setting SHALL be editable in exactly one of these sections and nowhere else.

#### Scenario: User edits a system

- **WHEN** a user with system management permission opens a system's settings
- **THEN** all six sections are reachable and the general section edits name, description, location, timezone, status interval, commissioning date and declared capacity

#### Scenario: User without management permission opens settings

- **WHEN** a user who may only read a system opens its settings
- **THEN** the sections are shown read-only without edit, create or delete actions

#### Scenario: Equipment is edited from administration

- **WHEN** a user opens the instance administration
- **THEN** it contains no system equipment editor and no per-system resource view

### Requirement: Data source management interface

The data sources section SHALL list each data source with its profile, connection state and last reading time, and SHALL let an authorized user add, rename, regenerate and delete data sources with confirmation before any action that invalidates a credential.

#### Scenario: Stale source is shown

- **WHEN** a data source has not delivered a reading within three status intervals
- **THEN** the list marks it as stale, shows the time of its last reading, and links to troubleshooting guidance

#### Scenario: Credential is regenerated

- **WHEN** a user confirms regeneration after being told the current credential stops working
- **THEN** the UI shows the new configuration once with copy actions

### Requirement: Measurement channel interface

The measurement channels section SHALL list every channel of the system with its key, unit, last value, last value time and binding, SHALL highlight unassigned channels, and SHALL let an authorized user bind a channel to the system, an inverter or a string, rename it, or retire it.

#### Scenario: Unassigned channel is bound

- **WHEN** a user binds an unassigned channel to a string and saves
- **THEN** the list shows the channel under that string and the setup status no longer counts it as unassigned

#### Scenario: Discovered equipment is offered

- **WHEN** a discovery proposal exists for the system
- **THEN** the section offers to review, adopt or dismiss the proposed inverter and strings

### Requirement: Tariff and sharing interfaces

The tariffs section SHALL let an authorized user create, edit and delete effective-dated import and export tariffs. The sharing section SHALL let an authorized user change the visibility, enable or disable the public link, copy it and rotate it with confirmation.

#### Scenario: Export tariff is added

- **WHEN** a user enters a currency, a price per kilowatt hour and an effective date for an export tariff and saves
- **THEN** the tariff is listed and the setup status reports the tariff item as done

#### Scenario: Public link is rotated

- **WHEN** a user confirms rotation of a public link
- **THEN** the UI shows the new link and states that the previous one no longer works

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

### Requirement: Permission-aware navigation

The web application SHALL render a navigation entry only when the session holds the permission its destination requires, and SHALL name each entry after the view it opens.

#### Scenario: User cannot manage systems

- **WHEN** a user without system management permission views the navigation
- **THEN** no entry leads to a view that would respond with a forbidden page

#### Scenario: Former routes are opened

- **WHEN** a user opens a bookmarked former setup or administration equipment URL
- **THEN** the application redirects to the replacing view

### Requirement: Consistent setup terminology

The German and English user interface SHALL use exactly one term each for a PV system, a data source, an API key, a measurement channel and a notification target, in every label, message and help text.

#### Scenario: Locale files are checked

- **WHEN** the locale contract check runs
- **THEN** it fails if a retired term for one of these concepts appears in any user-facing string

### Requirement: Account API keys for general use

The account API key interface SHALL remain available for keys the user creates manually, SHALL list credentials that belong to data sources as managed entries that name their system and data source, and SHALL allow revoking but not editing managed entries.

#### Scenario: Managed credential is listed

- **WHEN** an account has a data source with an active credential
- **THEN** the API key list shows it with its system and data source name and a link to that data source

#### Scenario: User wants to connect an uploader

- **WHEN** a user opens the API key creation form
- **THEN** the form points to data sources as the way to connect an uploader
