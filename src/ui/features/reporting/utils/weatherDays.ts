import type { WeatherReport } from "@/features/reporting/api/reportingApi";
import { localDate } from "@/shared/lib/format";

/** Hourly provider values of a forecast. */
export type WeatherPoint = WeatherReport["points"][number];

/** Sky condition derived from the cloud cover in daylight. */
export type WeatherCondition =
  "sunny" | "partlyCloudy" | "cloudy" | "overcast" | "unknown";

/** One forecast day in the timezone of the system. */
export interface WeatherDay {
  /** Local date as `YYYY-MM-DD`. */
  date: string;
  condition: WeatherCondition;
  /** Mean cloud cover in daylight between 0 and 1. */
  cloudCover: number | null;
  highestCelsius: number | null;
  lowestCelsius: number | null;
  energyWh: number | null;
  points: WeatherPoint[];
}

/** Highest cloud cover of each condition. */
const CONDITIONS: [WeatherCondition, number][] = [
  ["sunny", 0.2],
  ["partlyCloudy", 0.5],
  ["cloudy", 0.85],
  ["overcast", 1],
];

const present = (values: (number | null)[]) =>
  values.filter((value): value is number => value !== null);

/**
 * Names the sky condition of a cloud cover.
 *
 * @param cloudCover - Share of the sky covered by clouds, 0 to 1.
 * @returns The condition, unknown without a value.
 */
export function weatherCondition(cloudCover: number | null): WeatherCondition {
  if (cloudCover === null) return "unknown";
  return CONDITIONS.find(([, limit]) => cloudCover <= limit)?.[0] ?? "overcast";
}

function weatherDay(date: string, points: WeatherPoint[]): WeatherDay {
  // Clouds at night do not affect the yield. Without any daylight value the
  // whole day decides.
  const daylight = points.filter(
    (point) => (point.irradianceWattsPerSquareMetre ?? 0) > 0,
  );
  const clouds = present(
    (daylight.length ? daylight : points).map(
      (point) => point.cloudCoverBasisPoints,
    ),
  );
  const temperatures = present(
    points.map((point) => point.ambientTemperatureMillicelsius),
  );
  const energy = present(points.map((point) => point.predictedEnergyWh));
  const cloudCover = clouds.length
    ? clouds.reduce((sum, value) => sum + value, 0) / clouds.length / 10_000
    : null;
  return {
    date,
    condition: weatherCondition(cloudCover),
    cloudCover,
    highestCelsius: temperatures.length
      ? Math.max(...temperatures) / 1000
      : null,
    lowestCelsius: temperatures.length
      ? Math.min(...temperatures) / 1000
      : null,
    energyWh: energy.length
      ? energy.reduce((sum, value) => sum + value, 0)
      : null,
    points,
  };
}

/**
 * Groups forecast hours by the calendar days of the system.
 *
 * @param points - Hours in chronological order.
 * @param timezone - Timezone of the system.
 * @returns One entry per local day.
 */
export function weatherDays(
  points: WeatherPoint[],
  timezone: string,
): WeatherDay[] {
  const days = new Map<string, WeatherPoint[]>();
  for (const point of points) {
    const date = localDate(point.intervalStartEpochMillis, timezone);
    days.set(date, [...(days.get(date) ?? []), point]);
  }
  return [...days].map(([date, dayPoints]) => weatherDay(date, dayPoints));
}
