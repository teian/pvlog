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
import { ViewerPanel } from "../../components/ViewerPanel";
import { WeatherCharts } from "../charts/WeatherCharts";
import type { FleetPlant } from "../fleet";
import { FORECAST_DAYS, de, weatherHours } from "../time";

/** Weather forecast page with three-day selection, charts, table and forecast link. */
export function WeatherPage({
  plants,
  forecastScale,
  onOpenForecast,
}: {
  plants: FleetPlant[];
  forecastScale: number;
  onOpenForecast: (day: number) => void;
}) {
  const [plantId, setPlantId] = useState("gehann");
  const [weatherDay, setWeatherDay] = useState(0);
  const [tableView, setTableView] = useState(false);
  const plant = plants.find((item) => item.id === plantId) ?? plants[0];
  const empty = plantId === "sbf" || !plant;
  const days = FORECAST_DAYS.map((day, index) => ({
    day,
    rows: weatherHours(index, plant?.ratio ?? 1, forecastScale),
  }));
  const activeDay = days[weatherDay] ?? days[0];
  const rows = activeDay?.rows ?? [];
  const energyTotal = (items: typeof rows) =>
    items.reduce((sum, row) => sum + row.energy, 0);
  const total = days.reduce((sum, item) => sum + energyTotal(item.rows), 0);

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        badge={<Badge variant="outline">Interaktive Demo</Badge>}
        description="Wettervorhersage und erwarteter PV-Ertrag am Anlagenstandort."
        title="Wetter"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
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
        <span className="text-xs text-muted-foreground">
          {empty
            ? "Keine Anbieterangabe verfügbar"
            : "Vorhersage vom 19.12.2026, 16:00 Uhr (Demo)"}
        </span>
      </div>
      {empty ? (
        <ViewerPanel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <div className="text-4xl" aria-hidden="true">
              ☁️
            </div>
            <h2 className="text-base font-semibold">
              Keine Wettervorhersage verfügbar
            </h2>
            <p className="max-w-lg text-sm text-muted-foreground">
              Für diese Anlage wurden noch keine Wetterdaten eingelesen. Prüfe
              den Anlagenstandort und die konfigurierte Wetterdatenquelle.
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
              <div className="text-right">
                <span className="block text-xs text-muted-foreground">
                  Erwarteter Ertrag (3 Tage)
                </span>
                <strong className="text-lg">{de(total, 1)} kWh</strong>
              </div>
            }
            description="Wetter am Anlagenstandort und erwarteter Tagesertrag"
            title="Die nächsten drei Tage"
          >
            <div className="grid gap-2 md:grid-cols-3">
              {days.map(({ day, rows: dayRows }, index) => {
                const temperatures = dayRows.map((row) => row.temp);
                const max = Math.round(Math.max(...temperatures));
                const min = Math.round(Math.min(...temperatures));
                const cloud = Math.round(
                  dayRows.reduce((sum, row) => sum + row.cloud, 0) /
                    Math.max(dayRows.length, 1),
                );
                return (
                  <button
                    aria-pressed={index === weatherDay}
                    className={
                      index === weatherDay
                        ? "grid gap-1 rounded-lg border border-primary bg-accent/50 p-3 text-left text-sm"
                        : "grid gap-1 rounded-lg border border-border p-3 text-left text-sm transition-colors hover:bg-muted/40"
                    }
                    key={day.label}
                    onClick={() => {
                      setWeatherDay(index);
                    }}
                    type="button"
                  >
                    <span className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                      {day.label}
                      <span aria-hidden="true" className="text-xl">
                        {day.icon}
                      </span>
                    </span>
                    <span className="flex items-baseline gap-1">
                      <strong className="text-xl">{String(max)}°</strong>
                      <small className="text-xs text-muted-foreground">
                        {String(min)}°
                      </small>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {day.weather.split(" · ")[0]} · {String(cloud)}% Wolken
                    </span>
                    <span className="text-xs">
                      PV-Ertrag{" "}
                      <strong>{de(energyTotal(dayRows), 1)} kWh</strong>
                    </span>
                  </button>
                );
              })}
            </div>
          </ViewerPanel>

          <ViewerPanel
            actions={
              <SegmentedControl
                ariaLabel="Wetterdarstellung"
                onValueChange={(value) => {
                  setTableView(value === "table");
                }}
                options={[
                  { value: "chart", label: "Diagramm" },
                  { value: "table", label: "Tabelle" },
                ]}
                value={tableView ? "table" : "chart"}
              />
            }
            description="Wähle einen Tag für die detaillierte Wettervorhersage."
            title={`Stundenverlauf · ${activeDay?.day.label ?? ""}`}
          >
            {tableView ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Uhrzeit</TableHead>
                    <TableHead>Temperatur</TableHead>
                    <TableHead>Bewölkung</TableHead>
                    <TableHead>Einstrahlung</TableHead>
                    <TableHead>Erwarteter Ertrag</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.hour}>
                      <TableCell>{`${String(row.hour).padStart(2, "0")}:00`}</TableCell>
                      <TableCell>{de(row.temp, 1)} °C</TableCell>
                      <TableCell>{row.cloud}%</TableCell>
                      <TableCell>{row.irradiance} W/m²</TableCell>
                      <TableCell>{de(row.energy, 2)} kWh</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap justify-between gap-2 text-xs">
                  <div>
                    <h3 className="text-sm font-semibold">Sonneneinstrahlung</h3>
                    <p className="text-muted-foreground">
                      Globalstrahlung (W/m²)
                    </p>
                  </div>
                  <div className="text-right">
                    <strong className="block text-base">
                      {Math.max(...rows.map((row) => row.irradiance), 0)} W/m²
                    </strong>
                    <span className="text-muted-foreground">Maximum</span>
                  </div>
                </div>
                <WeatherCharts rows={rows} />
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
              <span className="text-muted-foreground">
                Stündliche Vorhersage · Wettermodell (Beispieldaten)
              </span>
              {plantId === "gehann" ? (
                <Button
                  onClick={() => {
                    onOpenForecast(weatherDay);
                  }}
                  size="sm"
                  variant="outline"
                >
                  Zur Ertragsprognose
                </Button>
              ) : null}
            </div>
          </ViewerPanel>

          <details className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
            <summary className="cursor-pointer font-semibold">
              Über die Wetterdaten
            </summary>
            <p className="mt-2 text-xs text-muted-foreground">
              Die beispielhafte Vorhersage deckt 72 Stunden ab. Der erwartete
              PV-Ertrag berücksichtigt die Wetterlage und Anlagenleistung.
              Wolken und Temperatur beeinflussen die tatsächlich erzeugte
              Energie.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              In der späteren Anwendung werden hier Zeitpunkt, Anbieter und
              Datenverfügbarkeit der eingelesenen Wettervorhersage angezeigt.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
