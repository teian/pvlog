# Agent: Frontend Aesthetics

Canonical layout and component conventions of PVLog. They were adopted from the
React demo in [`docs/design/react-tailwind/`](../design/react-tailwind/README.md)
and are implemented in `src/ui`. Apply them when generating or reviewing any
frontend UI. Where this page and a shared component differ, the component wins
and this page needs an update.

## Page frame

- **Shell:** every authenticated page renders inside `AppShell`. The sidebar is
  fixed at `w-56`; the content uses `max-w-[1696px]` and stacks its children
  with `gap-3`. Do not add another outer container or page margin.
- **One header:** a page begins with exactly one `PageHeader`. It holds the only
  `h1`, one short description and the page's main actions. Tabs of a system
  share the header of `SystemLayoutPage`.
- **Titles:** no two navigation destinations share a title. The overview is
  "All Systems" (`Alle Anlagen`), the list is "Systems" (`Anlagen`).
- **Sections:** settings and administration list their sections with
  `SectionNavigation`, beside the content from `md` and above it on phones.
  Panels of a section are separated by `gap-4`.
- **Phones:** at 390 pixels the page itself never scrolls sideways. Only wide
  tables scroll, inside their panel.
- **No modal for settings:** settings and setup stay in the page flow. Dialogs
  are for confirmations, invitations and secrets that are shown once.

## Shared building blocks

Compose pages from these components instead of rebuilding them from `Card`:

| Component           | Use                                                              |
| ------------------- | ---------------------------------------------------------------- |
| `PageHeader`        | Page title, description, badge and actions                       |
| `ViewerPanel`       | Every bordered content panel with title, description and actions |
| `StatsGrid`         | Key figures: two columns on phones, four with dividers from `md` |
| `FieldGrid`         | Form fields: one column, two from `sm`, three or four from `xl`  |
| `SegmentedControl`  | A single choice among few options, such as a period or a mode    |
| `SelectInput`       | Native select styled like `Input`                                |
| `SectionNavigation` | Sections of settings and administration                          |
| `SystemStatusBadge` | Status of a system; shows an archived system as archived         |
| `ChartContainer`    | Every chart, for the same tooltip, legend and keyboard behaviour |

`ViewerPanel` pads its content with `p-4 sm:p-5`. Use `flush` for tables and
lists that reach the border, and give their rows `px-4 sm:px-5` so that they
line up with the panel header.

## Typography

Fonts are **Noto Sans** (UI) and **Noto Serif** (editorial). Full font rules in
[frontend-design-system.md](frontend-design-system.md).

| Class                                                 | Use                                      |
| ----------------------------------------------------- | ---------------------------------------- |
| `text-2xl font-extrabold tracking-tight`              | Page title (`h1`), from `PageHeader`     |
| `text-lg font-bold tracking-tight`                    | Section heading (`h2`) above its panels  |
| `text-base font-semibold`                             | Panel title (`h2`), from `ViewerPanel`   |
| `text-2xl font-bold tabular-nums sm:text-[27px]`      | Key figure, from `StatsGrid`             |
| `text-sm`                                             | Body, table cells, form fields           |
| `text-xs text-muted-foreground`                       | Descriptions, details, secondary lines   |
| `text-[10px] font-semibold uppercase tracking-widest` | Sidebar group labels and compact columns |

- `tabular-nums` for every number that may change or stands in a column.
- `font-mono` for keys, addresses and other code-like strings.
- `truncate` for text in a fixed-width column or the sidebar.

## Values

All output goes through `shared/lib/format`. Do not call `toFixed` or
`toLocaleString` in a component.

- **Missing is not zero:** a missing value is a dash (`MISSING_VALUE`).
- **Units** follow the size of the value: Wh, kWh, MWh or W, kW, MW.
- **Percentages** follow the language: `99,4 %` in German, `99.4%` in English.
- **Times of a system** use the system's timezone, not the browser's.
- **Counts** use plural forms (`_one`, `_other`), also in German.
- **Bare fractions** such as `2 / 5` need words: "2 of 5 active".

## Colour

All colours use semantic tokens. Raw hex or OKLCH values are forbidden outside
`src/ui/index.css`.

- **`primary`** marks interaction: links, buttons, the open section or tab.
- **`brand`** marks energy and the logo. For text use `brand-foreground`.
- **Status** uses the `Badge` variants `success`, `warning`, `fault` and
  `outline`. Always pair the colour with a word.
- **Charts:** measured generation is `--brand`, consumption is `--primary` in
  every chart. Seasons use `--season-*`. A comparison is a dashed line.
- **Contrast:** `text-muted-foreground` reaches 4.5:1 on `bg-background` and
  `bg-card`, but not on `bg-muted`. Use `text-foreground/80` there.

## States of a panel

A panel never stays empty without a word. It shows exactly one of:

- **Loading:** a `Skeleton` in the size of the content.
- **No data yet:** what is missing and where to complete it, with a link if the
  session may do so. Never a live marker or zeros.
- **Not permitted:** that the role does not allow it. Hide actions the server
  would refuse. Administration panels use `AdministrationQueryState`.
- **Failed:** that loading failed. Do not report an outage as a missing
  permission.

## Component recipes

**Underline tabs** (system tabs, account):

- Wrapper: `border-b border-border`, scrolling sideways on phones
- Active: `-mb-px border-b-2 border-primary`
- Inactive: `border-transparent text-muted-foreground hover:text-foreground`
- The open tab carries `aria-current="page"`

**List rows in a flush panel:**

- `border-b px-4 py-3.5 last:border-0 sm:px-5`
- Optional leading icon: `size-8 rounded-md bg-muted text-muted-foreground`
- Name in `text-sm font-semibold`, details below in `text-xs`

**Toggle filter button:** `aria-pressed` is required; active uses
`border-primary bg-primary/10 text-primary`.

**Settings that apply at once**, such as the language, stand apart from the form
with the save button and say that they apply immediately.

## Backgrounds and motion

This is a dense data application: no decorative gradients or patterns, and no
entrance animations on rows, key figures or charts.

- App `bg-background`, panels `bg-card`, strips and table heads `bg-muted/20` or
  `bg-muted/30`, sidebar `bg-sidebar`.
- `transition-colors` on every interactive element.
- Continuous motion only behind `motion-safe:`.
