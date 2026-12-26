import {
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SelectInput } from "../../components/SelectInput";
import { StatsGrid } from "../../components/StatsGrid";
import { ViewerPanel } from "../../components/ViewerPanel";
import { SeasonChart } from "../charts/SeasonChart";
import {
  SEASONS,
  SEASON_YEARS,
  seasonMonthStats,
  seasonSummary,
  seasonValue,
  seasonalStats,
  type FleetPlant,
  type FleetScenario,
  type SeasonMode,
} from "../fleet";
import { NOW, de } from "../time";

const MONTH_NAMES = Array.from({ length: 12 }, (_, index) =>
  new Date(2026, index, 1, 12).toLocaleDateString("de-DE", { month: "long" }),
);

/** Seasonal yield comparison with modes, chart and year table. */
export function SeasonalPage({
  plants,
  scenario,
}: {
  plants: FleetPlant[];
  scenario: FleetScenario;
}) {
  const [plantId, setPlantId] = useState("gehann");
  const [yearSelection, setYearSelection] = useState("all");
  const [mode, setMode] = useState<SeasonMode>("average");
  const plant = plants.find((item) => item.id === plantId) ?? plants[0];
  const years =
    yearSelection === "all" ? SEASON_YEARS : [Number(yearSelection)];
  const months = plant
    ? seasonMonthStats(plant, years, scenario)
    : [];
  const summary = seasonSummary(months);
  const groups = seasonalStats(months);
  const empty = summary.days === 0;
  const best = groups.reduce(
    (bestSeason, season) =>
      season.days &&
      (bestSeason.days === 0 ||
        season.energy / season.days > bestSeason.energy / bestSeason.days)
        ? season
        : bestSeason,
    groups[0] ?? {
      key: "winter",
      name: "—",
      months: [],
      caption: "",
      color: "var(--primary)",
      icon: "",
      energy: 0,
      days: 0,
      expected: 0,
    },
  );
  const peakMonth = months.reduce(
    (bestMonth, month) =>
      month.days &&
      (bestMonth.days === 0 ||
        month.energy / month.days > bestMonth.energy / bestMonth.days)
        ? month
        : bestMonth,
    months[0] ?? { month: 0, energy: 0, days: 0, expected: 0 },
  );
  const max = Math.max(...groups.map((season) => seasonValue(season, mode) ?? 0), 0);
  const formatValue = (value: number | null) =>
    value === null ? "—" : de(value, mode === "average" ? 2 : 1);
  const totalText =
    summary.energy >= 1000
      ? `${de(summary.energy / 1000, 2)} MWh`
      : `${de(summary.energy, 1)} kWh`;

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        badge={<Badge variant="outline">Interaktive Demo</Badge>}
        description="Wie sich der PV-Ertrag im Jahresverlauf verändert."
        title="Jahreszeiten"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex items-center gap-2 text-xs">
            Anlage
            <SelectInput
              className="h-8 w-auto"
              onChange={(event) => {
                setPlantId(event.target.value);
              }}
              value={plantId}
            >
              {plants.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="flex items-center gap-2 text-xs">
            Zeitraum
            <SelectInput
              className="h-8 w-auto"
              onChange={(event) => {
                setYearSelection(event.target.value);
              }}
              value={yearSelection}
            >
              <option value="all">Alle Jahre (2022–2026)</option>
              {SEASON_YEARS.map((year) => (
                <option key={year} value={year}>
                  {year} {year === NOW.getFullYear() ? "(laufend)" : ""}
                </option>
              ))}
            </SelectInput>
          </label>
        </div>
        <span className="text-xs text-muted-foreground">
          {empty
            ? "Keine erfassten Messtage"
            : `${summary.days.toLocaleString("de-DE")} von ${summary.expected.toLocaleString("de-DE")} Tagen erfasst · Beispieldaten`}
        </span>
      </div>
      {empty ? (
        <ViewerPanel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <div className="text-4xl" aria-hidden="true">
              ☀️
            </div>
            <h2 className="text-base font-semibold">
              Keine Ertragsdaten verfügbar
            </h2>
            <p className="max-w-lg text-sm text-muted-foreground">
              Für diese Anlage liegen in der Demo keine Tageserträge vor. Wähle
              eine andere Anlage, um die saisonale Erzeugung zu vergleichen.
            </p>
            <Button
              onClick={() => {
                setPlantId("gehann");
              }}
              type="button"
            >
              PV Gehann auswählen
            </Button>
          </div>
        </ViewerPanel>
      ) : (
        <>
          <ViewerPanel
            actions={
              <SegmentedControl
                ariaLabel="Ertragsdarstellung"
                onValueChange={setMode}
                options={[
                  { value: "average", label: "Ø pro Messtag" },
                  { value: "total", label: "Gesamtertrag" },
                ]}
                value={mode}
              />
            }
            description={
              years.length === 1
                ? `${String(years[0])} · meteorologische Jahreszeiten`
                : "2022–2026 · meteorologische Jahreszeiten"
            }
            title="Saisonale Erzeugung"
          >
            <div className="flex flex-col gap-4">
              <StatsGrid
                items={[
                  {
                    label: "Gesamtertrag",
                    value: totalText,
                    detail: `${summary.days.toLocaleString("de-DE")} Messtage`,
                    accent: true,
                  },
                  {
                    label: "Ø pro Messtag",
                    value: de(summary.energy / Math.max(summary.days, 1), 2),
                    unit: "kWh",
                    detail: "Über den gewählten Zeitraum",
                  },
                  {
                    label: "Ertragreichste Jahreszeit",
                    value: best.name,
                    detail: best.days
                      ? `${de(best.energy / best.days, 2)} kWh pro Messtag`
                      : "—",
                  },
                  {
                    label: "Ertragreichster Monat",
                    value: MONTH_NAMES[peakMonth.month] ?? "—",
                    detail: peakMonth.days
                      ? `${de(peakMonth.energy / peakMonth.days, 2)} kWh pro Messtag`
                      : "—",
                  },
                ]}
              />
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {groups.map((season) => {
                  const value = seasonValue(season, mode);
                  return (
                    <div
                      className="flex flex-col gap-2 rounded-lg border border-border border-t-4 p-3"
                      key={season.key}
                      style={{ borderTopColor: season.color }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-sm">{season.name}</strong>
                        <span aria-hidden="true">{season.icon}</span>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {season.caption}
                      </span>
                      <div className="text-xl font-bold tabular-nums">
                        {formatValue(value)}{" "}
                        <small className="text-xs font-normal text-muted-foreground">
                          {mode === "average" ? "kWh/Tag" : "kWh"}
                        </small>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <i
                          className="block h-full rounded-full"
                          style={{
                            background: season.color,
                            width: `${String(max ? (100 * (value ?? 0)) / max : 0)}%`,
                          }}
                        />
                      </div>
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>{String(season.days)} Messtage</span>
                        <strong>
                          {season.days
                            ? mode === "average"
                              ? `Σ ${de(season.energy, 1)} kWh`
                              : `Ø ${de(season.energy / season.days, 2)} kWh/Tag`
                            : "—"}
                        </strong>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </ViewerPanel>

          <ViewerPanel
            description={
              years.length === 1
                ? `Kalenderjahr ${String(years[0])}`
                : "Zusammengefasst über alle verfügbaren Jahre"
            }
            title={
              mode === "average"
                ? "Durchschnittlicher Tagesertrag je Monat"
                : "Gesamtertrag je Monat"
            }
          >
            <div className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
              {SEASONS.map((season) => (
                <span className="inline-flex items-center gap-1.5" key={season.key}>
                  <i
                    className="inline-block size-2.5 rounded-sm"
                    style={{ background: season.color }}
                  />
                  {season.name}
                </span>
              ))}
            </div>
            <SeasonChart mode={mode} months={months} />
            <p className="mt-1 text-xs text-muted-foreground">
              {mode === "average"
                ? "Die Balkenhöhe berücksichtigt die Zahl der erfassten Messtage."
                : "Bei der Summe beeinflussen unterschiedliche Messzeiträume die Balkenhöhe."}
            </p>
          </ViewerPanel>

          <ViewerPanel
            description={
              mode === "average"
                ? "Durchschnittlicher Tagesertrag (kWh) je Jahreszeit"
                : "Gesamtertrag (kWh) je Jahreszeit"
            }
            flush
            title="Jahresvergleich"
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Jahr</TableHead>
                  {SEASONS.map((season) => (
                    <TableHead key={season.key}>
                      {season.name}
                    </TableHead>
                  ))}
                  <TableHead>{mode === "average" ? "Ø pro Messtag" : "Gesamt"}</TableHead>
                  <TableHead>Messtage</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {SEASON_YEARS.map((year) => {
                  const yearMonths = plant
                    ? seasonMonthStats(plant, [year], scenario)
                    : [];
                  const yearGroups = seasonalStats(yearMonths);
                  const yearSummary = seasonSummary(yearMonths);
                  const yearMax = Math.max(
                    ...yearGroups.map((season) => seasonValue(season, mode) ?? 0),
                    0,
                  );
                  return (
                    <TableRow key={year}>
                      <TableCell>
                        <Button
                          onClick={() => {
                            setYearSelection(String(year));
                          }}
                          size="sm"
                          variant="outline"
                        >
                          {year}
                          {year === NOW.getFullYear() ? " (laufend)" : ""}
                        </Button>
                      </TableCell>
                      {yearGroups.map((season) => {
                        const value = seasonValue(season, mode);
                        return (
                          <TableCell
                            className={
                              value !== null && value === yearMax
                                ? "font-semibold"
                                : undefined
                            }
                            key={season.key}
                            title={`${formatValue(value)} ${mode === "average" ? "kWh pro Messtag" : "kWh"} · ${String(season.days)} Messtage`}
                          >
                            {formatValue(value)}
                          </TableCell>
                        );
                      })}
                      <TableCell>
                        <strong>{formatValue(seasonValue(yearSummary, mode))}</strong>
                      </TableCell>
                      <TableCell>
                        {String(yearSummary.days)}/{String(yearSummary.expected)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </ViewerPanel>

          <details className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
            <summary className="cursor-pointer font-semibold">
              Wie werden die Jahreszeiten berechnet?
            </summary>
            <p className="mt-2 text-xs text-muted-foreground">
              Meteorologische Jahreszeiten: Winter (Dezember–Februar), Frühling
              (März–Mai), Sommer (Juni–August), Herbst (September–November).
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Durchschnitt = Summe der erfassten Tageserträge geteilt durch die
              Anzahl der Messtage. Fehlende Tage fließen nicht als Nullerträge
              ein. Das laufende Jahr endet in der Demo am 19. Dezember 2026.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
