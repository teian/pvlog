import { fetchFirstData, systemKeys } from "@/entities/system";
import { fetchSeries, midnight } from "@/features/charts";
import { useSystemOverviews, type SystemOverview } from "@/features/reporting";
import { localDate } from "@/shared/lib/format";
import { useQueries } from "@tanstack/react-query";

/** Supported calendar periods for fleet yield. */
export const PERIODS = ["day", "week", "month", "year"] as const;
export type FleetPeriod = (typeof PERIODS)[number];

/** An active system with what it generates. */
export interface FleetSystem {
  overview: SystemOverview;
  /** Energy of the period in kilowatt-hours, null without a value. */
  energyKwh: number | null;
  /** Current power, null unless the system delivers current readings. */
  powerWatts: number | null;
}

/** Energy per system at one time of the chart; keys are system identities. */
export type FleetBucket = Record<string, number>;

const RESOLUTIONS = {
  day: "hour",
  week: "day",
  month: "day",
  year: "month",
} as const;

/** The systems' common timezone, or the browser's when they differ. */
function commonTimezone(systems: SystemOverview[]): string {
  const [first, ...others] = new Set(systems.map((system) => system.timezone));
  return first && others.length === 0
    ? first
    : Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** First instant of the period that ends today. */
function periodStart(period: FleetPeriod, timezone: string): number {
  const today = localDate(Date.now(), timezone);
  if (period === "day") return midnight(today, timezone);
  if (period === "month") return midnight(`${today.slice(0, 7)}-01`, timezone);
  if (period === "year")
    return midnight(`${today.slice(0, 4)}-01-01`, timezone);
  const first = new Date(`${today}T00:00:00Z`);
  first.setUTCDate(first.getUTCDate() - 6);
  return midnight(first.toISOString().slice(0, 10), timezone);
}

/**
 * Loads yield and current power of the active systems.
 *
 * Archived systems deliver nothing by design and are left out.
 *
 * @param systemIds - Systems visible to the session.
 * @param period - Period of the yield.
 * @returns The active systems, the chart's buckets and what is still missing.
 */
export function useFleetOverview(systemIds: string[], period: FleetPeriod) {
  const overviews = useSystemOverviews(systemIds, 30_000);
  const active = overviews.flatMap((query) =>
    query.data?.lifecycle === "active" ? [query.data] : [],
  );
  const timezone = commonTimezone(active);
  const start = periodStart(period, timezone);
  const resolution = RESOLUTIONS[period];
  const energies = useQueries({
    queries: active.map(({ id }) => ({
      queryKey: ["fleet-yield", id, start, resolution],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchSeries({
          systemId: id,
          field: "generation_energy",
          startEpochMillis: start,
          endEpochMillis: Math.max(Date.now(), start + 1),
          resolution,
          timezone,
          maximumPoints: 64,
          signal,
        }),
      staleTime: 30_000,
      refetchInterval: 30_000,
    })),
  });
  const readings = useQueries({
    queries: active.map(({ id }) => ({
      queryKey: systemKeys.firstData(id),
      queryFn: () => fetchFirstData(id),
      refetchInterval: 30_000,
    })),
  });

  const buckets = new Map<number, FleetBucket>();
  const systems = active.map((overview, index): FleetSystem => {
    const points = energies[index]?.data?.series[0]?.points ?? [];
    for (const { timestampEpochMillis, value } of points) {
      const bucket = buckets.get(timestampEpochMillis) ?? {};
      bucket[overview.id] = value / 1000;
      buckets.set(timestampEpochMillis, bucket);
    }
    const reading = readings[index]?.data?.reading;
    return {
      overview,
      energyKwh:
        points.length > 0
          ? points.reduce((sum, point) => sum + point.value, 0) / 1000
          : null,
      powerWatts:
        overview.dataState === "current" && reading && !reading.test
          ? (reading.generationPowerWatts ?? null)
          : null,
    };
  });
  return {
    systems,
    buckets,
    timezone,
    incomplete: energies.some(({ data, isPending }) => {
      const series = data?.series[0];
      return !isPending && (!series?.points.length || series.gaps.length > 0);
    }),
    loading:
      overviews.some((query) => query.isPending) ||
      energies.some((query) => query.isPending),
  };
}
