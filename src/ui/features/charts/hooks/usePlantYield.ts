import {
  fetchSeries,
  type SeriesField,
  type SeriesQueryResult,
} from "@/features/charts/api/chartsApi";
import {
  plantWindow,
  shiftPlantPeriod,
  type PlantPeriod,
} from "@/features/charts/utils/plantPeriod";
import { useQueries } from "@tanstack/react-query";

/** A device listed in the plant selector. */
export interface YieldDevice {
  id: string;
  name: string;
}
/** One aligned set of generation measurements. */
export interface YieldRow {
  timestamp: number;
  power: number | null;
  energy: number | null;
  cumulative: number | null;
  temperature: number | null;
}

/** Aligns independent series by timestamp without inventing missing readings. */
export function yieldRows(
  power: SeriesQueryResult | undefined,
  energy: SeriesQueryResult | undefined,
  temperature?: SeriesQueryResult,
): YieldRow[] {
  const rows = new Map<number, YieldRow>();
  const add = (
    data: SeriesQueryResult | undefined,
    field: "power" | "energy" | "temperature",
    divisor: number,
  ) => {
    for (const point of data?.series[0]?.points ?? []) {
      const row = rows.get(point.timestampEpochMillis) ?? {
        timestamp: point.timestampEpochMillis,
        power: null,
        energy: null,
        cumulative: null,
        temperature: null,
      };
      if (point.coverageBasisPoints > 0) row[field] = point.value / divisor;
      rows.set(row.timestamp, row);
    }
  };
  add(power, "power", 1);
  add(energy, "energy", 1000);
  add(temperature, "temperature", 1000);
  let cumulative = 0;
  return [...rows.values()]
    .toSorted((a, b) => a.timestamp - b.timestamp)
    .map((row) => {
      if (row.energy !== null) cumulative += row.energy;
      return { ...row, cumulative: row.energy === null ? null : cumulative };
    });
}

/** Calculates measured totals and peak without representing missing values as zeros. */
export function summarizeYield(rows: YieldRow[]) {
  const energies = rows.flatMap((row) =>
    row.energy === null ? [] : [row.energy],
  );
  const powers = rows.flatMap((row) => (row.power === null ? [] : [row.power]));
  return {
    energy: energies.length
      ? energies.reduce((sum, value) => sum + value, 0)
      : null,
    peak: powers.length ? Math.max(...powers) : null,
    average: powers.length
      ? powers.reduce((sum, value) => sum + value, 0) / powers.length
      : null,
    count: energies.length,
    best: rows
      .filter((row) => row.energy !== null)
      .reduce<YieldRow | undefined>(
        (best, row) =>
          !best || (row.energy ?? 0) > (best.energy ?? 0) ? row : best,
        undefined,
      ),
  };
}

/**
 * Limits the previous period to the part that has already passed in the running one.
 *
 * @param rows - Measurements of the selected period.
 * @param previous - Measurements of the period before.
 * @param offset - Distance between the starts of both periods in milliseconds.
 * @param running - Whether the selected period has not ended yet.
 * @returns All previous rows for a finished period, otherwise those up to the last measurement.
 */
export function sameElapsedPart(
  rows: YieldRow[],
  previous: YieldRow[],
  offset: number,
  running: boolean,
): YieldRow[] {
  const last = rows.findLast(
    (row) => row.energy !== null || row.power !== null,
  )?.timestamp;
  return running && last !== undefined
    ? previous.filter((row) => row.timestamp + offset <= last)
    : previous;
}

/** Loads the selected calendar period, preceding period, weather and per-inverter breakdown. */
export function usePlantYield({
  systemId,
  date,
  period,
  timezone,
  deviceId,
  devices,
  weather,
}: {
  systemId: string;
  date: string;
  period: PlantPeriod;
  timezone: string;
  deviceId: string;
  devices: YieldDevice[];
  weather: boolean;
}) {
  const window = plantWindow(date, period, timezone);
  const previousWindow = plantWindow(
    shiftPlantPeriod(date, period, -1),
    period,
    timezone,
  );
  const query = (
    field: SeriesField,
    range: typeof window,
    id: string,
    enabled = true,
  ) => ({
    queryKey: [
      "plant-yield",
      systemId,
      id,
      field,
      range.startEpochMillis,
      range.endEpochMillis,
      range.resolution,
      timezone,
    ],
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      const params = {
        systemId,
        field,
        startEpochMillis: range.startEpochMillis,
        endEpochMillis: Math.min(range.endEpochMillis, Date.now()),
        resolution: range.resolution,
        timezone,
        maximumPoints: 720,
        signal,
        ...(id === "all" ? {} : { scopeId: id }),
      };
      // Inverter energy is stored in rollups. Archive-only readings can also
      // have no raw series, so fall back to quarter-hour measurements.
      if (
        range.resolution === "auto" &&
        id !== "all" &&
        field === "generation_energy"
      )
        return fetchSeries({ ...params, resolution: "15m" });
      const result = await fetchSeries(params);
      if (
        range.resolution === "auto" &&
        field !== "temperature" &&
        !result.series[0]?.points.length
      )
        return fetchSeries({ ...params, resolution: "15m" });
      return result;
    },
    enabled,
    staleTime: 30_000,
  });
  const currentQueries = useQueries({
    queries: [
      query("generation_power", window, deviceId, period === "day"),
      query("generation_energy", window, deviceId),
      query("temperature", window, "all", weather),
    ],
  });
  const previousQueries = useQueries({
    queries: [
      query("generation_power", previousWindow, deviceId, period === "day"),
      query("generation_energy", previousWindow, deviceId),
    ],
  });
  const shownDevices = devices.filter(
    (device) => deviceId === "all" || device.id === deviceId,
  );
  const breakdownQueries = useQueries({
    queries: shownDevices.flatMap((device) => [
      query("generation_power", window, device.id, period === "day"),
      query("generation_energy", window, device.id),
    ]),
  });
  const rows = yieldRows(
    currentQueries[0]?.data,
    currentQueries[1]?.data,
    weather ? currentQueries[2]?.data : undefined,
  );
  const previous = yieldRows(
    previousQueries[0]?.data,
    previousQueries[1]?.data,
  );
  const breakdown = shownDevices.map((device, index) => ({
    ...device,
    ...summarizeYield(
      yieldRows(
        breakdownQueries[index * 2]?.data,
        breakdownQueries[index * 2 + 1]?.data,
      ),
    ),
  }));
  const active = currentQueries.filter(
    (_, index) => index === 1 || (index === 0 && period === "day"),
  );
  return {
    window,
    previousWindow,
    rows,
    previous,
    breakdown,
    summary: summarizeYield(rows),
    previousSummary: summarizeYield(
      sameElapsedPart(
        rows,
        previous,
        window.startEpochMillis - previousWindow.startEpochMillis,
        window.endEpochMillis > Date.now(),
      ),
    ),
    loading: active.some((query) => query.isPending),
    error: active.some((query) => query.isError),
    partial: active.some((query) => query.data?.series[0]?.gaps.length),
    resolution: currentQueries[1]?.data?.actualResolution,
    powerResolution: currentQueries[0]?.data?.actualResolution,
  };
}
