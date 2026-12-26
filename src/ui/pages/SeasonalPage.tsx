import {
  measuredSpan,
  ReportToolbar,
  SeasonalReportView,
  spanYears,
  useSeasonalReport,
  useSelectedPeriod,
} from "@/features/reporting";
import { useTranslation } from "react-i18next";
import { ReportPageFrame } from "./ReportPageFrame";
import { useReportPage } from "./useReportPage";

/** Compares generation by meteorological season. @returns The seasons page. */
export function SeasonalPage() {
  const { t } = useTranslation();
  const context = useReportPage();
  const report = useSeasonalReport(context.systemId);
  const { system, today } = context;
  const span =
    report.data && system
      ? measuredSpan(report.data, today, system.lifecycle !== "active")
      : null;
  const years = span ? spanYears(span) : [];
  const { period, selectPeriod } = useSelectedPeriod(years, "all");
  const runningYear = Number(today.slice(0, 4));
  return (
    <ReportPageFrame
      context={context}
      description={t("reporting.seasonal.description")}
      query={report}
      title={t("reporting.seasonal.title")}
      toolbar={
        <ReportToolbar
          onSelectSystem={context.selectSystem}
          periods={
            span
              ? { period, onSelect: selectPeriod, years, runningYear }
              : undefined
          }
          systemId={context.systemId}
          systemIds={context.systemIds}
        />
      }
    >
      {span && report.data ? (
        <SeasonalReportView
          onSelectPeriod={selectPeriod}
          period={period}
          report={report.data}
          runningYear={runningYear}
          span={span}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("reporting.noMeasurements")}
        </p>
      )}
    </ReportPageFrame>
  );
}
