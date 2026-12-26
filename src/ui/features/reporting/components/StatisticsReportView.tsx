import { ReportNotes } from "@/features/reporting/components/ReportNotes";
import { StatisticsChart } from "@/features/reporting/components/StatisticsChart";
import { StatisticsSummary } from "@/features/reporting/components/StatisticsSummary";
import { StatisticsTable } from "@/features/reporting/components/StatisticsTable";
import { YearComparison } from "@/features/reporting/components/YearComparison";
import { usePriorYear } from "@/features/reporting/hooks/usePriorYear";
import type { ReportPeriod } from "@/features/reporting/hooks/useSelectedPeriod";
import { statisticsCsv } from "@/features/reporting/utils/statisticsCsv";
import {
  statisticsTotals,
  type StatisticsYear,
} from "@/features/reporting/utils/statisticsPeriods";
import { Button, ViewerPanel } from "@/shared/components";
import { cn } from "@/shared/lib/utils";
import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** Hands a text to the browser as a file. */
function downloadCsv(text: string, name: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/**
 * Shows the long-term statistics of a system for one year or all years.
 *
 * @param props - Component properties.
 * @param props.lastDate - Last local date values are expected for.
 * @param props.onSelectPeriod - Opens another period.
 * @param props.period - Period to show.
 * @param props.systemId - System the statistics describe.
 * @param props.years - Statistics per calendar year, newest first.
 * @returns Key figures, chart, table and year comparison.
 */
export function StatisticsReportView({
  lastDate,
  onSelectPeriod,
  period,
  systemId,
  years,
}: {
  lastDate: string;
  onSelectPeriod: (period: ReportPeriod) => void;
  period: ReportPeriod;
  systemId: string;
  years: StatisticsYear[];
}) {
  const { i18n, t } = useTranslation();
  const [compare, setCompare] = useState(false);
  const all = period === "all";
  const year = years.find((entry) => entry.year === period);
  const rows = all ? years.toReversed() : (year?.months ?? []);
  const totals = statisticsTotals(rows);
  const prior = usePriorYear(systemId, years, period, lastDate, compare);
  const range = all
    ? t("reporting.yearRange", {
        from: years.at(-1)?.year,
        to: years[0]?.year,
      })
    : t(year?.running ? "reporting.runningYear" : "reporting.calendarYear", {
        year: period,
      });
  const exportCsv = () => {
    downloadCsv(
      statisticsCsv(
        rows,
        {
          period: t("reporting.period"),
          generation: t("reporting.statistics.csv.generation"),
          consumption: t("reporting.statistics.csv.consumption"),
          peak: t("reporting.statistics.csv.peak"),
          coverage: t("reporting.statistics.csv.coverage"),
        },
        i18n.language,
      ),
      `pvlog-${t("reporting.statistics.csv.file")}-${String(period)}.csv`,
    );
  };
  return (
    <>
      <StatisticsSummary
        comparison={
          prior.available
            ? { active: compare, change: prior.change, onToggle: setCompare }
            : null
        }
        description={range}
        totals={totals}
      />
      <ViewerPanel
        description={
          prior.energyByMonth
            ? t("reporting.statistics.chartCompared")
            : t("reporting.statistics.chartDescription")
        }
        title={t(
          all
            ? "reporting.statistics.balancePerYear"
            : "reporting.statistics.balancePerMonth",
        )}
      >
        <StatisticsChart priorEnergy={prior.energyByMonth} rows={rows} />
      </ViewerPanel>
      <div
        className={cn(
          "grid gap-3",
          !all && "xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]",
        )}
      >
        <ViewerPanel
          actions={
            <Button onClick={exportCsv} size="sm" variant="outline">
              <DownloadIcon data-icon="inline-start" />
              {t("reporting.statistics.csv.export")}
            </Button>
          }
          description={range}
          flush
          title={t(
            all
              ? "reporting.statistics.valuesPerYear"
              : "reporting.statistics.valuesPerMonth",
          )}
        >
          <StatisticsTable
            onSelectYear={onSelectPeriod}
            rows={rows}
            totals={totals}
          />
        </ViewerPanel>
        {all ? null : (
          <YearComparison
            onSelectYear={onSelectPeriod}
            selectedYear={period}
            years={years}
          />
        )}
      </div>
      <ReportNotes
        notes={[
          t("reporting.statistics.notes.coverage"),
          t("reporting.statistics.notes.running"),
        ]}
        title={t("reporting.statistics.notes.title")}
      />
    </>
  );
}
