# Proposal

## Why

The React demo in `docs/design/react-tailwind/` defines how PVLog's screens are
meant to look and behave, but only part of it reached `src/ui`: statistics,
seasons, weather, the systems list and the setup flow still differ from it. A
side-by-side check of every screen also found views that contradict each other
or show wrong data, such as every normal reading flagged as suspicious.

## What Changes

- Adopt the remaining demo views with real data:
  - **Statistics**: year selection with an all-years view, prior-year
    comparison, totals row, year comparison and a readable CSV export.
  - **Seasons**: period selection, average/total switch, key figures, season
    cards, monthly chart and year table.
  - **Weather**: day cards with condition, cloud cover and yield, three-day
    total, issue time and a chart for each quantity.
  - **Systems**: data source, last reception, equipment counts, actions, filter
    reset and a reason for each system that needs attention.
  - **Setup**, **account** and **administration**: page header, a way back,
    language selection, section headings and a reason for restricted sections.
- Extend the reporting API additively with measured days, monthly peak power,
  per-month seasonal values, and the location, tracker count and data source
  names of a system overview.
- Fix the inconsistencies found in the screen check:
  - Energy derived from a counter is no longer reported as a suspect reading.
  - Readings without a valid date no longer add a "January 1970" to reports.
  - Channel names no longer show an unresolved `{phase}` or `{tracker}`.
  - Archived systems no longer count as systems without data.
  - Numbers, percentages, plurals, missing values and times follow one format,
    and times use the system's timezone.
  - The general settings no longer overflow on phones.
  - Every page has its own title, one header and the same spacing.
- Show the setup checklist on the plant data tab only instead of on every tab.
- Bring `docs/agents/frontend-aesthetics.md` in line with the adopted layout.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `web-application`: adds the statistics, seasonal, weather, systems list and
  overview views, page frame, value format and restricted-section behaviour;
  changes the settings sections and where the setup checklist appears.
- `analytics-and-charting`: reports state measured days, leave out readings
  without a valid date, and no longer treat derived values as suspect.
- `equipment-catalog`: display names of numbered channels name their phase or
  tracker.

## Impact

- UI: `src/ui/pages`, `src/ui/widgets/{AppShell,FleetOverview}`,
  `src/ui/features/{reporting,systemSetup,accountSettings,administration,dataQuality,systemManagement}`
  and both locale catalogs.
- Backend: `src/crates/{api,pvlog}/src/reporting.rs`,
  `src/crates/pvlog/src/analytics.rs`, channel naming during ingestion, and
  `scripts/import-smalog.mjs`.
- API: additive response members in `openapi/pvlog-v1.yaml`, its generated
  fixture and checksum. No database migration and no new dependency.
- Builds on the uncommitted work of `device-schemas` and
  `unify-device-measurements`, which should be archived first.
