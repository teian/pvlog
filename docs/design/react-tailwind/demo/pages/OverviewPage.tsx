import {
  Badge,
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SelectInput } from "../../components/SelectInput";
import { StatsGrid } from "../../components/StatsGrid";
import { ViewerPanel } from "../../components/ViewerPanel";
import { FleetChart } from "../charts/FleetChart";
import {
  fleetDays,
  fleetEnergy,
  fleetLast,
  fleetPower,
  fleetStatus,
  fleetTotal,
  type FleetPeriod,
  type FleetPlant,
  type FleetScenario,
  type FleetStatus,
} from "../fleet";
import { NOW, de } from "../time";

const PERIOD_LABEL: Record<FleetPeriod, string> = {
  today: "Heute",
  week: "Letzte 7 Tage",
  month: "Dezember 2026",
  year: String(NOW.getFullYear()),
};

const PERIOD_HEADER: Record<FleetPeriod, string> = {
  today: "Ertrag heute",
  week: "Ertrag (7 Tage)",
  month: "Ertrag im Monat",
  year: "Jahresertrag",
};

const STATUS_LABEL: Record<FleetStatus, string> = {
  current: "Aktuell",
  stale: "Veraltet",
  none: "Keine Daten",
};

function statusBadge(status: FleetStatus) {
  return (
    <Badge
      variant={
        status === "current" ? "success" : status === "stale" ? "warning" : "fault"
      }
    >
      {STATUS_LABEL[status]}
    </Badge>
  );
}

/** Overview of all plants with yield chart, filters, detail and data health. */
export function OverviewPage({
  plants,
  scenario,
  onScenarioChange,
  detailId,
  onDetailChange,
  onOpenPlant,
}: {
  plants: FleetPlant[];
  scenario: FleetScenario;
  onScenarioChange: (scenario: FleetScenario) => void;
  detailId: string | null;
  onDetailChange: (id: string | null) => void;
  onOpenPlant: (id: string) => void;
}) {
  const [period, setPeriod] = useState<FleetPeriod>("today");
  const [filter, setFilter] = useState<"all" | FleetStatus>("all");
  const current = plants.filter((plant) => fleetStatus(plant, scenario) === "current");
  const stale = plants.filter((plant) => fleetStatus(plant, scenario) === "stale");
  const none = plants.filter((plant) => fleetStatus(plant, scenario) === "none");
  const totals = plants
    .map((plant) => fleetTotal(plant, period, scenario))
    .filter((value): value is number => value !== null);
  const energy = totals.reduce((sum, value) => sum + value, 0);
  const incomplete = plants.some((plant) =>
    fleetDays(period).some((date) => fleetEnergy(plant, date, scenario) === null),
  );
  const filtered = plants.filter(
    (plant) => filter === "all" || fleetStatus(plant, scenario) === filter,
  );
  const detail = detailId ? plants.find((plant) => plant.id === detailId) : null;
  const detailTotal = detail ? fleetTotal(detail, period, scenario) : null;
  const detailPower = detail ? fleetPower(detail, scenario) : null;

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        badge={<Badge variant="outline">Interaktive Demo</Badge>}
        description={`${String(plants.length)} Anlagen · Samstag, 19. Dezember 2026`}
        title="Alle Anlagen"
      />
      <ViewerPanel
        actions={
          <SegmentedControl
            ariaLabel="Übersichtszeitraum"
            onValueChange={setPeriod}
            options={[
              { value: "today", label: "Heute" },
              { value: "week", label: "7 Tage" },
              { value: "month", label: "Monat" },
              { value: "year", label: "Jahr" },
            ]}
            value={period}
          />
        }
        description={`${PERIOD_LABEL[period]} · Erzeugte Energie`}
        title="Erzeugung im Überblick"
      >
        <div className="flex flex-col gap-4">
          <StatsGrid
            items={[
              {
                label: "Erzeugte Energie",
                value: totals.length ? de(energy) : "—",
                unit: totals.length ? "kWh" : undefined,
                detail: totals.length
                  ? incomplete
                    ? "Teilsumme · Daten fehlen"
                    : "Alle Anlagen"
                  : "Keine Messwerte im Zeitraum",
                accent: true,
              },
              {
                label: "Aktuelle Leistung",
                value: current.length
                  ? String(
                      current.reduce(
                        (sum, plant) => sum + (fleetPower(plant, scenario) ?? 0),
                        0,
                      ),
                    )
                  : "—",
                unit: current.length ? "W" : undefined,
                detail:
                  current.length === plants.length
                    ? "Live · alle Anlagen"
                    : current.length
                      ? `Live · ${String(current.length)} von ${String(plants.length)} Anlagen`
                      : "Keine aktuellen Daten",
              },
              {
                label: "Installierte Leistung",
                value: de(
                  plants.reduce((sum, plant) => sum + plant.capacity, 0),
                  2,
                ),
                unit: "kWp",
                detail: `${String(plants.length)} Anlagen`,
              },
              {
                label: "Daten aktuell",
                value: `${String(current.length)} / ${String(plants.length)}`,
                detail: `${String(stale.length)} veraltet · ${String(none.length)} ohne Daten`,
              },
            ]}
          />
          <div className="rounded-lg border border-border p-3">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {period === "year"
                    ? `Monatserträge ${String(NOW.getFullYear())}`
                    : period === "month"
                      ? "Ertrag im Dezember"
                      : "Ertrag der letzten 7 Tage"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Erzeugte Energie je Anlage
                </p>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                {plants.map((plant) => (
                  <span className="inline-flex items-center gap-1.5" key={plant.id}>
                    <i
                      className="inline-block size-2.5 rounded-sm"
                      style={{ background: plant.color }}
                    />
                    {plant.name}
                  </span>
                ))}
              </div>
            </div>
            <FleetChart period={period} plants={plants} scenario={scenario} />
            <p className="mt-2 text-xs text-muted-foreground">
              {period === "year"
                ? "Laufendes Jahr · bis 19. Dezember. "
                : ""}
              Balken zeigen verfügbare Messwerte. Fehlende Anlagenanteile werden
              nicht als Nullwerte gewertet.
            </p>
          </div>
        </div>
      </ViewerPanel>

      <ViewerPanel
        actions={
          <label className="flex items-center gap-2 text-xs">
            Status
            <SelectInput
              className="h-8 w-auto"
              onChange={(event) => {
                setFilter(event.target.value as "all" | FleetStatus);
              }}
              value={filter}
            >
              <option value="all">Alle Anlagen</option>
              <option value="current">Aktuell</option>
              <option value="stale">Veraltet</option>
              <option value="none">Keine Daten</option>
            </SelectInput>
          </label>
        }
        description="Ertrag, Leistung und letzter Datenempfang"
        flush
        title={`Meine Anlagen (${String(plants.length)})`}
      >
        <div
          className={
            current.length === plants.length
              ? "border-b border-border bg-success/10 px-5 py-2.5 text-xs text-success"
              : "border-b border-border bg-warning/10 px-5 py-2.5 text-xs text-warning"
          }
        >
          {current.length === plants.length
            ? "✓ Alle Anlagen liefern aktuelle Messwerte."
            : `⚠ ${stale.length ? `${String(stale.length)} ${stale.length === 1 ? "Anlage liefert" : "Anlagen liefern"} veraltete Daten. ` : ""}${none.length ? `${String(none.length)} Anlage${none.length === 1 ? " hat" : "n haben"} noch keine Messwerte. ` : ""}Live-Leistung und Ertrag sind entsprechend unvollständig.`}
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Anlage</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Aktuelle Leistung</TableHead>
              <TableHead>{PERIOD_HEADER[period]}</TableHead>
              <TableHead>Letzter Empfang</TableHead>
              <TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6}>
                  Keine Anlagen mit diesem Status.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((plant) => {
                const status = fleetStatus(plant, scenario);
                const power = fleetPower(plant, scenario);
                const total = fleetTotal(plant, period, scenario);
                return (
                  <TableRow key={plant.id}>
                    <TableCell>
                      <strong className="block text-sm">{plant.name}</strong>
                      <span className="text-xs text-muted-foreground">
                        {de(plant.capacity, 2)} kWp
                      </span>
                    </TableCell>
                    <TableCell>{statusBadge(status)}</TableCell>
                    <TableCell>
                      {power === null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <strong>{String(power)} W</strong>
                      )}
                    </TableCell>
                    <TableCell>
                      {total === null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <strong>{de(total)} kWh</strong>
                      )}
                    </TableCell>
                    <TableCell>{fleetLast(plant, scenario)}</TableCell>
                    <TableCell>
                      <Button
                        onClick={() => {
                          if (plant.id === "gehann") onOpenPlant(plant.id);
                          else onDetailChange(plant.id);
                        }}
                        size="sm"
                        variant="ghost"
                      >
                        Details
                        <ChevronRightIcon data-icon="inline-end" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        {detail ? (
          <div className="border-t border-border px-5 py-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{detail.name}</h3>
              <Button
                onClick={() => {
                  onDetailChange(null);
                }}
                size="sm"
                variant="outline"
              >
                Schließen
              </Button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <span className="text-xs text-muted-foreground">
                  Erzeugte Energie ({PERIOD_LABEL[period]})
                </span>
                <strong className="block text-sm">
                  {detailTotal === null ? "—" : `${de(detailTotal)} kWh`}
                </strong>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">
                  Aktuelle Leistung
                </span>
                <strong className="block text-sm">
                  {detailPower === null ? "—" : `${String(detailPower)} W`}
                </strong>
              </div>
              <div>
                <span className="text-xs text-muted-foreground">
                  Letzter Empfang
                </span>
                <strong className="block text-sm">
                  {fleetLast(detail, scenario)}
                </strong>
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {fleetStatus(detail, scenario) === "none"
                ? "Für diese Beispielanlage wurden noch keine Messwerte empfangen."
                : "Beispielanlage · Zusammenfassung der verfügbaren Messwerte."}
            </p>
          </div>
        ) : null}
      </ViewerPanel>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="gap-2 p-4">
          <h2 className="text-sm font-semibold">Datenabdeckung heute</h2>
          <p className="text-xs text-muted-foreground">
            Anteil der erwarteten Messintervalle
          </p>
          <div className="mt-2 flex flex-col gap-2">
            {plants.map((plant) => {
              const value =
                fleetStatus(plant, scenario) === "current"
                  ? plant.id === "gehann"
                    ? 99.2
                    : 100
                  : 0;
              return (
                <div key={plant.id}>
                  <div className="flex justify-between text-xs">
                    <span>{plant.name}</span>
                    <strong>{de(value, 1)} %</strong>
                  </div>
                  <div
                    aria-label={`${plant.name} Datenabdeckung`}
                    aria-valuemax={100}
                    aria-valuemin={0}
                    aria-valuenow={value}
                    className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
                    role="meter"
                  >
                    <i
                      className="block h-full rounded-full bg-primary"
                      style={{ width: `${String(value)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
        <Card className="gap-2 p-4">
          <h2 className="text-sm font-semibold">Erfassungszustand</h2>
          <div className="flex justify-between gap-3 border-b border-border py-2 text-xs">
            <div>
              <strong className="block">Verarbeitungslatenz</strong>
              <span className="text-muted-foreground">
                Letzte verarbeitete Meldung
              </span>
            </div>
            <strong>{current.length ? "2 Sekunden" : "—"}</strong>
          </div>
          <div className="flex justify-between gap-3 border-b border-border py-2 text-xs">
            <div>
              <strong className="block">{current.length * 86}</strong>
              <span className="text-muted-foreground">Heute angenommen</span>
            </div>
            <div>
              <strong className="block">{current.length ? 2 : 0}</strong>
              <span className="text-muted-foreground">Heute abgelehnt</span>
            </div>
          </div>
          <h3 className="mt-2 text-sm font-semibold">Letzte Warnungen</h3>
          <p className="text-xs text-muted-foreground">
            Keine offenen Systemwarnungen.
          </p>
        </Card>
      </div>

      <details className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-semibold">
          Demo-Datenzustand ändern
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          Wechsle den simulierten Datenzustand, um die Übersicht bei veralteten
          oder fehlenden Messwerten zu prüfen.
        </p>
        <label className="mt-2 flex items-center gap-2 text-xs">
          Datenzustand
          <SelectInput
            className="h-8 w-auto"
            onChange={(event) => {
              onScenarioChange(event.target.value as FleetScenario);
            }}
            value={scenario}
          >
            <option value="mixed">Teilweise aktuelle Daten</option>
            <option value="stale">Alle Daten veraltet</option>
            <option value="current">Alle Daten aktuell</option>
          </SelectInput>
        </label>
      </details>
    </div>
  );
}
