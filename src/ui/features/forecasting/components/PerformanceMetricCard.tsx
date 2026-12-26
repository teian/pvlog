import { PerformanceTable } from "@/features/forecasting/components/PerformanceTable";
import { useForecastExport } from "@/features/forecasting/hooks/useForecasting";
import type {
  ForecastRange,
  PerformanceSeries,
} from "@/features/forecasting/types/forecast.types";
import {
  Button,
  Badge,
  ViewerPanel,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/shared/components";
import { useReducedMotion } from "@/shared/hooks";
import {
  formatInstant,
  formatNumber,
  formatPercent,
  formatQuantity,
  MISSING_VALUE,
} from "@/shared/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  Bar,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from "recharts";

/** One performance metric card properties. */
export interface PerformanceMetricCardProps {
  /** Active system. */ systemId: string;
  /** Aligned series. */ series?: PerformanceSeries;
  /** Bounded range. */ range: ForecastRange;
  /** IANA timezone of the system. */ timezone: string;
  /** Comparison definition. */ type:
    "generation_performance" | "forecast_realization";
}

/** Renders one explicitly named actual-versus-modeled comparison. @param props - System, range, metric, and aligned values. @returns Metric card. */
export function PerformanceMetricCard({
  systemId,
  series,
  range,
  timezone,
  type,
}: PerformanceMetricCardProps) {
  const { t, i18n } = useTranslation();
  const reducedMotion = useReducedMotion();
  const [table, setTable] = useState(false);
  const exportMutation = useForecastExport();
  const locale = i18n.resolvedLanguage ?? "en";
  const title =
    type === "generation_performance"
      ? t("tabsDesign.modelComparison")
      : t(`forecasting.performance.${type}.title`);
  const description =
    type === "generation_performance"
      ? t("tabsDesign.modelComparisonDescription")
      : t(`forecasting.performance.${type}.description`);
  const day = (timestamp: number) =>
    formatInstant(timestamp, locale, timezone, {
      day: "numeric",
      month: "short",
    });
  if (!series || series.points.length === 0)
    return (
      <ViewerPanel description={description} title={title}>
        <p className="text-sm text-muted-foreground">
          {t("forecasting.performance.noData")}
        </p>
      </ViewerPanel>
    );
  const available = series.points.filter(
    (point) =>
      point.ratioBasisPoints !== null &&
      point.actualEnergyWattHours !== null &&
      point.modeledEnergyWattHours !== null,
  );
  const actual = available.reduce(
    (sum, point) => sum + (point.actualEnergyWattHours ?? 0),
    0,
  );
  const modeled = available.reduce(
    (sum, point) => sum + (point.modeledEnergyWattHours ?? 0),
    0,
  );
  const averageRatio = modeled > 0 ? actual / modeled : null;
  const chartPoints = series.points.map((point) => ({
    timestamp: point.intervalStart,
    actual:
      point.actualEnergyWattHours === null
        ? null
        : point.actualEnergyWattHours / 1000,
    modeled:
      point.modeledEnergyWattHours === null
        ? null
        : point.modeledEnergyWattHours / 1000,
  }));
  return (
    <ViewerPanel
      title={title}
      description={description}
      actions={
        <Badge
          variant={
            averageRatio !== null && averageRatio >= 0.9 ? "success" : "outline"
          }
        >
          {averageRatio === null
            ? MISSING_VALUE
            : t("tabsDesign.modelPercent", {
                value: formatPercent(averageRatio, locale),
              })}
        </Badge>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <i className="size-2.5 rounded-sm bg-primary" />
            {t("forecasting.performance.actual")}
          </span>
          <span className="flex items-center gap-1.5">
            <i className="size-2.5 rounded-sm bg-brand" />
            {t("forecasting.performance.modeled")}
          </span>
        </div>
        {table ? (
          <PerformanceTable
            locale={locale}
            series={series}
            timezone={timezone}
          />
        ) : (
          <div>
            <p className="ml-9 text-[11px] text-muted-foreground">
              {t("tabsDesign.yield")} (kWh)
            </p>
            <ChartContainer
              className="aspect-auto h-[210px] w-full"
              config={{
                actual: {
                  label: t("forecasting.performance.actual"),
                  color: "var(--primary)",
                },
                modeled: {
                  label: t("forecasting.performance.modeled"),
                  color: "var(--brand)",
                },
              }}
            >
              <ComposedChart
                accessibilityLayer
                data={chartPoints}
                margin={{ top: 12, right: 12, bottom: 8, left: 0 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="timestamp"
                  axisLine={false}
                  tickLine={false}
                  interval={4}
                  tickFormatter={day}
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
                      labelFormatter={(value) => day(Number(value))}
                      valueFormatter={(value) =>
                        formatQuantity(Number(value), "kWh", locale)
                      }
                    />
                  }
                />
                <Bar
                  dataKey="actual"
                  isAnimationActive={!reducedMotion}
                  fill="var(--color-actual)"
                  radius={[2, 2, 0, 0]}
                />
                <Line
                  dataKey="modeled"
                  isAnimationActive={!reducedMotion}
                  dot={false}
                  strokeWidth={2}
                  stroke="var(--color-modeled)"
                />
              </ComposedChart>
            </ChartContainer>
          </div>
        )}
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Button
            aria-pressed={!table}
            onClick={() => {
              setTable(false);
            }}
            size="sm"
            variant={!table ? "default" : "outline"}
          >
            {t("forecasting.view.chart")}
          </Button>
          <Button
            aria-pressed={table}
            onClick={() => {
              setTable(true);
            }}
            size="sm"
            variant={table ? "default" : "outline"}
          >
            {t("forecasting.view.table")}
          </Button>
          <Button
            onClick={() => {
              exportMutation.mutate({
                systemId,
                range,
                field: type,
                format: "csv",
              });
            }}
            size="sm"
            variant="outline"
          >
            {t("forecasting.exportCsv")}
          </Button>
        </div>
      </div>
    </ViewerPanel>
  );
}
