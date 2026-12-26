import {
  Button,
  Input,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  SunIcon,
} from "lucide-react";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SelectInput } from "../../components/SelectInput";
import { StatsGrid } from "../../components/StatsGrid";
import { ViewerPanel } from "../../components/ViewerPanel";
import { PlantChart } from "../charts/PlantChart";
import type { PlantDataState } from "../state";
import { systemInverters, type DemoSystem } from "../systems";
import { readingTotal } from "../fleet";
import {
  NOW,
  PERIOD_NAMES,
  addDays,
  dateString,
  de,
  longDate,
  readings,
  shortDate,
  shiftPeriod,
  startOf,
  type Period,
} from "../time";

function periodTitle(date: Date, period: Period): { title: string; subtitle: string } {
  const start = startOf(date, period);
  let title = longDate(date);
  let subtitle = date.toLocaleDateString("de-DE", { weekday: "long" });
  if (period === "week") {
    title = `${shortDate(start)} – ${longDate(addDays(start, 6))}`;
    subtitle = "Montag bis Sonntag";
  }
  if (period === "month") {
    title = start.toLocaleDateString("de-DE", {
      month: "long",
      year: "numeric",
    });
    subtitle = "Erzeugte Energie pro Tag";
  }
  if (period === "year") {
    title = String(start.getFullYear());
    subtitle = "Erzeugte Energie pro Monat";
  }
  const isCurrent = start.getTime() === startOf(NOW, period).getTime();
  if (isCurrent) {
    subtitle +=
      period === "day"
        ? " · Letzter Messwert 16:05 Uhr"
        : " · Laufender Zeitraum bis 19. Dezember";
  }
  return { title, subtitle };
}

/** Plant yield page with time range, chart, table, CSV export and inverter breakdown. */
export function PlantDataPage({
  system,
  state,
  onStateChange,
  onOpenInverter,
}: {
  system: DemoSystem;
  state: PlantDataState;
  onStateChange: (next: PlantDataState) => void;
  onOpenInverter: (deviceId: string, date: Date) => void;
}) {
  const inverters = systemInverters(system);
  const activeDevice =
    state.device === "all" ||
    inverters.some((device) => device.id === state.device)
      ? state.device
      : "all";
  const selectedDevice = inverters.find((device) => device.id === activeDevice);
  const factor =
    (activeDevice === "all" ? 1 : Number(selectedDevice?.share ?? 1)) *
    system.ratio;
  const current = readings(state.date, state.period, factor);
  const previous = readings(
    shiftPeriod(state.date, -1, state.period),
    state.period,
    factor,
  );
  const start = startOf(state.date, state.period);
  const isCurrent = start.getTime() === startOf(NOW, state.period).getTime();
  const { title, subtitle } = periodTitle(state.date, state.period);
  const energy = readingTotal(current);
  const prev = readingTotal(previous);
  const delta = prev === 0 ? 0 : (energy / prev - 1) * 100;
  const day = state.period === "day";
  const peak = Math.max(
    ...(day ? current : readings(state.date, "day", factor)).map(
      (row) => row.power ?? 0,
    ),
  );
  const completed = current.filter((row) => row.energy !== null);
  const best = completed.reduce<(typeof completed)[number] | undefined>(
    (bestRow, row) =>
      !bestRow || (row.energy ?? 0) > (bestRow.energy ?? 0) ? row : bestRow,
    undefined,
  );
  const patch = (next: Partial<PlantDataState>) => {
    onStateChange({ ...state, ...next });
  };
  const devices =
    activeDevice === "all"
      ? inverters.map((device) => ({
          id: device.id,
          name: device.name,
          share: Number(device.share ?? 1),
        }))
      : [
          {
            id: activeDevice,
            name: selectedDevice?.name ?? activeDevice,
            share: 1,
          },
        ];
  const legendItems = day
    ? [
        ["Leistung", "W", "bg-primary"],
        ["Energie gesamt", "kWh", "bg-brand"],
      ]
    : [["Erzeugte Energie", "kWh", "bg-primary"]];
  const compareLabel = {
    day: "Mit Vortag vergleichen",
    week: "Mit Vorwoche vergleichen",
    month: "Mit Vormonat vergleichen",
    year: "Mit Vorjahr vergleichen",
  }[state.period];
  const coverage = day
    ? "5-Minuten-Werte · Beispieldaten vollständig"
    : `${state.period === "year" ? "Monatssummen" : "Tagessummen"} · ${String(completed.length)} ${state.period === "year" ? "Monate" : "Tage"} mit Daten`;
  let hint = day
    ? "Leistung links · Aufsummierte Energie rechts"
    : state.period === "year"
      ? "Monat anklicken, um die Tage zu sehen."
      : "Tag anklicken, um den Verlauf zu sehen.";
  if (state.weather) hint += " · Wetter: Beispieldaten";

  const exportCsv = () => {
    const header = day
      ? "Datum;Uhrzeit;Leistung (W);Energie gesamt (kWh)"
      : "Datum;Zeitraum;Erzeugte Energie (kWh)";
    const lines = current.map((row) =>
      day
        ? `${dateString(row.date)};${row.label};${de(row.power ?? 0, 0)};${de(row.cumulative ?? 0, 3)}`
        : `${dateString(row.date)};${row.label};${row.energy === null ? "" : de(row.energy, 3)}`,
    );
    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + [header, ...lines].join("\r\n")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `pvlog-beispieldaten-${state.period}-${dateString(state.date)}.csv`;
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  };

  return (
    <div className="flex flex-col gap-3">
      <ViewerPanel flush>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-md bg-brand/10 text-brand">
              <SunIcon />
            </span>
            <strong className="text-sm font-semibold">Erzeugung</strong>
            <SelectInput
              aria-label="Wechselrichter"
              className="h-8 w-auto max-w-[16rem]"
              onChange={(event) => {
                patch({ device: event.target.value });
              }}
              value={activeDevice}
            >
              <option value="all">Gesamtanlage (alle Wechselrichter)</option>
              {inverters.map((device) => (
                <option key={device.id} value={device.id}>
                  {device.name}
                </option>
              ))}
            </SelectInput>
          </div>
          <SegmentedControl
            ariaLabel="Zeitraum"
            onValueChange={(period) => {
              patch({ period });
            }}
            options={[
              { value: "day", label: "Tag" },
              { value: "week", label: "Woche" },
              { value: "month", label: "Monat" },
              { value: "year", label: "Jahr" },
            ]}
            value={state.period}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-3">
            <Button
              aria-label="Vorheriger Zeitraum"
              disabled={false}
              onClick={() => {
                patch({
                  date: shiftPeriod(state.date, -1, state.period),
                });
              }}
              size="icon-sm"
              variant="outline"
            >
              <ChevronLeftIcon />
            </Button>
            <div aria-live="polite">
              <div className="text-lg font-semibold tracking-tight">{title}</div>
              <div className="text-xs text-muted-foreground">{subtitle}</div>
            </div>
            <Button
              aria-label="Nächster Zeitraum"
              disabled={isCurrent}
              onClick={() => {
                patch({
                  date: shiftPeriod(state.date, 1, state.period),
                });
              }}
              size="icon-sm"
              variant="outline"
            >
              <ChevronRightIcon />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={isCurrent}
              onClick={() => {
                patch({ date: new Date(NOW) });
              }}
              size="sm"
              variant="outline"
            >
              {{ day: "Heute", week: "Diese Woche", month: "Dieser Monat", year: "Dieses Jahr" }[state.period]}
            </Button>
            <label className="relative inline-flex items-center gap-1.5">
              <CalendarIcon className="size-4 text-muted-foreground" />
              <Input
                aria-label="Datum wählen"
                className="h-8 w-auto"
                max={dateString(NOW)}
                onChange={(event) => {
                  patch({ date: new Date(`${event.target.value}T12:00:00`) });
                }}
                type="date"
                value={dateString(state.date)}
              />
            </label>
          </div>
        </div>
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <StatsGrid
            items={[
              {
                label: day ? "Erzeugte Energie" : "Gesamtertrag",
                value: de(energy),
                unit: "kWh",
                detail: isCurrent ? "Bis zum letzten Messwert" : "Im gewählten Zeitraum",
                accent: true,
              },
              ...(day
                ? [
                    {
                      label: "Spitzenleistung",
                      value: de(peak, 0),
                      unit: "W",
                      detail: "Höchster gemessener Wert",
                    },
                    {
                      label: "Durchschnittsleistung",
                      value: de((energy * 1000) / (current.length / 12), 0),
                      unit: "W",
                      detail: "Im angezeigten Messzeitraum",
                    },
                  ]
                : [
                    {
                      label: state.period === "year" ? "Ø pro Monat" : "Ø pro Tag",
                      value: de(energy / Math.max(completed.length, 1)),
                      unit: "kWh",
                      detail: `${String(completed.length)} ${state.period === "year" ? "Monate" : "Tage"} mit Daten`,
                    },
                    {
                      label: state.period === "year" ? "Bester Monat" : "Bester Tag",
                      value: de(best?.energy ?? 0),
                      unit: "kWh",
                      detail: best
                        ? state.period === "year"
                          ? best.date.toLocaleDateString("de-DE", { month: "long" })
                          : longDate(best.date)
                        : "—",
                    },
                  ]),
              {
                label: `Zum ${day ? "Vortag" : state.period === "week" ? "Vorwochenzeitraum" : state.period === "month" ? "Vormonat" : "Vorjahr"}`,
                value: `${delta < 0 ? "−" : "+"}${de(Math.abs(delta), 1)}`,
                unit: "%",
                detail: `${de(prev)} kWh zuvor${isCurrent && !day ? " · Zeitraum noch offen" : ""}`,
                valueClassName: delta < 0 ? "text-destructive" : "text-success",
              },
            ]}
          />
        </div>
        {state.table ? (
          <div className="overflow-x-auto px-4 py-3 sm:px-5">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{day ? "Uhrzeit" : "Zeitraum"}</TableHead>
                  {day ? <TableHead>Leistung (W)</TableHead> : null}
                  <TableHead>
                    {day ? "Energie gesamt" : "Erzeugte Energie"} (kWh)
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {current.map((row) => (
                  <TableRow key={`${row.label}-${dateString(row.date)}`}>
                    <TableCell>
                      {day
                        ? row.label
                        : state.period === "year"
                          ? row.date.toLocaleDateString("de-DE", {
                              month: "long",
                              year: "numeric",
                            })
                          : longDate(row.date)}
                    </TableCell>
                    {day ? (
                      <TableCell>{de(row.power ?? 0, 0)}</TableCell>
                    ) : null}
                    <TableCell>
                      {row.energy === null
                        ? "Noch keine Daten"
                        : de(day ? row.cumulative ?? 0 : row.energy, 3)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <div className="px-4 py-3 sm:px-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                {legendItems.map(([label, unit, color]) => (
                  <span className="inline-flex items-center gap-1.5" key={label}>
                    <i className={`inline-block size-2.5 rounded-sm ${color}`} />
                    {label} <span>({unit})</span>
                  </span>
                ))}
                {state.compare ? (
                  <span className="inline-flex items-center gap-1.5">
                    <i className="inline-block h-0.5 w-3 bg-muted-foreground" />
                    Vorheriger Zeitraum
                  </span>
                ) : null}
                {state.weather ? (
                  <span>☀️ {state.period === "year" ? "Wetter je Monat" : "Wetter"}</span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2">
                  <Switch
                    checked={state.weather}
                    onCheckedChange={(weather) => {
                      patch({ weather });
                    }}
                    size="sm"
                  />
                  Wetter anzeigen
                </label>
                <label className="flex items-center gap-2">
                  <Switch
                    checked={state.compare}
                    onCheckedChange={(compare) => {
                      patch({ compare });
                    }}
                    size="sm"
                  />
                  {compareLabel}
                </label>
              </div>
            </div>
            <PlantChart
              compare={state.compare}
              onSelectDate={(date) => {
                patch({
                  date,
                  period: state.period === "year" ? "month" : "day",
                });
              }}
              period={state.period}
              previous={previous}
              rows={current}
              weather={state.weather}
            />
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block size-2 rounded-full bg-success" />
                {coverage}
              </span>
              <span>{hint}</span>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 sm:px-5">
          <SegmentedControl
            ariaLabel="Darstellung"
            onValueChange={(view) => {
              patch({ table: view === "table" });
            }}
            options={[
              { value: "chart", label: "Diagramm" },
              { value: "table", label: "Tabelle" },
            ]}
            value={state.table ? "table" : "chart"}
          />
          <Button onClick={exportCsv} size="sm" variant="outline">
            <DownloadIcon data-icon="inline-start" />
            CSV exportieren
          </Button>
        </div>
      </ViewerPanel>

      <section className="flex flex-col gap-2">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Ertrag je Wechselrichter
          </h2>
          <p className="text-xs text-muted-foreground">{title}</p>
        </div>
        <ViewerPanel flush>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Wechselrichter</TableHead>
                <TableHead>Spitzenleistung</TableHead>
                <TableHead>Erzeugte Energie</TableHead>
                <TableHead>Anteil</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {devices.map((device) => (
                <TableRow key={device.id}>
                  <TableCell>
                    <Button
                      onClick={() => {
                        onOpenInverter(device.id, state.date);
                      }}
                      size="sm"
                      variant="link"
                    >
                      {device.name}
                      <ChevronRightIcon data-icon="inline-end" />
                    </Button>
                  </TableCell>
                  <TableCell>
                    {day ? `${de(peak * device.share, 0)} W` : "—"}
                  </TableCell>
                  <TableCell>{de(energy * device.share)} kWh</TableCell>
                  <TableCell>{de(device.share * 100, 1)} %</TableCell>
                </TableRow>
              ))}
              {devices.length > 1 ? (
                <TableRow>
                  <TableCell>
                    <strong>Gesamt</strong>
                  </TableCell>
                  <TableCell>{day ? `${de(peak, 0)} W` : "—"}</TableCell>
                  <TableCell>
                    <strong>{de(energy)} kWh</strong>
                  </TableCell>
                  <TableCell>100 %</TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </ViewerPanel>
      </section>

      <details className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-semibold">
          Weitere Messwerte
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          Für diese Demo sind Erzeugungsdaten von zwei Wechselrichtern
          hinterlegt. Verbrauch, Netz, Batterie und Umgebung erscheinen hier,
          sobald die Anlage entsprechende Messwerte liefert.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Die Auflösung passt sich dem Zeitraum an: 5 Minuten am Tag,
          Tageserträge in Woche und Monat, Monatserträge im Jahr.
        </p>
      </details>
      <p className="sr-only" role="status">
        {`${PERIOD_NAMES[state.period]}: ${title}. Erzeugte Energie ${de(energy)} Kilowattstunden.`}
      </p>
    </div>
  );
}
