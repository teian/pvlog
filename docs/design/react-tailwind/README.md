# React / Tailwind demo

Complete React 19 + Tailwind CSS 4 port of `plant-data-viewer.html`. It uses
the website's existing semantic tokens (`src/ui/index.css`) and shadcn
primitives (`@/shared/components`) so the views can move into `src/ui` without
restyling.

## Run

```bash
bun run design:preview      # local preview at http://localhost:5174
bun run design:build        # dist/design-preview
bun run design:typecheck    # strict TypeScript check for this folder
```

The preview hosts the complete demo:

- **Alle Anlagen** – summary KPIs, stacked yield chart, period/scenario/filter
  controls, plant table, detail panel, coverage and ingestion health.
- **PV Gehann** plant view with tabs:
  - **Anlagendaten** – day/week/month/year chart, weather markers and
    comparison, table view, CSV export, inverter breakdown.
  - **Wechselrichter** – MPPT chart/table, AC phases, device information,
    events and navigation to equipment settings.
  - **Prognose** – forecast day cards, expected power band, 30-day
    measured-vs-model chart, hourly table and model settings.
  - **Datenqualität** – summary, day status grid, issue filter and simulated
    correction form.
  - **Einstellungen** – six-section settings workspace shared with Anlagen.
- **Anlagen** – search/filter/sort, summary, attention list, two-step
  **Anlage hinzufügen** wizard (Anlage → Wechselrichter) and the shared
  settings workspace for every system.
- **Jahreszeiten**, **Statistik** und **Wetter** – seasonal comparison,
  long-term statistics with CSV export, and three-day weather forecast with
  charts/tables.
- **Verwaltung** (`/administration?section=<section>`) – interactive demo
  administration with six sections:
  - **Benutzer & Rollen** – user directory with search/filter/status, role
    assignment, invite flow with one-time demo token, deletion, role catalog,
    custom role creation with permission checkboxes, and explicit role
    assignment.
  - **Datenquellen** – weather feed settings, authentication connector table
    with enable/disable/delete and provider presets (Google, GitHub, Facebook,
    X and generic OIDC/OAuth2).
  - **Alarmregeln** – alert rule list with enable switches and create form.
  - **Benachrichtigungen** – SMTP settings, webhook targets with
    activate/deactivate/delete and add form.
  - **Aufbewahrung & Backup** – retention period, backup schedule, manual
    backup action and operational availability.
  - **Systemprotokolle** – audit trail with search and actor/outcome filters;
    local demo actions append new entries.

The data is deterministic sample data; no API, auth or persistence is wired.

## Routes

The demo uses the same path structure as the production router:

| Path                                   | View                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `/`                                    | Alle Anlagen (detail via `?detail=<id>`)                                                   |
| `/systems`                             | Anlagen list                                                                               |
| `/setup`                               | Two-step Anlage hinzufügen wizard                                                          |
| `/statistics`                          | Statistik                                                                                  |
| `/seasonal`                            | Jahreszeiten                                                                               |
| `/weather`                             | Wetter                                                                                     |
| `/account`                             | Konto                                                                                      |
| `/administration`                      | Verwaltung (Benutzer & Rollen)                                                             |
| `/administration?section=<section>`    | `users`, `data-sources`, `alert-rules`, `notifications`, `retention-backup`, `system-logs` |
| `/systems/:systemId`                   | Anlagendaten (or data view for archived/new systems)                                       |
| `/systems/:systemId/inverters`         | Wechselrichter                                                                             |
| `/systems/:systemId/forecast`          | Prognose                                                                                   |
| `/systems/:systemId/data-quality`      | Datenqualität                                                                              |
| `/systems/:systemId/settings`          | Einstellungen (Allgemein)                                                                  |
| `/systems/:systemId/settings/:section` | `general`, `data-sources`, `equipment`, `channels`, `tariffs`, `sharing`                   |

`PreviewApp.tsx` wraps the demo in `BrowserRouter`; deep links and browser
back/forward work in the Vite preview and in the built SPA.

## Structure and target paths

| Handoff file                                                                                | Intended target in `src/ui`                                             | Purpose                                                                    |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `demo/DemoApp.tsx`                                                                          | route composition                                                       | Navigation, state and page switching for the demo.                         |
| `demo/DemoSidebar.tsx`                                                                      | `widgets/AppShell/AppSidebar.tsx`                                       | Demo navigation matching the HTML prototype.                               |
| `demo/components/AdministrationPageContent.tsx`, `demo/components/Administration*Panel.tsx` | `pages/AdministrationPage.tsx` + `features/administration/components/*` | Interactive Verwaltung demo with local state.                              |
| `demo/administration.ts`                                                                    | `features/administration/types/`                                        | Sample administration data and helpers.                                    |
| `demo/pages/OverviewPage.tsx`                                                               | `pages/DashboardPage.tsx`                                               | All-plants overview.                                                       |
| `demo/pages/PlantDataPage.tsx`                                                              | `pages/SystemChartsPage.tsx`                                            | Plant yield view.                                                          |
| `demo/pages/InverterPage.tsx`                                                               | `pages/SystemChartsPage.tsx` / inverter feature                         | Inverter detail.                                                           |
| `demo/pages/ForecastPage.tsx`                                                               | `pages/SystemForecastPage.tsx`                                          | Forecast view.                                                             |
| `demo/pages/QualityPage.tsx`                                                                | `pages/DataQualityPage.tsx`                                             | Data quality view.                                                         |
| `demo/pages/WeatherPage.tsx`                                                                | `pages/WeatherPage.tsx`                                                 | Weather view.                                                              |
| `demo/pages/SeasonalPage.tsx`                                                               | `pages/SeasonalPage.tsx`                                                | Seasonal view.                                                             |
| `demo/pages/StatisticsPage.tsx`                                                             | `pages/StatisticsPage.tsx`                                              | Statistics view.                                                           |
| `demo/pages/SystemsPage.tsx`                                                                | `pages/SystemsPage.tsx`                                                 | Systems list.                                                              |
| `demo/pages/WizardPage.tsx`                                                                 | `features/systemSetup`                                                  | Two-step guided setup.                                                     |
| `demo/SystemSettingsPanel.tsx`                                                              | `pages/SystemSettingsPage.tsx` + sections                               | Six-section settings workspace shared by settings and Anlagen.             |
| `demo/charts/*`                                                                             | `features/charts` / `shared/components/Chart`                           | SVG chart references for the demo data.                                    |
| `demo/time.ts`, `demo/fleet.ts`, `demo/systems.ts`, `demo/state.ts`                         | replace with hooks/API types                                            | Deterministic demo data and helpers.                                       |
| `components/PageHeader.tsx`                                                                 | `shared/components/PageHeader/`                                         | Page title + inline description + actions.                                 |
| `components/ViewerPanel.tsx`                                                                | `shared/components/ViewerPanel/`                                        | Card with toolbar header and content.                                      |
| `components/StatsGrid.tsx`                                                                  | `shared/components/StatsGrid/`                                          | Responsive KPI row.                                                        |
| `components/SegmentedControl.tsx`                                                           | `shared/components/SegmentedControl/`                                   | Built on the shared shadcn `ToggleGroup`.                                  |
| `components/FieldGrid.tsx`                                                                  | `shared/components/FieldGrid/`                                          | Responsive form grid.                                                      |
| `components/SelectInput.tsx`                                                                | `shared/components/SelectInput/`                                        | Native select styled like `Input` (no shadcn Select primitive exists yet). |
| `components/StringConfigEditor.tsx`                                                         | `features/systemManagement/components/`                                 | Optional module/count/orientation/tilt/shading editor.                     |
| `components/TrackerEditor.tsx`                                                              | `features/systemManagement/components/`                                 | MPPT row + optional string configuration.                                  |
| `components/DeviceCard.tsx`                                                                 | `features/systemManagement/components/`                                 | Inverter/meter/battery device card.                                        |
| `components/EquipmentEditor.tsx`                                                            | `features/systemManagement/components/`                                 | Shared equipment editor for setup and settings.                            |
| `components/SettingsLayout.tsx`                                                             | `widgets/SettingsLayout/` or `shared/components/`                       | Settings navigation frame.                                                 |
| `components/WizardStepper.tsx`, `components/WizardShell.tsx`                                | `features/systemSetup/components/`                                      | Two-step setup frame.                                                      |
| `types.ts`, `utils/stringConfig.ts`                                                         | `features/systemManagement/types/` and `utils/`                         | Draft types and formatting/parsing helpers.                                |

## shadcn/ui and token usage

The demo reuses the production primitives directly:

- `Card`, `Button`, `Badge`, `Alert`-free layout panels via `ViewerPanel`;
- `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`;
- `Field`, `FieldLabel`, `FieldGrid`, `Input`, `Label`;
- `Switch` for on/off controls (weather, comparison, shared logger, sharing);
- `ToggleGroup`/`ToggleGroupItem` through `SegmentedControl`;
- `SelectInput` is a small styled wrapper around native `<select>` because the
  repository has no shadcn `Select` primitive yet.

All colours use semantic tokens (`bg-background`, `bg-card`,
`text-muted-foreground`, `border-border`, `bg-primary`, `text-brand`, …); no
raw hex/oklch values or `@apply` are used. Inline SVG chart colours reference
the same CSS variables (`var(--brand)`, `var(--primary)`, …).

## Layout conventions

- **Wide content:** `max-w-[1600px]` for setup/settings and `max-w-[1696px]`
  for the demo shell. The production `AppShell` currently uses
  `max-w-screen-xl`; widen it or let these pages opt into the wide container
  when adopting.
- **Fields:** `FieldGrid` uses 1 column on phones, 2 on small screens and 3
  columns (4 for data sources) from `xl`.
- **Two-step setup:** **Anlage** and **Wechselrichter** only. Data is always
  delivered through the API; historical import is a later settings action.
- **Same equipment editor everywhere:** wizard and settings both render
  `EquipmentEditor`; devices can be inverters, meters, batteries or sensors.
- **Optional string configuration:** module manufacturer/model, count, peak
  power, orientation, tilt and shading are independent and may be empty.
- **No modal dialogs:** settings and setup stay in normal page flow.

## Adoption checklist

Adopted into `src/ui` with the OpenSpec change `adopt-react-demo`. Its
`design.md` lists the differences that remain on purpose.

- [x] Layout primitives (`PageHeader`, `ViewerPanel`, `StatsGrid`,
      `SegmentedControl`, `FieldGrid`, `SelectInput`) live in
      `src/ui/shared/components` with index barrels and tests.
- [x] Equipment components and draft utilities live in
      `src/ui/features/systemManagement` and use TanStack Query hooks and
      Zod-validated API types.
- [x] Production pages replace `demo/pages/*`. System settings are edited in one
      place, the settings tab of a system; the systems list links there.
- [x] All strings are translated in `de.json` and `en.json`.
- [x] Demo state maps to the API: optional module count and power, shading,
      meter roles and device kinds.
- [x] Only semantic tokens are used. Lint, type check, UI tests and build pass.
- [x] Layout conventions are documented in
      [`docs/agents/frontend-aesthetics.md`](../../agents/frontend-aesthetics.md).
