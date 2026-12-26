import { plantDate } from "@/features/charts/utils/plantPeriod";
import type { WeatherReport } from "@/features/reporting/api/reportingApi";
import { CloudIcon, CloudSunIcon, SunIcon } from "lucide-react";
import { ForecastTable } from "@/features/forecasting/components/ForecastTable";
import { useForecastExport } from "@/features/forecasting/hooks/useForecasting";
import type { YieldSeries } from "@/features/forecasting/types/forecast.types";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ViewerPanel,
  Skeleton,
} from "@/shared/components";
import {
  formatInstant,
  formatNumber,
  formatQuantity,
} from "@/shared/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from "recharts";
import { Link } from "react-router";

/** Three-day forecast, selected-day uncertainty chart and hourly measurements. */
export function ForecastYieldPanel({
  systemId,
  series,
  loading,
  error,
  missingInputs,
  startEpochMillis,
  endEpochMillis,
  timezone,
  weatherPoints,
}: {
  systemId: string;
  series?: YieldSeries;
  loading: boolean;
  error: boolean;
  /** What the model still needs, when no forecast was calculated yet. */
  missingInputs: string[];
  startEpochMillis: number;
  endEpochMillis: number;
  timezone: string;
  weatherPoints: WeatherReport["points"];
}) {
  const { t, i18n } = useTranslation();
  const [table, setTable] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string>();
  const exportMutation = useForecastExport();
  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error || !series || !series.points.length)
    return (
      <ViewerPanel
        title={t("forecasting.forward.title")}
        description={t("forecasting.forward.description")}
      >
        <Alert variant={error ? "destructive" : "default"}>
          <AlertTitle>
            {t(
              error
                ? "forecasting.forward.errorTitle"
                : "forecasting.forward.emptyTitle",
            )}
          </AlertTitle>
          <AlertDescription>
            {t(
              error
                ? "forecasting.forward.errorDescription"
                : missingInputs.length
                  ? "forecasting.forward.missingInputs"
                  : "forecasting.forward.emptyDescription",
            )}
            {!error && missingInputs.length ? (
              <>
                <ul className="mt-1 list-disc pl-5">
                  {missingInputs.map((reason) => (
                    <li key={reason}>{t(`forecasting.reasons.${reason}`)}</li>
                  ))}
                </ul>
                <Link
                  className="mt-2 font-medium underline underline-offset-4"
                  to={`/systems/${systemId}/settings/equipment`}
                >
                  {t("forecasting.completeness.configureEquipment")}
                </Link>
              </>
            ) : null}
          </AlertDescription>
        </Alert>
      </ViewerPanel>
    );
  const locale = i18n.resolvedLanguage ?? "en";
  const daily = new Map<string, YieldSeries["points"]>();
  for (const point of series.points) {
    const key = plantDate(point.intervalStart, timezone);
    const list = daily.get(key) ?? [];
    list.push(point);
    daily.set(key, list);
  }
  const active =
    selectedDay && daily.has(selectedDay)
      ? selectedDay
      : daily.keys().next().value;
  const selected = active
    ? (daily.get(active) ?? series.points)
    : series.points;
  const sum = (
    points: YieldSeries["points"],
    field:
      | "centralEnergyWattHours"
      | "lowerEnergyWattHours"
      | "upperEnergyWattHours",
  ) => {
    const values = points.flatMap((point) =>
      point[field] === null ? [] : [point[field]],
    );
    return values.length === points.length && values.length
      ? values.reduce((total, value) => total + value, 0) / 1000
      : null;
  };
  const fmt = (value: number | null, digits = 1) =>
    formatNumber(value, locale, digits);
  const time = (timestamp: number) =>
    formatInstant(timestamp, locale, timezone, {
      hour: "2-digit",
      minute: "2-digit",
    });
  const dayLabel = (timestamp: number) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(timestamp);
  const horizonDate = (timestamp: number | undefined) =>
    formatInstant(timestamp, locale, timezone, {
      day: "numeric",
      month: "long",
    });
  const chart = selected.map((point) => ({
    timestamp: point.intervalStart,
    central:
      point.centralPowerWatts === null ? null : point.centralPowerWatts / 1000,
    band:
      point.lowerPowerWatts === null || point.upperPowerWatts === null
        ? null
        : [point.lowerPowerWatts / 1000, point.upperPowerWatts / 1000],
  }));
  const powers = chart.flatMap((point) =>
    point.central === null ? [] : [point.central],
  );
  return (
    <ViewerPanel
      title={t("forecasting.forward.title")}
      description={t("tabsDesign.forecastHorizon", {
        from: horizonDate(series.points[0]?.intervalStart),
        to: horizonDate(series.points.at(-1)?.intervalStart),
      })}
      actions={
        <Badge
          variant={
            series.freshness === "fresh" && series.completeness === "complete"
              ? "success"
              : "outline"
          }
        >
          {t(`forecasting.freshness.${series.freshness}`)}
        </Badge>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-2 md:grid-cols-3">
          {[...daily].map(([key, points]) => {
            const weather = weatherPoints.filter(
              (point) =>
                plantDate(point.intervalStartEpochMillis, timezone) === key,
            );
            const cloud = weather.flatMap((point) =>
              point.cloudCoverBasisPoints === null
                ? []
                : [point.cloudCoverBasisPoints],
            );
            const cloudAverage = cloud.length
              ? cloud.reduce((sum, value) => sum + value, 0) / cloud.length
              : null;
            const temperature = weather.flatMap((point) =>
              point.ambientTemperatureMillicelsius === null
                ? []
                : [point.ambientTemperatureMillicelsius / 1000],
            );
            const WeatherIcon =
              cloudAverage === null
                ? null
                : cloudAverage < 2500
                  ? SunIcon
                  : cloudAverage < 7500
                    ? CloudSunIcon
                    : CloudIcon;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={key === active}
                onClick={() => setSelectedDay(key)}
                className={
                  key === active
                    ? "relative grid gap-1 rounded-lg border border-primary bg-accent/50 p-3 text-left text-sm"
                    : "relative grid gap-1 rounded-lg border p-3 text-left text-sm hover:bg-muted/40"
                }
              >
                <span className="text-xs font-medium text-muted-foreground">
                  {dayLabel(points[0]!.intervalStart)}
                </span>
                {WeatherIcon ? (
                  <WeatherIcon
                    aria-hidden
                    className="absolute top-3 right-3 size-6 text-brand"
                  />
                ) : null}
                <strong className="text-2xl font-semibold tabular-nums">
                  {fmt(sum(points, "centralEnergyWattHours"))}{" "}
                  <small className="text-xs font-normal text-muted-foreground">
                    kWh
                  </small>
                </strong>
                <small className="text-xs text-muted-foreground">
                  {temperature.length
                    ? `${fmt(Math.min(...temperature), 0)}–${fmt(Math.max(...temperature), 0)} °C`
                    : series.provenance.attribution}
                </small>
                <small className="text-xs text-muted-foreground">
                  {t("tabsDesign.possibleEnergy", {
                    lower: fmt(sum(points, "lowerEnergyWattHours")),
                    upper: fmt(sum(points, "upperEnergyWattHours")),
                  })}
                </small>
              </button>
            );
          })}
        </div>
        {series.freshness !== "fresh" || series.completeness !== "complete" ? (
          <Alert>
            <AlertTitle>{t("forecasting.forward.partialTitle")}</AlertTitle>
            <AlertDescription>
              {t("forecasting.forward.partialDescription")}
            </AlertDescription>
          </Alert>
        ) : null}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">
                {t("tabsDesign.expectedPower")}{" "}
                {selected[0] ? `· ${dayLabel(selected[0].intervalStart)}` : ""}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("tabsDesign.hourlyForecast")}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <i className="size-2.5 rounded-sm bg-brand" />
                {t("forecasting.forward.central")}
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-2.5 w-4 rounded-sm bg-brand/20" />
                {t("tabsDesign.possibleRange")}
              </span>
            </div>
          </div>
          <p className="ml-9 text-[11px] text-muted-foreground">
            {t("tabsDesign.power")} (kW)
          </p>
          <ChartContainer
            className="aspect-auto h-[210px] w-full"
            config={{
              central: {
                label: t("forecasting.forward.central"),
                color: "var(--brand)",
              },
              band: {
                label: t("tabsDesign.possibleRange"),
                color: "var(--brand)",
              },
            }}
          >
            <ComposedChart
              accessibilityLayer
              data={chart}
              margin={{ top: 12, right: 12, bottom: 8, left: 0 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="timestamp"
                axisLine={false}
                tickLine={false}
                interval={3}
                tickFormatter={time}
              />
              <YAxis
                width={36}
                axisLine={false}
                tickLine={false}
                tickCount={5}
                tickFormatter={(value: number) => formatNumber(value, locale)}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(value) => time(Number(value))}
                    valueFormatter={(value) =>
                      formatQuantity(Number(value), "kW", locale, 2)
                    }
                  />
                }
              />
              <Area
                dataKey="band"
                fill="var(--color-band)"
                stroke="none"
                fillOpacity={0.15}
                isAnimationActive={false}
              />
              <Line
                dataKey="central"
                stroke="var(--color-central)"
                strokeWidth={2.5}
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ChartContainer>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("tabsDesign.forecastDaySummary", {
              energy: fmt(sum(selected, "centralEnergyWattHours")),
              peak: fmt(powers.length ? Math.max(...powers) : null, 2),
            })}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <span className="text-xs text-muted-foreground">
            {formatInstant(series.issueTime, locale, timezone, {
              dateStyle: "medium",
              timeStyle: "short",
            })}{" "}
            · {series.provenance.attribution} · {series.modelIdentifier}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link to={`/weather?system=${encodeURIComponent(systemId)}`}>
                {t("tabsDesign.openWeather")}
              </Link>
            </Button>
            <Button
              aria-expanded={table}
              onClick={() => setTable((value) => !value)}
              size="sm"
              variant="outline"
            >
              {t(table ? "tabsDesign.hideHourly" : "tabsDesign.showHourly")}
            </Button>
          </div>
        </div>
        {table ? (
          <>
            <ForecastTable
              locale={locale}
              series={{ ...series, points: selected }}
              timezone={timezone}
            />
            <Button
              className="self-end"
              size="sm"
              variant="outline"
              disabled={exportMutation.isPending}
              onClick={() =>
                exportMutation.mutate({
                  systemId,
                  range: {
                    startEpochMillis:
                      selected[0]?.intervalStart ?? startEpochMillis,
                    endEpochMillis:
                      selected.at(-1)?.intervalEnd ?? endEpochMillis,
                    resolution: "hour",
                    maximumPoints: 1000,
                  },
                  field: "forecast_power",
                  format: "csv",
                })
              }
            >
              {t("forecasting.exportCsv")}
            </Button>
          </>
        ) : null}
      </div>
    </ViewerPanel>
  );
}
