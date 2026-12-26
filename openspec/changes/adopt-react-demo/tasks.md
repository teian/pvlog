# Tasks

## 1. Backend: correct and extend reports

- [x] 1.1 Limit the suspect mask to the `SUSPECT` flag and verify with a Rust test that a derived reading yields no finding while a suspect one does
- [x] 1.2 Resolve `{phase}` and `{tracker}` in channel names on registration and when listing stored channels; verify with Rust tests for both paths and for a user-given name
- [x] 1.3 Start statistics and seasonal reports at 1990-01-01 and skip readings with time 0 in `scripts/import-smalog.mjs`; verify with a Rust test holding a 1970 reading
- [x] 1.4 Add `measuredDays`, `peakGenerationPowerWatts`, `firstMeasuredDate` and `lastMeasuredDate` to statistics; verify with Rust tests for computed, supplied and mixed months
- [x] 1.5 Add `months` and the measured dates to the seasonal report; verify with a Rust test over two years with a missing day
- [x] 1.6 Add `locationLabel`, `countryCode`, `trackerCount` and `dataSourceNames` to the system overview for SQLite and PostgreSQL; verify with Rust tests
- [x] 1.7 Describe the new members in `openapi/pvlog-v1.yaml`, update fixture and checksum; verify with the OpenAPI checks
- [x] 1.8 Verify the backend with `cargo check` without warnings, Clippy and the affected test suites, including PostgreSQL

## 2. Shared presentation

- [x] 2.1 Add `shared/lib/format` for numbers, percentages, energy, power, capacity and zoned dates; verify with unit tests in both languages
- [x] 2.2 Add `SectionNavigation` and use it in settings and administration; remove `AdministrationSidebar` and the shell variant; verify with component tests
- [x] 2.3 Align header heights and page spacing; verify by measuring all screens

## 3. Reports

- [x] 3.1 Split `ReportingPages.tsx`, replace the system selector by the compact toolbar and add a period selection; verify that the existing reporting tests pass
- [x] 3.2 Build the statistics view with comparison, totals, year comparison and CSV; verify with unit tests of the calculations and a component test
- [x] 3.3 Build the seasonal view; verify with unit tests of the calculations and a component test
- [x] 3.4 Build the weather view; verify with unit tests for day grouping by timezone and condition, and a component test

## 4. Systems, overview and setup

- [x] 4.1 Build the systems list with sources, last reception, actions, filter reset and reasons; verify with a component test
- [x] 4.2 Limit the overview to active systems, show measured instead of received time and state why data is missing; verify with a component test
- [x] 4.3 Give the setup a page header, a way back and a cancel action; verify with a component test
- [x] 4.4 Show the checklist on the plant data tab only; verify with a component test

## 5. Plant tabs, account and administration

- [x] 5.1 Name sources in data quality findings and page the list; verify with a component test
- [x] 5.2 Correct number formats, axis ticks, shares and terms in plant data, inverter and forecast views; verify with unit tests
- [x] 5.3 Fix the overflow of the general settings on phones; verify at 390 pixels
- [x] 5.4 Add the language selection to the account and align its tabs; verify with a component test
- [x] 5.5 Show a reason in restricted administration panels, name rule counts and audit actions, and use one panel style; verify with a component test

## 6. Documentation and integration

- [x] 6.1 Update `docs/agents/frontend-aesthetics.md` and the demo's adoption checklist; verify with the documentation checks
- [x] 6.2 Verify the UI with type check, lint, unit tests, build and browser tests
- [x] 6.3 Compare every screen with the demo again on desktop and phone in light and dark, and record the remaining deliberate differences in `design.md`
