import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/shared/components";
import {
  formatInstant,
  formatNumber,
  formatQuantity,
} from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import type { FleetBucket, FleetPeriod, FleetSystem } from "./useFleetOverview";

const COLOURS = 5;

const LABELS: Record<FleetPeriod, Intl.DateTimeFormatOptions> = {
  day: { hour: "2-digit", minute: "2-digit" },
  week: { weekday: "short", day: "numeric", month: "short" },
  month: { day: "numeric", month: "short" },
  year: { month: "short" },
};

/**
 * Stacks the measured energy of the active systems over time.
 *
 * Every system keeps its colour. With more systems than colours, the last
 * colour stands for all further systems together.
 *
 * @param props - Component properties.
 * @param props.buckets - Energy per system by time.
 * @param props.incomplete - Whether measured values are missing.
 * @param props.loading - Whether values are still being loaded.
 * @param props.period - Period shown.
 * @param props.systems - Active systems.
 * @param props.timezone - Timezone of the time axis.
 * @returns The chart with its legend, or a hint when nothing was measured.
 */
export function FleetYieldChart({
  buckets,
  incomplete,
  loading,
  period,
  systems,
  timezone,
}: {
  buckets: Map<number, FleetBucket>;
  incomplete: boolean;
  loading: boolean;
  period: FleetPeriod;
  systems: FleetSystem[];
  timezone: string;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const single = systems.length > COLOURS ? COLOURS - 1 : systems.length;
  const further = systems.slice(single);
  const series = [
    ...systems.slice(0, single).map(({ overview }) => ({
      label: overview.name,
      ids: [overview.id],
    })),
    ...(further.length > 0
      ? [
          {
            label: t("fleet.furtherSystems", { count: further.length }),
            ids: further.map(({ overview }) => overview.id),
          },
        ]
      : []),
  ].map((entry, index) => ({
    ...entry,
    key: `system${String(index)}`,
    color: `var(--chart-${String(index + 1)})`,
  }));
  const data = [...buckets]
    .toSorted(([a], [b]) => a - b)
    .map(([time, energies]) => ({
      time: formatInstant(time, locale, timezone, LABELS[period]),
      ...Object.fromEntries(
        series.map(({ ids, key }) => {
          const known = ids.flatMap((id) => energies[id] ?? []);
          return [
            key,
            known.length > 0
              ? known.reduce((sum, value) => sum + value, 0)
              : null,
          ];
        }),
      ),
    }));
  return (
    <div className="mt-4 rounded-lg border border-border p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{t(`fleet.chart.${period}`)}</h3>
        <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {series.map((entry) => (
            <li className="flex items-center gap-1.5" key={entry.key}>
              <span
                aria-hidden="true"
                className="size-2.5 rounded-sm"
                style={{ background: entry.color }}
              />
              {entry.label}
            </li>
          ))}
        </ul>
      </div>
      {data.length > 0 ? (
        <ChartContainer
          className="aspect-auto h-56 w-full"
          config={Object.fromEntries(
            series.map(({ color, key, label }) => [key, { color, label }]),
          )}
        >
          <BarChart accessibilityLayer data={data}>
            <CartesianGrid vertical={false} />
            <XAxis axisLine={false} dataKey="time" tickLine={false} />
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
            {series.map(({ key }) => (
              <Bar
                dataKey={key}
                fill={`var(--color-${key})`}
                isAnimationActive={false}
                key={key}
                maxBarSize={56}
                stackId="yield"
                stroke="var(--card)"
                strokeWidth={1}
              />
            ))}
          </BarChart>
        </ChartContainer>
      ) : (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {loading ? t("reporting.loading") : t("fleet.noEnergy")}
        </p>
      )}
      {incomplete && data.length > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {t("fleet.partial")}
        </p>
      ) : null}
    </div>
  );
}
