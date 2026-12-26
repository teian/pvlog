import { WeatherMetricChart } from "@/features/reporting/components/WeatherMetricChart";
import type { WeatherPoint } from "@/features/reporting/utils/weatherDays";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import {
  formatEnergy,
  formatInstant,
  formatPercent,
  formatQuantity,
} from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

const scaled = (value: number | null, divisor: number) =>
  value === null ? null : value / divisor;

/**
 * Shows the hours of a forecast day as charts or as a table.
 *
 * @param props - Component properties.
 * @param props.points - Hours of the day.
 * @param props.timezone - Timezone of the system.
 * @param props.view - Presentation.
 * @returns The charts or the table.
 */
export function WeatherHours({
  points,
  timezone,
  view,
}: {
  points: WeatherPoint[];
  timezone: string;
  view: "chart" | "table";
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const time = (point: WeatherPoint) =>
    formatInstant(point.intervalStartEpochMillis, locale, timezone, {
      hour: "2-digit",
      minute: "2-digit",
    });
  if (view === "table")
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("reporting.weather.time")}</TableHead>
            <TableHead>{t("reporting.weather.temperature")}</TableHead>
            <TableHead>{t("reporting.weather.clouds")}</TableHead>
            <TableHead>{t("reporting.weather.irradiance")}</TableHead>
            <TableHead>{t("reporting.weather.predicted")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="tabular-nums">
          {points.map((point) => (
            <TableRow key={point.intervalStartEpochMillis}>
              <TableCell>{time(point)}</TableCell>
              <TableCell>
                {formatQuantity(
                  scaled(point.ambientTemperatureMillicelsius, 1000),
                  "°C",
                  locale,
                )}
              </TableCell>
              <TableCell>
                {formatPercent(
                  scaled(point.cloudCoverBasisPoints, 10_000),
                  locale,
                  0,
                )}
              </TableCell>
              <TableCell>
                {formatQuantity(
                  point.irradianceWattsPerSquareMetre,
                  "W/m²",
                  locale,
                )}
              </TableCell>
              <TableCell>
                {formatEnergy(point.predictedEnergyWh, locale)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  const series = (value: (point: WeatherPoint) => number | null) =>
    points.map((point) => ({ time: time(point), value: value(point) }));
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <WeatherMetricChart
        metric={{
          label: t("reporting.weather.irradiance"),
          unit: "W/m²",
          color: "var(--brand)",
          shape: "bar",
          data: series((point) => point.irradianceWattsPerSquareMetre),
        }}
      />
      <WeatherMetricChart
        metric={{
          label: t("reporting.weather.predicted"),
          unit: "kWh",
          color: "var(--success)",
          shape: "bar",
          data: series((point) => scaled(point.predictedEnergyWh, 1000)),
        }}
      />
      <WeatherMetricChart
        metric={{
          label: t("reporting.weather.temperature"),
          unit: "°C",
          color: "var(--primary)",
          shape: "line",
          data: series((point) =>
            scaled(point.ambientTemperatureMillicelsius, 1000),
          ),
        }}
      />
      <WeatherMetricChart
        metric={{
          label: t("reporting.weather.clouds"),
          unit: "%",
          color: "var(--muted-foreground)",
          shape: "bar",
          data: series((point) => scaled(point.cloudCoverBasisPoints, 100)),
        }}
      />
    </div>
  );
}
