import { useGenerationBetween } from "@/features/reporting/hooks/useReporting";
import type { ReportPeriod } from "@/features/reporting/hooks/useSelectedPeriod";
import {
  firstDateOfMonth,
  lastDateOfMonth,
} from "@/features/reporting/utils/measuredSpan";
import {
  comparePriorYear,
  type StatisticsYear,
} from "@/features/reporting/utils/statisticsPeriods";

/** Days of the prior year that correspond to the running month so far. */
function priorMonthToDate(lastDate: string) {
  const year = Number(lastDate.slice(0, 4)) - 1;
  const month = Number(lastDate.slice(5, 7));
  const end = lastDateOfMonth(year, month);
  const sameDay = `${end.slice(0, 8)}${lastDate.slice(8)}`;
  // The 29th of February exists in leap years only.
  return {
    from: firstDateOfMonth(year, month),
    to: sameDay < end ? sameDay : end,
  };
}

/**
 * Compares the shown year with the year before.
 *
 * @param systemId - System the statistics describe.
 * @param years - Statistics per calendar year.
 * @param period - Period shown.
 * @param lastDate - Last local date values are expected for.
 * @param active - Whether the comparison is turned on.
 * @returns Whether a prior year exists, its generation per month and the change.
 */
export function usePriorYear(
  systemId: string,
  years: StatisticsYear[],
  period: ReportPeriod,
  lastDate: string,
  active: boolean,
) {
  const year = years.find((entry) => entry.year === period);
  const prior = years.find(
    (entry) => period !== "all" && entry.year === period - 1,
  );
  const enabled = active && year !== undefined && prior !== undefined;
  const runningMonth = year?.months.some((month) => month.running) ?? false;
  const partial = useGenerationBetween(
    systemId,
    enabled && runningMonth ? priorMonthToDate(lastDate) : null,
  );
  const comparison = enabled
    ? comparePriorYear(year.months, prior.months, partial.data ?? null)
    : null;
  return {
    available: prior !== undefined,
    energyByMonth: comparison?.energyByMonth ?? null,
    change: comparison?.change ?? null,
  };
}
