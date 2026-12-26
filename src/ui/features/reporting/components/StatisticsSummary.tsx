import {
  dayCoverage,
  type StatisticsTotals,
} from "@/features/reporting/utils/statisticsPeriods";
import { StatsGrid, Switch, ViewerPanel } from "@/shared/components";
import {
  formatChange,
  formatEnergy,
  formatNumber,
  formatPercent,
  formatPower,
} from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/** State of the comparison with the prior year. */
export interface ComparisonControl {
  active: boolean;
  /** Relative change of the generation, null while unknown. */
  change: number | null;
  onToggle: (active: boolean) => void;
}

/**
 * Shows the key figures of the chosen period.
 *
 * @param props - Component properties.
 * @param props.comparison - Prior-year comparison, or null when there is no prior year.
 * @param props.description - Period the figures cover.
 * @param props.totals - Totals of the period.
 * @returns The summary panel.
 */
export function StatisticsSummary({
  comparison,
  description,
  totals,
}: {
  comparison: ComparisonControl | null;
  description: string;
  totals: StatisticsTotals;
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const generationDetail =
    comparison?.active && comparison.change !== null
      ? t("reporting.statistics.change", {
          change: formatChange(comparison.change, locale),
        })
      : comparison?.active
        ? t("reporting.statistics.noPriorYear")
        : t("reporting.statistics.inPeriod");
  return (
    <ViewerPanel
      actions={
        comparison ? (
          <label className="flex items-center gap-2 text-xs">
            <Switch
              checked={comparison.active}
              onCheckedChange={comparison.onToggle}
              size="sm"
            />
            {t("reporting.statistics.compare")}
          </label>
        ) : undefined
      }
      description={description}
      title={t("reporting.statistics.summary")}
    >
      <StatsGrid
        items={[
          {
            label: t("reporting.statistics.totalGeneration"),
            value: formatEnergy(totals.generationEnergyWh, locale),
            detail: generationDetail,
            accent: true,
          },
          {
            label: t("reporting.statistics.totalConsumption"),
            value: formatEnergy(totals.consumptionEnergyWh, locale),
            detail:
              totals.consumptionEnergyWh === null
                ? t("reporting.statistics.noConsumption")
                : t("reporting.statistics.measuredConsumption"),
          },
          {
            label: t("reporting.statistics.peak"),
            value: formatPower(totals.peakGenerationPowerWatts, locale),
            detail: t("reporting.statistics.peakDetail"),
          },
          {
            label: t("reporting.statistics.coverage"),
            value: formatPercent(dayCoverage(totals), locale),
            detail: t("reporting.statistics.coverageDetail", {
              measured: formatNumber(totals.measuredDays, locale),
              expected: formatNumber(totals.expectedDays, locale),
            }),
          },
        ]}
      />
    </ViewerPanel>
  );
}
