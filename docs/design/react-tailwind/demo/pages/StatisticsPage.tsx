import {
  Badge,
  Button,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { SelectInput } from "../../components/SelectInput";
import { StatsGrid } from "../../components/StatsGrid";
import { ViewerPanel } from "../../components/ViewerPanel";
import { StatisticsChart } from "../charts/StatisticsChart";
import {
  SEASON_YEARS,
  statisticsCoverage,
  statisticsMonths,
  statisticsSum,
  statisticsYears,
  type FleetPlant,
  type FleetScenario,
  type YearStatistics,
} from "../fleet";
import { NOW, de } from "../time";

function statisticsEnergy(value: number | null): string {
  if (value === null) return "—";
  return value >= 1000
    ? `${de(value / 1000, 2)} MWh`
    : `${de(value, 1)} kWh`;
}

/** Long-term statistics with plant/year selection, comparison, chart and CSV export. */
export function StatisticsPage({
  plants,
  scenario,
}: {
  plants: FleetPlant[];
  scenario: FleetScenario;
}) {
  const [plantId, setPlantId] = useState("sbf");
  const [selection, setSelection] = useState("2026");
  const [compare, setCompare] = useState(false);
  const plant = plants.find((item) => item.id === plantId) ?? plants[0];
  const all = selection === "all";
  const years: YearStatistics[] = plant ? statisticsYears(plant, scenario) : [];
  const selectedYear = years.find((year) => year.year === Number(selection));
  const rows = all
    ? [...years]
        .reverse()
        .map((year) => ({
          year: year.year,
          month: 0,
          energy: year.energy,
          consumption: year.consumption,
          days: year.days,
          expected: year.expected,
          peak: year.peak,
        }))
    : (selectedYear?.months ?? []);
  const summary = statisticsSum(rows);
  const empty = summary.days === 0;
  let prior = null;
  if (
    plant &&
    !all &&
    Number(selection) > Math.min(...SEASON_YEARS) &&
    compare
  ) {
    const priorYear = Number(selection) - 1;
    const limit =
      Number(selection) === NOW.getFullYear()
        ? new Date(priorYear, NOW.getMonth(), NOW.getDate(), 12)
        : NOW;
    prior = statisticsMonths(plant, priorYear, scenario, NOW, limit);
  }
  const priorTotal = prior ? statisticsSum(prior).energy : null;
  const delta =
    priorTotal && summary.energy !== null
      ? (summary.energy / priorTotal - 1) * 100
      : null;
  const bestYear = years
    .filter(
      (year) =>
        year.year !== NOW.getFullYear() && year.energy !== null,
    )
    .reduce(
      (best, year) =>
        best === null || (year.energy ?? 0) > (best.energy ?? 0) ? year : best,
      null as YearStatistics | null,
    );

  const exportCsv = () => {
    const header = "Zeitraum;Erzeugung (kWh);Verbrauch (kWh);Datenabdeckung (%)";
    const lines = rows.map((row) => {
      const coverage = statisticsCoverage(row);
      return `${all ? String(row.year) : `${String(row.year)}-${String(row.month + 1).padStart(2, "0")}`};${row.energy === null ? "" : de(row.energy, 2)};${row.consumption === null ? "" : de(row.consumption, 2)};${coverage === null ? "" : de(coverage, 1)}`;
    });
    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + [header, ...lines].join("\r\n")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `pvlog-statistik-${plant?.id ?? "anlage"}-${selection}.csv`;
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  };

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        badge={<Badge variant="outline">Interaktive Demo</Badge>}
        description="Erzeugung, Verbrauch und Entwicklung deiner Anlage im Zeitverlauf."
        title="Statistik"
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
              <option value="sbf">Demo SBFspot</option>
              <option value="gehann">PV Gehann</option>
              <option value="live">Demo Live</option>
            </SelectInput>
          </label>
          <label className="flex items-center gap-2 text-xs">
            Zeitraum
            <SelectInput
              className="h-8 w-auto"
              onChange={(event) => {
                setSelection(event.target.value);
              }}
              value={selection}
            >
              <option value="2026">2026 (laufend)</option>
              <option value="all">Alle Jahre (2022–2026)</option>
              {SEASON_YEARS.filter((year) => year !== 2026).map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </SelectInput>
          </label>
        </div>
        <span className="text-xs text-muted-foreground">
          {empty
            ? "Keine erfassten Messtage"
            : `${summary.days.toLocaleString("de-DE")} Messtage · Beispieldaten`}
        </span>
      </div>
      {empty ? (
        <ViewerPanel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <div className="text-4xl" aria-hidden="true">
              ☀️
            </div>
            <h2 className="text-base font-semibold">
              Keine Statistik verfügbar
            </h2>
            <p className="max-w-lg text-sm text-muted-foreground">
              Für diese Beispielanlage liegen noch keine Messwerte vor.
            </p>
            <Button
              onClick={() => {
                setPlantId("sbf");
              }}
              type="button"
            >
              Demo SBFspot auswählen
            </Button>
          </div>
        </ViewerPanel>
      ) : (
        <>
          <ViewerPanel
            actions={
              !all && selection !== String(Math.min(...SEASON_YEARS)) ? (
                <label className="flex items-center gap-2 text-xs">
                  <Switch
                    checked={compare}
                    onCheckedChange={setCompare}
                    size="sm"
                  />
                  Erzeugung mit Vorjahr vergleichen
                </label>
              ) : undefined
            }
            description={
              all
                ? "2022–2026 · alle verfügbaren Jahre"
                : selection === "2026"
                  ? "2026 · Laufendes Jahr bis 19. Dezember"
                  : `Kalenderjahr ${selection}`
            }
            title="Erzeugung und Verbrauch"
          >
            <StatsGrid
              items={[
                {
                  label: "Erzeugte Energie",
                  value: statisticsEnergy(summary.energy),
                  detail:
                    delta === null
                      ? "Im ausgewählten Zeitraum"
                      : `${delta >= 0 ? "+" : ""}${de(delta, 1)} % zum Vorjahreszeitraum`,
                  accent: true,
                },
                {
                  label: "Verbrauchte Energie",
                  value: statisticsEnergy(summary.consumption),
                  detail:
                    summary.consumption === null
                      ? "Keine Verbrauchsmessung"
                      : "Gemessener Verbrauch (Demo)",
                },
                {
                  label: "Spitzenleistung",
                  value:
                    summary.peak === null
                      ? "—"
                      : `${de(summary.peak / 1000, 2)} kW`,
                  detail: "Höchster erfasster Wert (Demo)",
                },
                {
                  label: "Datenabdeckung",
                  value:
                    statisticsCoverage(summary) === null
                      ? "—"
                      : `${de(statisticsCoverage(summary) ?? 0, 1)} %`,
                  detail: `${String(summary.days)} von ${String(summary.expected)} Messtagen`,
                },
              ]}
            />
          </ViewerPanel>

          <ViewerPanel
            description={
              summary.consumption === null
                ? "Für diese Anlage liegen keine Verbrauchsdaten vor."
                : prior
                  ? "Vorjahr: Erzeugung im gleichen Zeitraum"
                  : "Gemessene Beispielwerte in Kilowattstunden"
            }
            title={all ? "Energiebilanz pro Jahr" : "Monatliche Energiebilanz"}
          >
            <div className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block size-2.5 rounded-sm bg-brand" />
                Erzeugung
              </span>
              {summary.consumption !== null ? (
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block size-2.5 rounded-sm bg-primary" />
                  Verbrauch
                </span>
              ) : null}
              {prior ? (
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-0.5 w-3 bg-muted-foreground" />
                  Vorjahr
                </span>
              ) : null}
            </div>
            <StatisticsChart all={all} prior={prior} rows={rows} />
          </ViewerPanel>

          <div
            className={
              all
                ? "grid gap-3"
                : "grid gap-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]"
            }
          >
            <ViewerPanel
              actions={
                <Button onClick={exportCsv} size="sm" variant="outline">
                  <DownloadIcon data-icon="inline-start" />
                  CSV exportieren
                </Button>
              }
              description={
                all
                  ? "Jahressummen ab 2022"
                  : `Monatssummen ${selection}`
              }
              flush
              title={all ? "Jährliche Messwerte" : "Monatliche Messwerte"}
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Zeitraum</TableHead>
                    <TableHead>Erzeugung</TableHead>
                    <TableHead>Verbrauch</TableHead>
                    <TableHead>Abdeckung</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => {
                    const coverage = statisticsCoverage(row);
                    return (
                      <TableRow key={`${String(row.year)}-${String(row.month)}`}>
                        <TableCell>
                          {all ? (
                            <Button
                              onClick={() => {
                                setSelection(String(row.year));
                              }}
                              size="sm"
                              variant="outline"
                            >
                              {String(row.year)}
                              {row.year === NOW.getFullYear() ? " (laufend)" : ""}
                            </Button>
                          ) : (
                            <>
                              {new Date(row.year, row.month, 1).toLocaleDateString(
                                "de-DE",
                                { month: "long" },
                              )}
                              {row.year === NOW.getFullYear() &&
                              row.month === NOW.getMonth() ? (
                                <span className="ml-1 text-xs text-muted-foreground">
                                  (laufend)
                                </span>
                              ) : null}
                            </>
                          )}
                        </TableCell>
                        <TableCell>{statisticsEnergy(row.energy)}</TableCell>
                        <TableCell>{statisticsEnergy(row.consumption)}</TableCell>
                        <TableCell>
                          {coverage === null
                            ? "—"
                            : `${de(coverage, 1)} %`}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <tfoot className="border-t bg-muted/50 font-medium">
                  <TableRow>
                    <TableCell>
                      <strong>Gesamt</strong>
                    </TableCell>
                    <TableCell>
                      <strong>{statisticsEnergy(summary.energy)}</strong>
                    </TableCell>
                    <TableCell>
                      <strong>{statisticsEnergy(summary.consumption)}</strong>
                    </TableCell>
                    <TableCell>
                      <strong>
                        {statisticsCoverage(summary) === null
                          ? "—"
                          : `${de(statisticsCoverage(summary) ?? 0, 1)} %`}
                      </strong>
                    </TableCell>
                  </TableRow>
                </tfoot>
              </Table>
            </ViewerPanel>

            {!all ? (
              <ViewerPanel
                description="Erzeugte Energie je Kalenderjahr"
                title="Jahresvergleich"
              >
                <div className="flex flex-col gap-2">
                  {years.map((row) => {
                    const max = Math.max(
                      ...years.map((year) => year.energy ?? 0),
                      1,
                    );
                    return (
                      <button
                        aria-pressed={selection === String(row.year)}
                        className={
                          selection === String(row.year)
                            ? "grid grid-cols-[3.5rem_minmax(0,1fr)_5rem] items-center gap-2 rounded-md bg-accent/60 px-2 py-1.5 text-left text-xs"
                            : "grid grid-cols-[3.5rem_minmax(0,1fr)_5rem] items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/50"
                        }
                        key={row.year}
                        onClick={() => {
                          setSelection(String(row.year));
                        }}
                        type="button"
                      >
                        <span className="font-medium">
                          {row.year}
                          {row.year === NOW.getFullYear() ? " *" : ""}
                        </span>
                        <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <i
                            className="block h-full rounded-full bg-primary"
                            style={{
                              width: `${String(((row.energy ?? 0) / max) * 100)}%`,
                            }}
                          />
                        </span>
                        <strong className="text-right">
                          {statisticsEnergy(row.energy)}
                        </strong>
                      </button>
                    );
                  })}
                  <p className="text-xs text-muted-foreground">
                    * Laufendes Jahr
                  </p>
                </div>
                {bestYear ? (
                  <div className="mt-3 flex flex-col gap-1 rounded-md bg-muted/40 px-3 py-2">
                    <span className="text-xs text-muted-foreground">
                      Ertragreichstes abgeschlossenes Jahr
                    </span>
                    <strong className="text-lg">{String(bestYear.year)}</strong>
                    <span className="text-xs text-muted-foreground">
                      {statisticsEnergy(bestYear.energy)} erzeugte Energie
                    </span>
                  </div>
                ) : null}
              </ViewerPanel>
            ) : null}
          </div>

          <details className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
            <summary className="cursor-pointer font-semibold">
              Über die Statistik
            </summary>
            <p className="mt-2 text-xs text-muted-foreground">
              Die Demo verwendet die historischen Beispielerträge der Anlagen.
              Verbrauch ist bei Demo SBFspot hinterlegt. Die Datenabdeckung gibt
              den Anteil der Messtage im jeweiligen Zeitraum an. Fehlende Werte
              werden als „—“ angezeigt und nicht als Nullwerte gewertet.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Das laufende Jahr und der laufende Monat enthalten Daten bis zum
              letzten verfügbaren Messtag. Der Vorjahresvergleich berücksichtigt
              für den laufenden Monat nur denselben Zeitraum.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
