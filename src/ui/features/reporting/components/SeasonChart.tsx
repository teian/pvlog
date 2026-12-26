import { ChartKey } from "@/features/reporting/components/ChartKey";
import {
  energyValue,
  SEASONS,
  type MonthEnergy,
  type SeasonMode,
} from "@/features/reporting/utils/seasonalPeriods";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/shared/components";
import { formatMonth, formatNumber, formatQuantity } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

/**
 * Shows the energy of each month of the year in the colour of its season.
 *
 * @param props - Component properties.
 * @param props.mode - Average per measured day or sum.
 * @param props.months - Totals from January to December.
 * @returns The chart with its legend.
 */
export function SeasonChart({
  mode,
  months,
}: {
  mode: SeasonMode;
  months: MonthEnergy[];
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const label = t(`reporting.seasonal.mode.${mode}`);
  return (
    <>
      <ChartKey
        items={SEASONS.map((season) => ({
          label: t(`reporting.seasonal.seasons.${season.key}`),
          color: season.color,
        }))}
      />
      <ChartContainer
        className="aspect-auto h-60 w-full"
        config={{ energy: { label } }}
      >
        <BarChart
          accessibilityLayer
          data={months.map((month) => {
            const value = energyValue(month, mode);
            return {
              month: formatMonth(month.month, locale, "short"),
              energy: value === null ? null : value / 1000,
              fill: SEASONS.find((season) =>
                season.months.includes(month.month),
              )?.color,
            };
          })}
        >
          <CartesianGrid vertical={false} />
          <XAxis axisLine={false} dataKey="month" tickLine={false} />
          <YAxis
            axisLine={false}
            tickFormatter={(value: number) => formatNumber(value, locale)}
            tickLine={false}
            unit=" kWh"
            width={80}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                valueFormatter={(value) =>
                  formatQuantity(Number(value), "kWh", locale, 2)
                }
              />
            }
          />
          <Bar
            dataKey="energy"
            isAnimationActive={false}
            maxBarSize={56}
            radius={[4, 4, 0, 0]}
          />
        </BarChart>
      </ChartContainer>
      <p className="mt-1 text-xs text-muted-foreground">
        {t(`reporting.seasonal.chartNote.${mode}`)}
      </p>
    </>
  );
}
