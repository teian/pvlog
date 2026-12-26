import { MISSING_VALUE } from "./formatNumber";

/**
 * Formats an instant in the timezone of the system it belongs to.
 *
 * @param epochMillis - Instant as Unix epoch milliseconds.
 * @param locale - Active interface language.
 * @param timezone - IANA timezone of the system; the browser's when omitted.
 * @param options - Parts to show; date and time in short form by default.
 * @returns The local date and time, or a dash when the instant is missing.
 */
export function formatInstant(
  epochMillis: number | null | undefined,
  locale: string,
  timezone?: string,
  options: Intl.DateTimeFormatOptions = {
    dateStyle: "short",
    timeStyle: "short",
  },
): string {
  if (typeof epochMillis !== "number") return MISSING_VALUE;
  return new Intl.DateTimeFormat(locale, {
    ...options,
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(epochMillis);
}

/**
 * Formats a calendar date that carries no time, such as a day with readings.
 *
 * @param isoDate - Local date as `YYYY-MM-DD`.
 * @param locale - Active interface language.
 * @param options - Parts to show; day, month and year by default.
 * @returns The date, or a dash when it is missing.
 */
export function formatCalendarDate(
  isoDate: string | null | undefined,
  locale: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
): string {
  if (!isoDate) return MISSING_VALUE;
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: "UTC",
  }).format(Date.parse(`${isoDate}T00:00:00Z`));
}

/**
 * Names a month of the year.
 *
 * @param month - Month from 1 to 12.
 * @param locale - Active interface language.
 * @param length - Full or abbreviated name.
 * @returns For example "März" or "Mär" in German.
 */
export function formatMonth(
  month: number,
  locale: string,
  length: "long" | "short" = "long",
): string {
  return new Intl.DateTimeFormat(locale, {
    month: length,
    timeZone: "UTC",
  }).format(Date.UTC(2024, month - 1, 1));
}

/**
 * Determines the calendar date of an instant in a timezone.
 *
 * @param epochMillis - Instant as Unix epoch milliseconds.
 * @param timezone - IANA timezone.
 * @returns The local date as `YYYY-MM-DD`.
 */
export function localDate(epochMillis: number, timezone: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    dateStyle: "short",
    timeZone: timezone,
  }).format(epochMillis);
}

/**
 * Says how long ago something was, in the largest fitting unit.
 *
 * @param seconds - Age in seconds.
 * @param locale - Active interface language.
 * @returns A relative time such as "5 days ago".
 */
export function formatAge(seconds: number, locale: string): string {
  const [size, unit] =
    (
      [
        [86_400, "day"],
        [3600, "hour"],
        [60, "minute"],
      ] as const
    ).find(([limit]) => seconds >= limit) ?? ([1, "second"] as const);
  return new Intl.RelativeTimeFormat(locale).format(
    -Math.floor(seconds / size),
    unit,
  );
}
