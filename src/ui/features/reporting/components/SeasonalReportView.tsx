import type { SeasonalReport } from "@/features/reporting/api/reportingApi";
import { ReportNotes } from "@/features/reporting/components/ReportNotes";
import { SeasonCards } from "@/features/reporting/components/SeasonCards";
import { SeasonChart } from "@/features/reporting/components/SeasonChart";
import { SeasonYearTable } from "@/features/reporting/components/SeasonYearTable";
import type { ReportPeriod } from "@/features/reporting/hooks/useSelectedPeriod";
import type { MeasuredSpan } from "@/features/reporting/utils/measuredSpan";
import {
  bestByAverage,
  energyValue,
  monthTotals,
  seasonTotals,
  spanYears,
  sumEnergyDays,
  type EnergyDays,
  type SeasonMode,
} from "@/features/reporting/utils/seasonalPeriods";
import { SegmentedControl, StatsGrid, ViewerPanel } from "@/shared/components";
import {
  formatEnergy,
  formatMonth,
  formatNumber,
  MISSING_VALUE,
} from "@/shared/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * Compares the generation of the meteorological seasons.
 *
 * @param props - Component properties.
 * @param props.onSelectPeriod - Opens another period.
 * @param props.period - One calendar year or all of them.
 * @param props.report - Seasonal report of the system.
 * @param props.runningYear - Current calendar year of the system.
 * @param props.span - Span of expected values.
 * @returns Key figures, season cards, monthly chart and year table.
 */
export function SeasonalReportView({
  onSelectPeriod,
  period,
  report,
  runningYear,
  span,
}: {
  onSelectPeriod: (period: ReportPeriod) => void;
  period: ReportPeriod;
  report: SeasonalReport;
  runningYear: number;
  span: MeasuredSpan;
}) {
  const { i18n, t } = useTranslation();
  const [mode, setMode] = useState<SeasonMode>("average");
  const locale = i18n.language;
  const years = spanYears(span);
  const months = monthTotals(report, span, period === "all" ? years : [period]);
  const seasons = seasonTotals(months);
  const total = sumEnergyDays(months);
  const bestSeason = bestByAverage(seasons);
  const bestMonth = bestByAverage(months);
  const perDay = (item: EnergyDays | null) =>
    item
      ? t("reporting.seasonal.perDay", {
          energy: formatEnergy(energyValue(item, "average"), locale),
        })
      : undefined;
  const range =
    period === "all"
      ? t("reporting.yearRange", { from: years.at(-1), to: years[0] })
      : t("reporting.calendarYear", { year: period });
  return (
    <>
      <ViewerPanel
        actions={
          <SegmentedControl
            ariaLabel={t("reporting.seasonal.modeLabel")}
            onValueChange={setMode}
            options={[
              { value: "average", label: t("reporting.seasonal.mode.average") },
              { value: "total", label: t("reporting.seasonal.mode.total") },
            ]}
            value={mode}
          />
        }
        description={t("reporting.seasonal.rangeDescription", { range })}
        title={t("reporting.seasonal.cardTitle")}
      >
        <div className="flex flex-col gap-4">
          <StatsGrid
            items={[
              {
                label: t("reporting.seasonal.mode.total"),
                value: formatEnergy(energyValue(total, "total"), locale),
                detail: t("reporting.measuredDays", {
                  count: total.measuredDays,
                  value: formatNumber(total.measuredDays, locale),
                }),
                accent: true,
              },
              {
                label: t("reporting.seasonal.mode.average"),
                value: formatEnergy(energyValue(total, "average"), locale),
                detail: t("reporting.statistics.inPeriod"),
              },
              {
                label: t("reporting.seasonal.bestSeason"),
                value: bestSeason
                  ? t(`reporting.seasonal.seasons.${bestSeason.season}`)
                  : MISSING_VALUE,
                detail: perDay(bestSeason),
              },
              {
                label: t("reporting.seasonal.bestMonth"),
                value: bestMonth
                  ? formatMonth(bestMonth.month, locale)
                  : MISSING_VALUE,
                detail: perDay(bestMonth),
              },
            ]}
          />
          <SeasonCards mode={mode} seasons={seasons} />
        </div>
      </ViewerPanel>
      <ViewerPanel
        description={range}
        title={t(`reporting.seasonal.chartTitle.${mode}`)}
      >
        <SeasonChart mode={mode} months={months} />
      </ViewerPanel>
      <ViewerPanel
        description={t(`reporting.seasonal.tableDescription.${mode}`)}
        flush
        title={t("reporting.yearComparison")}
      >
        <SeasonYearTable
          mode={mode}
          onSelectYear={onSelectPeriod}
          report={report}
          runningYear={runningYear}
          span={span}
          years={years}
        />
      </ViewerPanel>
      <ReportNotes
        notes={[
          t("reporting.seasonal.notes.seasons"),
          t("reporting.seasonal.notes.average"),
        ]}
        title={t("reporting.seasonal.notes.title")}
      />
    </>
  );
}
