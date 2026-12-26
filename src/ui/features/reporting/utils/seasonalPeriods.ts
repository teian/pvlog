import type { SeasonalReport } from "@/features/reporting/api/reportingApi";
import {
  expectedDays,
  firstDateOfMonth,
  lastDateOfMonth,
  type MeasuredSpan,
} from "./measuredSpan";

/** Meteorological season. */
export type SeasonKey = "winter" | "spring" | "summer" | "autumn";

/** Whether values are shown per measured day or as a sum. */
export type SeasonMode = "average" | "total";

/** Meteorological seasons with their months from 1 to 12. */
export const SEASONS: { key: SeasonKey; months: number[]; color: string }[] = [
  { key: "winter", months: [12, 1, 2], color: "var(--season-winter)" },
  { key: "spring", months: [3, 4, 5], color: "var(--season-spring)" },
  { key: "summer", months: [6, 7, 8], color: "var(--season-summer)" },
  { key: "autumn", months: [9, 10, 11], color: "var(--season-autumn)" },
];

/** Generated energy with the days it was measured on. */
export interface EnergyDays {
  energyWh: number;
  measuredDays: number;
  expectedDays: number;
}

/** Energy of a calendar month, summed over the chosen years. */
export interface MonthEnergy extends EnergyDays {
  month: number;
}

/** Energy of a season, summed over the chosen years. */
export interface SeasonEnergy extends EnergyDays {
  season: SeasonKey;
}

/**
 * Lists the calendar years of a span, newest first.
 *
 * @param span - Span of expected values.
 * @returns Every year from the last to the first.
 */
export function spanYears(span: MeasuredSpan): number[] {
  const first = Number(span.firstDate.slice(0, 4));
  const last = Number(span.lastDate.slice(0, 4));
  return Array.from({ length: last - first + 1 }, (_, index) => last - index);
}

/**
 * Adds up energy and days.
 *
 * @param items - Months or seasons.
 * @returns Their sums.
 */
export function sumEnergyDays(items: EnergyDays[]): EnergyDays {
  return items.reduce<EnergyDays>(
    (sum, item) => ({
      energyWh: sum.energyWh + item.energyWh,
      measuredDays: sum.measuredDays + item.measuredDays,
      expectedDays: sum.expectedDays + item.expectedDays,
    }),
    { energyWh: 0, measuredDays: 0, expectedDays: 0 },
  );
}

/**
 * Sums each month of the year over the chosen calendar years.
 *
 * @param report - Seasonal report with its measured months.
 * @param span - Span of expected values.
 * @param years - Calendar years to include.
 * @returns Twelve entries from January to December.
 */
export function monthTotals(
  report: Pick<SeasonalReport, "months">,
  span: MeasuredSpan,
  years: number[],
): MonthEnergy[] {
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    return {
      month,
      ...sumEnergyDays(
        years.map((year) => {
          const measured = report.months.find(
            (entry) => entry.year === year && entry.month === month,
          );
          return {
            energyWh: measured?.generationEnergyWh ?? 0,
            measuredDays: measured?.measuredDays ?? 0,
            expectedDays: expectedDays(
              span,
              firstDateOfMonth(year, month),
              lastDateOfMonth(year, month),
            ),
          };
        }),
      ),
    };
  });
}

/**
 * Groups months by meteorological season.
 *
 * @param months - Totals per month.
 * @returns One entry per season from winter to autumn.
 */
export function seasonTotals(months: MonthEnergy[]): SeasonEnergy[] {
  return SEASONS.map((season) => ({
    season: season.key,
    ...sumEnergyDays(
      months.filter((month) => season.months.includes(month.month)),
    ),
  }));
}

/**
 * Returns the value to show for a period.
 *
 * @param item - Energy and measured days.
 * @param mode - Average per measured day or sum.
 * @returns Energy in watt-hours, or null when no day was measured.
 */
export function energyValue(
  { energyWh, measuredDays }: EnergyDays,
  mode: SeasonMode,
): number | null {
  if (measuredDays === 0) return null;
  return mode === "average" ? energyWh / measuredDays : energyWh;
}

/**
 * Finds the period with the highest average per measured day.
 *
 * @param items - Months or seasons.
 * @returns The best one, or null when no day was measured.
 */
export function bestByAverage<T extends EnergyDays>(items: T[]): T | null {
  return items.reduce<T | null>((best, item) => {
    const value = energyValue(item, "average");
    if (value === null) return best;
    return best === null || value > (energyValue(best, "average") ?? 0)
      ? item
      : best;
  }, null);
}
