import type { usePlantYield } from "@/features/charts/hooks/usePlantYield";
import type { PlantPeriod } from "@/features/charts/utils/plantPeriod";
import { StatsGrid } from "@/shared/components";
import { formatChange, formatNumber } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/** Four measurement KPIs shown above the plant chart. */
export function PlantYieldStats({
  data,
  period,
  current,
  timezone,
}: {
  data: ReturnType<typeof usePlantYield>;
  period: PlantPeriod;
  current: boolean;
  timezone: string;
}) {
  const { t, i18n } = useTranslation();
  const day = period === "day";
  const dateFormatter = new Intl.DateTimeFormat(i18n.language, {
    timeZone: timezone,
    dateStyle: "long",
  });
  const format = (value: number | null, digits = 2) =>
    formatNumber(value, i18n.language, digits);
  const summary = data.summary,
    before = data.previousSummary.energy;
  const difference =
    summary.energy !== null && before !== null && before > 0
      ? summary.energy / before - 1
      : null;
  const items = [
    {
      label: day ? t("fleet.energy") : t("plantData.totalYield"),
      value: format(summary.energy),
      unit: "kWh",
      accent: true,
      detail: current ? t("plantData.toLastReading") : t("plantData.inPeriod"),
    },
    ...(day
      ? [
          {
            label: t("reporting.statistics.peak"),
            value: format(summary.peak, 0),
            unit: "W",
            detail: t(
              data.powerResolution === "raw"
                ? "plantData.highest"
                : "plantData.highestInterval",
            ),
          },
          {
            label: t("plantData.averagePower"),
            value: format(summary.average, 0),
            unit: "W",
            detail: t("plantData.inPeriod"),
          },
        ]
      : [
          {
            label: t(
              period === "year"
                ? "plantData.averageMonth"
                : "plantData.averageDay",
            ),
            value: format(
              summary.energy === null || !summary.count
                ? null
                : summary.energy / summary.count,
            ),
            unit: "kWh",
            detail: t("plantData.buckets", { count: summary.count }),
          },
          {
            label: t(
              period === "year" ? "plantData.bestMonth" : "plantData.bestDay",
            ),
            value: format(summary.best?.energy ?? null),
            unit: "kWh",
            detail: summary.best
              ? dateFormatter.format(summary.best.timestamp)
              : undefined,
          },
        ]),
    {
      label: t(`plantData.change.${period}`),
      value: formatChange(difference, i18n.language),
      valueClassName:
        difference === null
          ? undefined
          : difference < 0
            ? "text-destructive"
            : "text-success",
      detail:
        before === null
          ? undefined
          : t(
              current
                ? `plantData.previousSoFar.${period}`
                : "plantData.previousValue",
              { value: format(before) },
            ),
    },
  ];
  return (
    <div className="border-b border-border px-4 py-3 sm:px-5">
      <StatsGrid items={items} />
    </div>
  );
}
