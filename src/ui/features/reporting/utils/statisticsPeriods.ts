import type { StatisticsReport } from "@/features/reporting/api/reportingApi";
import { localDate } from "@/shared/lib/format";
import {
  expectedDays,
  firstDateOfMonth,
  lastDateOfMonth,
  type MeasuredSpan,
} from "./measuredSpan";

/** Energy, peak power and measured days of a period. */
export interface StatisticsTotals {
  generationEnergyWh: number | null;
  consumptionEnergyWh: number | null;
  peakGenerationPowerWatts: number | null;
  measuredDays: number;
  expectedDays: number;
}

/**
 * One month or one year of the statistics.
 *
 * @property month - Month from 1 to 12, or null when the row stands for a year.
 * @property running - Whether the period contains the current date.
 */
export interface StatisticsRow extends StatisticsTotals {
  year: number;
  month: number | null;
  running: boolean;
}

/** Statistics of one calendar year with its months. */
export interface StatisticsYear extends StatisticsRow {
  months: StatisticsRow[];
}

/** Comparison of a year's generation with the year before. */
export interface PriorYearComparison {
  /** Generation of the prior year per month from 1 to 12. */
  energyByMonth: Map<number, number>;
  /** Relative change over the months measured in both years. */
  change: number | null;
}

const add = (sum: number | null, value: number | null) =>
  value === null ? sum : (sum ?? 0) + value;

const highest = (peak: number | null, value: number | null) =>
  value === null ? peak : Math.max(peak ?? value, value);

/**
 * Adds up rows; a value that no row reports stays missing.
 *
 * @param rows - Months or years to add up.
 * @returns Totals with the highest peak power.
 */
export function statisticsTotals(rows: StatisticsTotals[]): StatisticsTotals {
  return rows.reduce<StatisticsTotals>(
    (total, row) => ({
      generationEnergyWh: add(total.generationEnergyWh, row.generationEnergyWh),
      consumptionEnergyWh: add(
        total.consumptionEnergyWh,
        row.consumptionEnergyWh,
      ),
      peakGenerationPowerWatts: highest(
        total.peakGenerationPowerWatts,
        row.peakGenerationPowerWatts,
      ),
      measuredDays: total.measuredDays + row.measuredDays,
      expectedDays: total.expectedDays + row.expectedDays,
    }),
    {
      generationEnergyWh: null,
      consumptionEnergyWh: null,
      peakGenerationPowerWatts: null,
      measuredDays: 0,
      expectedDays: 0,
    },
  );
}

/**
 * Share of expected days that report a value.
 *
 * @param totals - Measured and expected days of a period.
 * @returns A share between 0 and 1, or null when no value was expected.
 */
export function dayCoverage(
  totals: Pick<StatisticsTotals, "measuredDays" | "expectedDays">,
): number | null {
  return totals.expectedDays > 0
    ? Math.min(1, totals.measuredDays / totals.expectedDays)
    : null;
}

/**
 * Arranges the monthly statistics by calendar year, newest year first.
 *
 * Months without a value within the span of the system are listed as missing.
 *
 * @param report - Statistics as the API returns them.
 * @param span - Span of expected values.
 * @param timezone - Timezone of the system, which bounds its months.
 * @param today - Current local date of the system.
 * @returns Every calendar year of the span.
 */
export function statisticsYears(
  report: Pick<StatisticsReport, "monthly">,
  span: MeasuredSpan,
  timezone: string,
  today: string,
): StatisticsYear[] {
  const measured = new Map(
    report.monthly.map((month) => [
      localDate(month.bucketStartEpochMillis, timezone).slice(0, 7),
      month,
    ]),
  );
  const firstYear = Number(span.firstDate.slice(0, 4));
  const lastYear = Number(span.lastDate.slice(0, 4));
  return Array.from({ length: lastYear - firstYear + 1 }, (_, index) => {
    const year = lastYear - index;
    const months = Array.from({ length: 12 }, (_unused, monthIndex) => {
      const month = monthIndex + 1;
      const from = firstDateOfMonth(year, month);
      const key = from.slice(0, 7);
      const values = measured.get(key);
      return {
        year,
        month,
        running: today.startsWith(key),
        generationEnergyWh: values?.generationEnergyWh ?? null,
        consumptionEnergyWh: values?.consumptionEnergyWh ?? null,
        peakGenerationPowerWatts: values?.peakGenerationPowerWatts ?? null,
        measuredDays: values?.measuredDays ?? 0,
        expectedDays: expectedDays(span, from, lastDateOfMonth(year, month)),
      };
    }).filter((month) => month.expectedDays > 0);
    return {
      year,
      month: null,
      running: today.startsWith(String(year)),
      ...statisticsTotals(months),
      months,
    };
  });
}

/**
 * Compares the generation of a year with the same months of the year before.
 *
 * The running month is compared up to the same day, whose energy the caller
 * supplies. Months without a value in one of the two years are left out of the
 * change, so that a later start of the system does not look like growth.
 *
 * @param months - Months of the shown year.
 * @param priorMonths - Months of the year before.
 * @param partialEnergyWh - Prior generation up to the same day of the running month.
 * @returns Prior generation per month and the relative change.
 */
export function comparePriorYear(
  months: StatisticsRow[],
  priorMonths: StatisticsRow[],
  partialEnergyWh: number | null,
): PriorYearComparison {
  const energyByMonth = new Map<number, number>();
  let current = 0;
  let prior = 0;
  for (const month of months) {
    if (month.month === null) continue;
    const priorEnergy = month.running
      ? partialEnergyWh
      : (priorMonths.find((entry) => entry.month === month.month)
          ?.generationEnergyWh ?? null);
    if (priorEnergy === null) continue;
    energyByMonth.set(month.month, priorEnergy);
    if (month.generationEnergyWh === null) continue;
    current += month.generationEnergyWh;
    prior += priorEnergy;
  }
  return { energyByMonth, change: prior > 0 ? current / prior - 1 : null };
}

/**
 * Finds the completed year with the highest generation.
 *
 * @param years - Years of the system.
 * @returns The best year, or null when none is complete.
 */
export function bestCompletedYear(
  years: StatisticsYear[],
): StatisticsYear | null {
  return years
    .filter((year) => !year.running && year.generationEnergyWh !== null)
    .reduce<StatisticsYear | null>(
      (best, year) =>
        best === null ||
        (year.generationEnergyWh ?? 0) > (best.generationEnergyWh ?? 0)
          ? year
          : best,
      null,
    );
}
