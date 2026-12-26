import {
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { useState } from "react";
import { FieldGrid } from "../../components/FieldGrid";
import { ViewerPanel } from "../../components/ViewerPanel";
import {
  ForecastChart,
  PerformanceChart,
} from "../charts/ForecastChart";
import {
  FORECAST_DAYS,
  NOW,
  addDays,
  dailyEnergy,
  de,
  forecastValues,
} from "../time";

const INITIAL_LOSSES = [2, 3, 1, 2, 1, 0];

/** Yield forecast page with day selection, hourly table and model settings. */
export function ForecastPage({
  forecastDay,
  onForecastDayChange,
  forecastScale,
  onForecastScaleChange,
  onOpenWeather,
}: {
  forecastDay: number;
  onForecastDayChange: (day: number) => void;
  forecastScale: number;
  onForecastScaleChange: (scale: number) => void;
  onOpenWeather: () => void;
}) {
  const [showHourly, setShowHourly] = useState(false);
  const [losses, setLosses] = useState(INITIAL_LOSSES);
  const [status, setStatus] = useState("");
  const values = forecastValues(forecastDay, forecastScale);
  const day = FORECAST_DAYS[forecastDay] ?? FORECAST_DAYS[0];
  const days = Array.from({ length: 30 }, (_, index) => addDays(NOW, index - 29));
  const actual = days.map((date) => dailyEnergy(date) ?? 0);
  const model = actual.map(
    (value, index) => value * (1.12 + 0.35 * Math.sin(index * 1.7) ** 2),
  );
  const ratio =
    (100 * actual.reduce((sum, value) => sum + value, 0)) /
    Math.max(
      model.reduce((sum, value) => sum + value, 0),
      0.0001,
    );
  const peak = Math.max(...values, 0);

  return (
    <div className="flex flex-col gap-3">
      <ViewerPanel
        actions={<Badge variant="success">Modell bereit</Badge>}
        description="Nächste 72 Stunden · 20.–22. Dezember"
        title="Ertragsprognose"
      >
        <div className="flex flex-col gap-4">
          <div className="grid gap-2 md:grid-cols-3">
            {FORECAST_DAYS.map((item, index) => (
              <button
                aria-pressed={index === forecastDay}
                className={
                  index === forecastDay
                    ? "relative grid gap-1 rounded-lg border border-primary bg-accent/50 p-3 text-left text-sm"
                    : "relative grid gap-1 rounded-lg border border-border p-3 text-left text-sm transition-colors hover:bg-muted/40"
                }
                key={item.label}
                onClick={() => {
                  onForecastDayChange(index);
                }}
                type="button"
              >
                <span className="text-xs font-medium text-muted-foreground">
                  {item.label}
                </span>
                <span className="absolute top-3 right-3 text-2xl">
                  {item.icon}
                </span>
                <strong className="text-2xl font-semibold">
                  {de(item.energy * forecastScale, 1)}{" "}
                  <small className="text-xs font-normal text-muted-foreground">
                    kWh
                  </small>
                </strong>
                <small className="text-xs text-muted-foreground">
                  {item.weather}
                </small>
                <small className="text-xs text-muted-foreground">
                  {de(item.energy * forecastScale * 0.75, 1)}–
                  {de(item.energy * forecastScale * 1.25, 1)} kWh möglich
                </small>
              </button>
            ))}
          </div>
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">
                  Erwartete Leistung · {day?.label ?? ""}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Stündliche Prognose
                </p>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block size-2.5 rounded-sm bg-brand" />
                  Erwartet
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2.5 w-4 border border-success bg-success/15" />
                  Möglicher Bereich
                </span>
              </div>
            </div>
            <ForecastChart values={values} />
            <p className="mt-1 text-xs text-muted-foreground">
              Erwarteter Tagesertrag{" "}
              {de((day?.energy ?? 0) * forecastScale, 1)} kWh · Spitzenleistung{" "}
              {de(peak, 2)} kW
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <span className="text-xs text-muted-foreground">
              Berechnet am 19.12.2026, 16:00 · Wettermodell (Demo)
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={onOpenWeather}
                size="sm"
                variant="outline"
              >
                Wettervorhersage ansehen
              </Button>
              <Button
                aria-expanded={showHourly}
                onClick={() => {
                  setShowHourly((current) => !current);
                }}
                size="sm"
                variant="outline"
              >
                {showHourly
                  ? "Stundenwerte ausblenden"
                  : "Stundenwerte anzeigen"}
              </Button>
            </div>
          </div>
          {showHourly ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Uhrzeit</TableHead>
                  <TableHead>Erwartete Leistung (kW)</TableHead>
                  <TableHead>Untergrenze</TableHead>
                  <TableHead>Obergrenze</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {values.map((value, hour) => (
                  <TableRow key={hour}>
                    <TableCell>{`${String(hour).padStart(2, "0")}:00`}</TableCell>
                    <TableCell>{de(value)}</TableCell>
                    <TableCell>{de(value * 0.75)}</TableCell>
                    <TableCell>{de(value * 1.25)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </div>
      </ViewerPanel>

      <ViewerPanel
        actions={
          <Badge variant="success">{`${de(ratio, 0)} % des Modells`}</Badge>
        }
        description="Letzte 30 Tage · Tatsächlicher und erwarteter Ertrag"
        title="Ertrag im Vergleich zum Modell"
      >
        <div className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-sm bg-primary" />
            Gemessen
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-sm bg-brand" />
            Modell
          </span>
        </div>
        <PerformanceChart />
      </ViewerPanel>

      <details className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
        <summary className="flex cursor-pointer items-center justify-between gap-2 font-semibold">
          Modell und Prognose-Einstellungen
          <Badge variant="success">2 von 2 Wechselrichtern</Badge>
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          Die Prognose berücksichtigt Standort, Modulausrichtung und
          Anlagenverluste.
        </p>
        <form
          className="mt-3 flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const scale = Math.max(
              0,
              (losses
                .slice(0, 5)
                .reduce((value, loss) => value * (1 - loss / 100), 1) *
                (1 + (losses[5] ?? 0) / 100)) /
                0.913,
            );
            onForecastScaleChange(scale);
            setStatus("Demo-Einstellungen gespeichert.");
          }}
        >
          <FieldGrid columns={3}>
            {[
              ["Verschmutzung (%)", 0],
              ["Verschattung (%)", 1],
              ["Modulabweichung (%)", 2],
              ["Leitungsverluste (%)", 3],
              ["Nichtverfügbarkeit (%)", 4],
              ["Kalibrierung (%)", 5],
            ].map(([label, index]) => (
              <Field key={String(label)}>
                <FieldLabel htmlFor={`forecast-loss-${String(index)}`}>
                  {label}
                </FieldLabel>
                <Input
                  id={`forecast-loss-${String(index)}`}
                  max={index === 5 ? 50 : 100}
                  min={index === 5 ? -50 : 0}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    setLosses((current) =>
                      current.map((value, position) =>
                        position === index && Number.isFinite(next)
                          ? next
                          : value,
                      ),
                    );
                  }}
                  type="number"
                  value={losses[Number(index)] ?? 0}
                />
              </Field>
            ))}
          </FieldGrid>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit">Prognose-Einstellungen speichern</Button>
            {status ? (
              <span className="text-sm text-success" role="status">
                {status}
              </span>
            ) : null}
          </div>
        </form>
      </details>
    </div>
  );
}
