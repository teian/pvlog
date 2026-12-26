import {
  bestCompletedYear,
  type StatisticsYear,
} from "@/features/reporting/utils/statisticsPeriods";
import { ViewerPanel } from "@/shared/components";
import { formatEnergy } from "@/shared/lib/format";
import { cn } from "@/shared/lib/utils";
import { useTranslation } from "react-i18next";

/**
 * Compares the generation of all years and opens the chosen one.
 *
 * @param props - Component properties.
 * @param props.onSelectYear - Opens a year.
 * @param props.selectedYear - Year currently shown.
 * @param props.years - Years with their totals, newest first.
 * @returns The comparison panel.
 */
export function YearComparison({
  onSelectYear,
  selectedYear,
  years,
}: {
  onSelectYear: (year: number) => void;
  selectedYear: number;
  years: StatisticsYear[];
}) {
  const { i18n, t } = useTranslation();
  const best = bestCompletedYear(years);
  const largest = Math.max(
    1,
    ...years.map((year) => year.generationEnergyWh ?? 0),
  );
  return (
    <ViewerPanel
      description={t("reporting.statistics.yearsDescription")}
      title={t("reporting.yearComparison")}
    >
      <div className="flex flex-col gap-1">
        {years.map((year) => (
          <button
            aria-pressed={year.year === selectedYear}
            className={cn(
              "grid grid-cols-[3.5rem_minmax(0,1fr)_5.5rem] items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              year.year === selectedYear ? "bg-accent" : "hover:bg-muted/50",
            )}
            key={year.year}
            onClick={() => {
              onSelectYear(year.year);
            }}
            type="button"
          >
            <span className="font-medium">
              {year.running
                ? t("reporting.statistics.runningMark", { year: year.year })
                : year.year}
            </span>
            <span className="h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-brand"
                style={{
                  width: `${String(((year.generationEnergyWh ?? 0) / largest) * 100)}%`,
                }}
              />
            </span>
            <strong className="text-right tabular-nums">
              {formatEnergy(year.generationEnergyWh, i18n.language)}
            </strong>
          </button>
        ))}
      </div>
      {years.some((year) => year.running) ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {t("reporting.statistics.runningNote")}
        </p>
      ) : null}
      {best ? (
        <div className="mt-3 flex flex-col gap-1 rounded-md bg-muted/40 px-3 py-2">
          <span className="text-xs text-muted-foreground">
            {t("reporting.statistics.bestYear")}
          </span>
          <strong className="text-lg">{best.year}</strong>
          <span className="text-xs text-muted-foreground">
            {t("reporting.statistics.bestYearEnergy", {
              energy: formatEnergy(best.generationEnergyWh, i18n.language),
            })}
          </span>
        </div>
      ) : null}
    </ViewerPanel>
  );
}
