import type { YieldRow } from "@/features/charts/hooks/usePlantYield";
import type { PlantPeriod } from "@/features/charts/utils/plantPeriod";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/shared/components";
import { axisTicks, formatNumber, formatQuantity } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

/** Weather data with a known timestamp, from a stored forecast run. */
export interface PlantWeatherPoint {
  intervalStartEpochMillis: number;
  ambientTemperatureMillicelsius: number | null;
  cloudCoverBasisPoints: number | null;
}

/** Day power and accumulating energy, or daily/monthly generation bars. */
export function PlantYieldChart({
  rows,
  previous,
  period,
  timezone,
  compare,
  weather,
  weatherPoints,
  previousOffset,
  onSelectDate,
}: {
  rows: YieldRow[];
  previous: YieldRow[];
  period: PlantPeriod;
  timezone: string;
  compare: boolean;
  weather: boolean;
  weatherPoints: PlantWeatherPoint[];
  previousOffset: number;
  onSelectDate: (timestamp: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const day = period === "day";
  const prior = new Map(
    previous.map((row) => [
      row.timestamp + previousOffset,
      day ? row.power : row.energy,
    ]),
  );
  const data = rows
    .filter((row) => row.power !== null || row.energy !== null)
    .map((row) => ({
      ...row,
      previous: compare ? (prior.get(row.timestamp) ?? null) : null,
    }));
  const format = new Intl.DateTimeFormat(i18n.language, {
    timeZone: timezone,
    ...(day
      ? { hour: "2-digit", minute: "2-digit" }
      : period === "year"
        ? { month: "short" }
        : { day: "numeric", month: "short" }),
  });
  const first = data[0]?.timestamp ?? 0;
  const last = data.at(-1)?.timestamp ?? first;
  const peak = Math.max(
    0,
    ...data.flatMap((row) =>
      [day ? row.power : row.energy, row.previous].filter(
        (value): value is number => value !== null,
      ),
    ),
  );
  const energyMax = Math.max(
    0.01,
    ...data.flatMap((row) => (row.cumulative === null ? [] : [row.cumulative])),
  );
  const minimum = Math.min(
    0,
    ...data.flatMap((row) =>
      [day ? row.power : row.energy, row.previous].filter(
        (value): value is number => value !== null,
      ),
    ),
  );
  const powerValues = data.flatMap((row) =>
    row.power === null ? [] : [row.power],
  );
  const averagePower = powerValues.length
    ? powerValues.reduce((sum, value) => sum + value, 0) / powerValues.length
    : null;
  const ticks = axisTicks(minimum, peak, day ? 1 : 0.1);
  const hourTicks = Array.from(
    {
      length: Math.max(
        0,
        Math.floor(last / 3600000) - Math.ceil(first / 3600000) + 1,
      ),
    },
    (_, index) => (Math.ceil(first / 3600000) + index) * 3600000,
  );
  const markers = weather
    ? weatherPoints.filter(
        (point) =>
          point.intervalStartEpochMillis >= first &&
          point.intervalStartEpochMillis <= last,
      )
    : [];
  const measured =
    weather && markers.length === 0
      ? rows
          .filter(
            (row) =>
              row.temperature !== null &&
              row.timestamp >= first &&
              row.timestamp <= last,
          )
          .filter(
            (_, index) =>
              index % Math.max(1, Math.floor(data.length / 24)) === 0,
          )
      : [];
  const isEmpty = data.length === 0;
  return (
    <div className="relative min-w-0">
      <div className="flex justify-between px-10 text-[11px] text-muted-foreground">
        <span>
          {day ? t("plantData.powerAxis") : t("plantData.energyAxis")}
        </span>
        {day ? <span>{t("plantData.energyAxis")}</span> : null}
      </div>
      {!isEmpty ? (
        <>
          <ChartContainer
            className="aspect-auto h-[274px] w-full"
            config={{
              power: { label: t("plantData.power"), color: "var(--primary)" },
              cumulative: {
                label: t("plantData.cumulative"),
                color: "var(--brand)",
              },
              energy: { label: t("fleet.energy"), color: "var(--primary)" },
              previous: {
                label: t("plantData.previous"),
                color: "var(--muted-foreground)",
              },
            }}
          >
            <ComposedChart
              accessibilityLayer
              data={data}
              margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient
                  id="plant-power-fill"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor="var(--color-power)"
                    stopOpacity={0.22}
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--color-power)"
                    stopOpacity={0.03}
                  />
                </linearGradient>
                <linearGradient
                  id="plant-cumulative-fill"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor="var(--color-cumulative)"
                    stopOpacity={0.2}
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--color-cumulative)"
                    stopOpacity={0.03}
                  />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="timestamp"
                tickFormatter={(value) => format.format(value)}
                tickLine={false}
                axisLine={false}
                minTickGap={30}
                {...(day && first < last
                  ? {
                      type: "number" as const,
                      domain: [first, last],
                      ticks: hourTicks,
                    }
                  : {})}
              />
              <YAxis
                yAxisId="primary"
                tickLine={false}
                axisLine={false}
                width={46}
                ticks={ticks}
                domain={[ticks[0] ?? 0, ticks.at(-1) ?? 1]}
                tickFormatter={(value) =>
                  formatNumber(Number(value), i18n.language)
                }
              />
              {day ? (
                <YAxis
                  yAxisId="energy"
                  orientation="right"
                  tickLine={false}
                  axisLine={false}
                  width={46}
                  domain={[0, energyMax]}
                  tick={false}
                />
              ) : null}
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    className="min-w-[11rem]"
                    labelFormatter={(value) => format.format(Number(value))}
                    valueFormatter={(value, key) => {
                      const numeric =
                        typeof value === "number" ? value : Number(value);
                      if (!Number.isFinite(numeric)) return String(value);
                      const energy =
                        key === "cumulative" ||
                        (key === "energy" && !day) ||
                        (key === "previous" && !day);
                      return formatQuantity(
                        numeric,
                        energy ? "kWh" : "W",
                        i18n.language,
                        energy ? 2 : 0,
                      );
                    }}
                  />
                }
              />
              {day ? (
                <Area
                  yAxisId="primary"
                  dataKey="power"
                  stroke="var(--color-power)"
                  fill="url(#plant-power-fill)"
                  strokeWidth={2.5}
                  type="monotone"
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ) : (
                <Bar
                  yAxisId="primary"
                  dataKey="energy"
                  fill="var(--color-energy)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={58}
                  isAnimationActive={false}
                  onClick={(_entry, index) => {
                    const point = data[index];
                    if (point) onSelectDate(point.timestamp);
                  }}
                />
              )}
              {day && averagePower !== null && averagePower > 0 ? (
                <ReferenceLine
                  yAxisId="primary"
                  y={averagePower}
                  stroke="var(--muted-foreground)"
                  strokeWidth={1.25}
                  strokeDasharray="6 4"
                  label={{
                    value: t("plantData.averageReference", {
                      value: formatNumber(averagePower, i18n.language, 0),
                    }),
                    position: "insideBottomRight",
                    fill: "var(--muted-foreground)",
                    fontSize: 11,
                  }}
                />
              ) : null}
              {day ? (
                <Area
                  yAxisId="energy"
                  dataKey="cumulative"
                  connectNulls
                  stroke="var(--color-cumulative)"
                  fill="url(#plant-cumulative-fill)"
                  strokeWidth={2}
                  type="monotone"
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ) : null}
              {compare ? (
                <Line
                  yAxisId="primary"
                  dataKey="previous"
                  stroke="var(--color-previous)"
                  strokeDasharray="5 4"
                  type="monotone"
                  connectNulls
                  dot={false}
                  isAnimationActive={false}
                />
              ) : null}
            </ComposedChart>
          </ChartContainer>
          {markers.length || measured.length ? (
            <div
              className="pointer-events-none absolute top-7 right-[46px] left-[46px] text-[10px] text-muted-foreground"
              aria-hidden="true"
            >
              {markers.length
                ? markers
                    .filter(
                      (_, index) =>
                        index % Math.max(1, Math.ceil(markers.length / 24)) ===
                        0,
                    )
                    .map((point) => (
                      <span
                        key={point.intervalStartEpochMillis}
                        className="absolute flex -translate-x-1/2 flex-col items-center"
                        style={{
                          left: `${((point.intervalStartEpochMillis - first) / Math.max(1, last - first)) * 100}%`,
                        }}
                      >
                        <span>
                          {point.cloudCoverBasisPoints === null
                            ? ""
                            : point.cloudCoverBasisPoints < 2500
                              ? "☀️"
                              : point.cloudCoverBasisPoints < 7500
                                ? "🌤️"
                                : "☁️"}
                        </span>
                        {point.ambientTemperatureMillicelsius === null
                          ? null
                          : `${Math.round(point.ambientTemperatureMillicelsius / 1000)}°`}
                      </span>
                    ))
                : measured.map((row) => (
                    <span
                      key={row.timestamp}
                      className="absolute -translate-x-1/2"
                      style={{
                        left: `${((row.timestamp - first) / Math.max(1, last - first)) * 100}%`,
                      }}
                    >
                      {Math.round(row.temperature ?? 0)}°
                    </span>
                  ))}
            </div>
          ) : null}
        </>
      ) : (
        <div className="flex h-[274px] items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
          {t("charts.noData")}
        </div>
      )}
    </div>
  );
}
