import type { ResolutionParam } from "@/features/charts/api/chartsApi";

/** Calendar intervals available in the plant yield viewer. */
export const PLANT_PERIODS = ["day", "week", "month", "year"] as const;
export type PlantPeriod = (typeof PLANT_PERIODS)[number];

/** Returns a calendar date in the plant's local timezone. */
export function plantDate(timestamp: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(timestamp);
  return ["year", "month", "day"]
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join("-");
}

/** Calendar arithmetic uses UTC as a neutral representation of the date. */
function calendarStart(date: string, period: PlantPeriod): Date {
  const result = new Date(`${date}T00:00:00Z`);
  if (period === "week")
    result.setUTCDate(result.getUTCDate() - ((result.getUTCDay() + 6) % 7));
  if (period === "month" || period === "year") result.setUTCDate(1);
  if (period === "year") result.setUTCMonth(0);
  return result;
}

export function shiftPlantPeriod(
  date: string,
  period: PlantPeriod,
  direction: number,
): string {
  const next = calendarStart(date, period);
  if (period === "year") next.setUTCFullYear(next.getUTCFullYear() + direction);
  else if (period === "month") next.setUTCMonth(next.getUTCMonth() + direction);
  else
    next.setUTCDate(
      next.getUTCDate() + direction * (period === "week" ? 7 : 1),
    );
  return next.toISOString().slice(0, 10);
}

/** Converts a local calendar midnight to an instant, including DST offsets. */
export function midnight(date: string, timezone: string): number {
  const nominal = Date.parse(`${date}T00:00:00Z`);
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  let instant = nominal;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(
      formatter.formatToParts(instant).map((part) => [part.type, part.value]),
    );
    const local = Date.parse(
      `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`,
    );
    instant += nominal - local;
  }
  return instant;
}

export function plantWindow(
  date: string,
  period: PlantPeriod,
  timezone: string,
) {
  const startDate = shiftPlantPeriod(date, period, 0);
  const endDate = shiftPlantPeriod(date, period, 1);
  const resolution: ResolutionParam =
    period === "day" ? "auto" : period === "year" ? "month" : "day";
  return {
    startDate,
    endDate,
    startEpochMillis: midnight(startDate, timezone),
    endEpochMillis: midnight(endDate, timezone),
    resolution,
  };
}
