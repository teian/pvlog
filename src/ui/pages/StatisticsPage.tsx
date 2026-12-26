import {
  measuredSpan,
  ReportToolbar,
  StatisticsReportView,
  statisticsTotals,
  statisticsYears,
  useSelectedPeriod,
  useStatisticsReport,
} from "@/features/reporting";
import { formatNumber } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import { ReportPageFrame } from "./ReportPageFrame";
import { useReportPage } from "./useReportPage";

/** Shows generation and consumption by month and year. @returns The statistics page. */
export function StatisticsPage() {
  const { i18n, t } = useTranslation();
  const context = useReportPage();
  const report = useStatisticsReport(context.systemId);
  const { system, today } = context;
  const span =
    report.data && system
      ? measuredSpan(report.data, today, system.lifecycle !== "active")
      : null;
  const years =
    report.data && system && span
      ? statisticsYears(report.data, span, system.timezone, today)
      : [];
  const { period, selectPeriod } = useSelectedPeriod(
    years.map((year) => year.year),
    years[0]?.year ?? "all",
  );
  const { measuredDays } = statisticsTotals(
    years.filter((year) => period === "all" || year.year === period),
  );
  return (
    <ReportPageFrame
      context={context}
      description={t("reporting.statistics.description")}
      query={report}
      title={t("reporting.statistics.title")}
      toolbar={
        <ReportToolbar
          onSelectSystem={context.selectSystem}
          periods={
            span
              ? {
                  period,
                  onSelect: selectPeriod,
                  years: years.map((year) => year.year),
                  runningYear: Number(today.slice(0, 4)),
                }
              : undefined
          }
          summary={
            span
              ? t("reporting.measuredDays", {
                  count: measuredDays,
                  value: formatNumber(measuredDays, i18n.language),
                })
              : undefined
          }
          systemId={context.systemId}
          systemIds={context.systemIds}
        />
      }
    >
      {span ? (
        <StatisticsReportView
          lastDate={span.lastDate}
          onSelectPeriod={selectPeriod}
          period={period}
          systemId={context.systemId}
          years={years}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("reporting.noMeasurements")}
        </p>
      )}
    </ReportPageFrame>
  );
}
