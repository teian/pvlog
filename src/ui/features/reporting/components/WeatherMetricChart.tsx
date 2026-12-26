import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/shared/components";
import { formatNumber, formatQuantity } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from "recharts";

/** One forecast value per hour. */
export interface WeatherMetric {
  label: string;
  unit: string;
  /** Colour token of the mark. */
  color: string;
  shape: "bar" | "line";
  /** Hours with their local time as label. */
  data: { time: string; value: number | null }[];
}

/**
 * Shows one weather value over the hours of a day.
 *
 * Each value has its own chart, because their units share no scale.
 *
 * @param props - Component properties.
 * @param props.metric - Values with label, unit and mark.
 * @returns The titled chart.
 */
export function WeatherMetricChart({ metric }: { metric: WeatherMetric }) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const values = metric.data.flatMap((hour) =>
    hour.value === null ? [] : [hour.value],
  );
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
        <h3 className="text-sm font-semibold">{metric.label}</h3>
        <span className="text-muted-foreground">
          {t("reporting.weather.maximum", {
            value: formatQuantity(
              values.length ? Math.max(...values) : null,
              metric.unit,
              locale,
            ),
          })}
        </span>
      </div>
      <ChartContainer
        className="aspect-auto h-40 w-full"
        config={{ value: { label: metric.label, color: metric.color } }}
      >
        <ComposedChart accessibilityLayer data={metric.data}>
          <CartesianGrid vertical={false} />
          <XAxis
            axisLine={false}
            dataKey="time"
            minTickGap={24}
            tickLine={false}
          />
          <YAxis
            axisLine={false}
            tickFormatter={(value: number) => formatNumber(value, locale)}
            tickLine={false}
            unit={` ${metric.unit}`}
            width={80}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                valueFormatter={(value) =>
                  formatQuantity(Number(value), metric.unit, locale, 2)
                }
              />
            }
          />
          {metric.shape === "bar" ? (
            <Bar
              dataKey="value"
              fill="var(--color-value)"
              isAnimationActive={false}
              maxBarSize={32}
              radius={[4, 4, 0, 0]}
            />
          ) : (
            <Line
              dataKey="value"
              dot={false}
              isAnimationActive={false}
              stroke="var(--color-value)"
              strokeWidth={2}
              type="monotone"
            />
          )}
        </ComposedChart>
      </ChartContainer>
    </section>
  );
}
