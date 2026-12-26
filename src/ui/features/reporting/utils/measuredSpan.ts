const DAY_MILLIS = 86_400_000;

/** First and last local date a system is expected to report. */
export interface MeasuredSpan {
  /** First date with a value. */
  firstDate: string;
  /** Last date a value can be expected for. */
  lastDate: string;
}

/** Dates of a report that bound the days values can be expected for. */
export interface MeasuredDates {
  firstMeasuredDate: string | null;
  lastMeasuredDate: string | null;
}

const toMillis = (date: string) => Date.parse(`${date}T00:00:00Z`);

const toDate = (millis: number) => new Date(millis).toISOString().slice(0, 10);

/**
 * Returns the last calendar date of a month.
 *
 * @param year - Calendar year.
 * @param month - Month from 1 to 12.
 * @returns The date as `YYYY-MM-DD`.
 */
export const lastDateOfMonth = (year: number, month: number): string =>
  toDate(Date.UTC(year, month, 0));

/**
 * Returns the first calendar date of a month.
 *
 * @param year - Calendar year.
 * @param month - Month from 1 to 12.
 * @returns The date as `YYYY-MM-DD`.
 */
export const firstDateOfMonth = (year: number, month: number): string =>
  toDate(Date.UTC(year, month - 1, 1));

/**
 * Determines from when until when a system is expected to report values.
 *
 * The running day counts only once it has a value, so that coverage does not
 * drop every night. An archived system is expected to report nothing after its
 * last value.
 *
 * @param dates - First and last measured date of the report.
 * @param today - Current local date of the system.
 * @param archived - Whether the system is archived.
 * @returns The span, or null when nothing was measured.
 */
export function measuredSpan(
  { firstMeasuredDate, lastMeasuredDate }: MeasuredDates,
  today: string,
  archived: boolean,
): MeasuredSpan | null {
  if (!firstMeasuredDate || !lastMeasuredDate) return null;
  if (archived || lastMeasuredDate >= today)
    return { firstDate: firstMeasuredDate, lastDate: lastMeasuredDate };
  return {
    firstDate: firstMeasuredDate,
    lastDate: toDate(toMillis(today) - DAY_MILLIS),
  };
}

/**
 * Counts the days of a period that lie within the span of expected values.
 *
 * @param span - Span of expected values.
 * @param from - First date of the period.
 * @param to - Last date of the period.
 * @returns Number of expected days, zero when period and span do not overlap.
 */
export function expectedDays(
  span: MeasuredSpan,
  from: string,
  to: string,
): number {
  const start = from > span.firstDate ? from : span.firstDate;
  const end = to < span.lastDate ? to : span.lastDate;
  return Math.max(
    0,
    Math.round((toMillis(end) - toMillis(start)) / DAY_MILLIS) + 1,
  );
}
