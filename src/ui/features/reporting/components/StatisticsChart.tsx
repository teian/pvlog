import { ChartKey } from "@/features/reporting/components/ChartKey";
import type { StatisticsRow } from "@/features/reporting/utils/statisticsPeriods";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/shared/components";
import { formatMonth, formatNumber, formatQuantity } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from "recharts";

const GENERATION = "var(--brand)";
const CONSUMPTION = "var(--primary)";
const PRIOR = "var(--muted-foreground)";

/**
 * Shows generation and consumption per period, with the generation of the
 * prior year as a line when it is compared.
 *
 * @param props - Component properties.
 * @param props.priorEnergy - Prior generation per month, or null without comparison.
 * @param props.rows - Months or years in chronological order.
 * @returns The chart with its legend.
 */
export function StatisticsChart({
  priorEnergy,
  rows,
}: {
  priorEnergy: Map<number, number> | null;
  rows: StatisticsRow[];
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const withConsumption = rows.some((row) => row.consumptionEnergyWh !== null);
  const largest = Math.max(
    0,
    ...rows.flatMap((row) => [
      row.generationEnergyWh ?? 0,
      row.consumptionEnergyWh ?? 0,
    ]),
    ...(priorEnergy?.values() ?? []),
  );
  const [divisor, unit] =
    largest >= 10_000_000 ? [1_000_000, "MWh"] : [1000, "kWh"];
  const scaled = (value: number | null | undefined) =>
    value === null || value === undefined ? null : value / divisor;
  const data = rows.map((row) => ({
    period:
      row.month === null
        ? String(row.year)
        : formatMonth(row.month, locale, "short"),
    generation: scaled(row.generationEnergyWh),
    consumption: scaled(row.consumptionEnergyWh),
    prior: row.month === null ? null : scaled(priorEnergy?.get(row.month)),
  }));
  return (
    <>
      <ChartKey
        items={[
          { label: t("reporting.generation"), color: GENERATION },
          ...(withConsumption
            ? [{ label: t("reporting.consumption"), color: CONSUMPTION }]
            : []),
          ...(priorEnergy
            ? [
                {
                  label: t("reporting.statistics.priorYear"),
                  color: PRIOR,
                  shape: "line" as const,
                },
              ]
            : []),
        ]}
      />
      <ChartContainer
        className="aspect-auto h-60 w-full"
        config={{
          generation: { label: t("reporting.generation"), color: GENERATION },
          consumption: {
            label: t("reporting.consumption"),
            color: CONSUMPTION,
          },
          prior: { label: t("reporting.statistics.priorYear"), color: PRIOR },
        }}
      >
        <ComposedChart accessibilityLayer barGap={2} data={data}>
          <CartesianGrid vertical={false} />
          <XAxis axisLine={false} dataKey="period" tickLine={false} />
          <YAxis
            axisLine={false}
            tickFormatter={(value: number) => formatNumber(value, locale)}
            tickLine={false}
            unit={` ${unit}`}
            width={80}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                valueFormatter={(value) =>
                  formatQuantity(Number(value), unit, locale, 2)
                }
              />
            }
          />
          <Bar
            dataKey="generation"
            fill="var(--color-generation)"
            isAnimationActive={false}
            maxBarSize={48}
            radius={[4, 4, 0, 0]}
          />
          {withConsumption ? (
            <Bar
              dataKey="consumption"
              fill="var(--color-consumption)"
              isAnimationActive={false}
              maxBarSize={48}
              radius={[4, 4, 0, 0]}
            />
          ) : null}
          {priorEnergy ? (
            <Line
              dataKey="prior"
              dot={{ r: 3 }}
              isAnimationActive={false}
              stroke="var(--color-prior)"
              strokeDasharray="5 4"
              strokeWidth={2}
            />
          ) : null}
        </ComposedChart>
      </ChartContainer>
    </>
  );
}
