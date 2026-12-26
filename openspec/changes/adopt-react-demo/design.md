# Design

## Context

See proposal.md for the motivation. Constraints that shape the approach:

- The demo runs on deterministic sample data. Its views assume values per month
  and year; the API returns monthly statistics from rollups and seasonal totals
  over all years.
- `StatisticsResponse.yearly` and `suppliedDays` exist but the UI ignores them.
  Coverage in basis points counts intervals, so history imported as daily
  summaries shows 0 %.
- Shared primitives (`PageHeader`, `ViewerPanel`, `StatsGrid`, `FieldGrid`,
  `SegmentedControl`, `SelectInput`) are already ported.
- `ReportingPages.tsx` holds four pages behind lint exceptions.
- Two finished changes are uncommitted in the same working tree.

## Goals / Non-Goals

**Goals:**

- Views match the demo in structure and wording where real data exists.
- One place each for number, percentage, energy, date and missing-value output.
- API changes stay additive so that existing clients keep working.

**Non-Goals:**

- Demo-only parts: scenario switch, "interactive demo" badge, sample texts.
- Demo controls without a backend, such as a shared-logger switch, a connector
  table with deletion, or last sign-in times of users.
- Rebuilding the equipment editor as the demo's compact cards. Its catalog,
  forecast and tracker fields have no counterpart in the demo.
- Deleting or changing stored readings.

## Decisions

### Measured days instead of interval coverage

Statistics months gain `measuredDays` and `peakGenerationPowerWatts`; the report
gains `firstMeasuredDate` and `lastMeasuredDate`. The seasonal report gains
`months` with `year`, `month`, `generationEnergyWh` and `measuredDays`, plus the
same two dates. The UI divides measured by expected days, where expected days run
from the first measured date to the end of the period or today. `seasons` and
`coverageBasisPoints` stay.

_Alternative:_ let the UI load all daily summaries. Rejected: about 3,600 rows
for ten years, to show twelve bars.

### Partial prior-year month from the existing endpoint

For the running month the UI reads the prior year's days up to the same day from
`GET /systems/{id}/daily-summaries`. _Alternative:_ a comparison parameter on the
statistics endpoint. Rejected: one more contract for a sum over at most 31 rows.

### Earliest reportable date

Both reports start at 1990-01-01, before which grid-connected systems with
loggers are practically absent. Applied when reading daily values and month
rollups. The smalog importer skips readings with time 0. _Alternative:_ reject
such readings during ingestion. Rejected here: it changes the ingestion contract
and does not help systems that already hold one.

### Suspect mask

The mask becomes the `SUSPECT` flag alone. `DERIVED`, `ESTIMATED` and `CORRECTED`
describe provenance; gaps and counter resets have their own findings.

### Channel names

The placeholder is resolved from the channel key when a channel is registered,
and once more when a stored name still contains it, so existing systems are
corrected without a migration. A name changed by the user has no placeholder and
is left alone.

### Overview fields

`SystemOverviewResponse` gains `locationLabel`, `countryCode`, `trackerCount` and
`dataSourceNames`. Names carry no credential and are visible to anyone who may
read the system. _Alternative:_ one data source request per row. Rejected: N
requests and a stricter permission than the list needs.

### Frontend structure

- `ReportingPages.tsx` is split into `SystemsPage`, `StatisticsPage`,
  `SeasonalPage` and `WeatherPage`; panels move to `features/reporting`.
- Formatting lives in `shared/lib/format` as pure functions that take the
  language and, for times, the timezone.
- Calculations (`statisticsPeriods`, `seasonalPeriods`, `weatherDays`) are pure
  functions with unit tests.
- Settings and administration share `shared/components/SectionNavigation`. The
  unused `AdministrationSidebar` and the shell's `variant` are removed.
- Charts use Recharts through `ChartContainer`, not the demo's SVG charts, for
  consistent tooltips and keyboard access. Generation is `--brand`, consumption
  `--primary` in every chart.

### Checklist only on the plant data tab

The checklist pushed the content of every tab below the fold. The demo has none;
one place keeps the guidance of `system-setup` without the repetition.

## Remaining differences from the demo

Every screen was compared with the demo at 1440 and 390 pixels in light and dark
mode, using an instance with invented data. These differences are deliberate:

- **Overview:** titled "Alle Anlagen" / "All Systems", while the menu entry stays
  "Übersicht" / "Dashboard". One coverage bar for all systems instead of one per
  system, a line with the live state, and a panel with further current readings.
- **Systems list:** "Add system" sits in the page header.
- **Setup:** titled "Anlage einrichten" and showing the steps the API supports.
- **Plant data:** the setup checklist appears while items are open. The yield per
  inverter is calculated from the DC power of its MPPT inputs, and says so.
  Shares therefore refer to the inverters among themselves, not to the AC energy
  of the system.
- **Settings:** the equipment editor keeps its catalog, forecast and tracker
  fields. Data sources are listed with their actions instead of one shared form.
  "Geräteschemata" is an additional section that belongs to `device-schemas`.
- **Administration:** uses the light section navigation of the settings. There is
  no role catalog, no custom role and no explicit role assignment; their
  components exist but are not mounted. The user table has no search, filter,
  creation date or last activity.
- **Frame:** the footer with the time of the last reading and the timezone appears
  on the tabs of a system only. There is no demo badge and no scenario switch.
- **Charts:** Recharts instead of the demo's SVG charts, see above.
- **Colours:** status colours are darker than in the demo so that text reaches a
  contrast of 4.5:1. The sidebar has its own warning colour.
- **Dark mode:** the tokens exist and were checked, but the application offers no
  switch for them.

Three corrections reach beyond this change. The aggregation now counts power
measured at a tracker towards its inverter, which completes "tracker aggregation"
of `unify-device-measurements`; without it the yield per inverter stayed empty for
discovered systems. The aggregation, the series per inverter and string, the range
summaries and the tariffs now work on PostgreSQL as on SQLite; before, PostgreSQL
built no aggregates, and a series of an inverter showed the whole plant. The demo
seed now grants the instance administrator role its permissions.

## Risks / Trade-offs

- [Reading all daily values makes the statistics slower] → `include_supplied_days`
  already reads them; the same result is reused.
- [Peak power of supplied days is not known for every source] → shown as missing,
  never as zero.
- [Expected days are too high for systems with planned downtime] → the
  explanation on the page states how coverage is calculated.
- [Overlap with uncommitted changes in the same files] → a copy of the prior
  state is kept, and no commit mixes the two without the user's decision.
