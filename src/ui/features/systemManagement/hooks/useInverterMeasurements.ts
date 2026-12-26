import { plantWindow } from "@/features/charts/utils/plantPeriod";
import type { ManagedInverter } from "@/features/systemManagement/types/systemManagement.types";
import { sessionJsonRequest } from "@/shared/api/sessionRequest";
import { useQueries } from "@tanstack/react-query";
import { z } from "zod";

const aggregates = z.array(
  z.object({
    channelKey: z.string(),
    displayName: z.string(),
    unit: z.string(),
    scale: z.number().int(),
    buckets: z.array(
      z.object({
        startEpochMillis: z.number(),
        value: z.number().nullable().optional(),
        minimum: z.number().optional(),
        maximum: z.number().optional(),
      }),
    ),
  }),
);
/** Loads bound measurements for an inverter, including its inputs and strings. */
export function useInverterMeasurements(
  systemId: string,
  device: ManagedInverter | undefined,
  day: string,
  timezone: string,
) {
  const { startEpochMillis: start, endEpochMillis: end } = plantWindow(
    day,
    "day",
    timezone,
  );
  const targets = device
    ? [
        { id: device.id, kind: "inverter", name: device.name },
        ...device.trackers.map((tracker) => ({
          id: tracker.id,
          kind: "tracker",
          name: `MPPT ${tracker.number}`,
        })),
        ...device.strings.map((string) => ({
          id: string.id,
          kind: "string",
          name: string.tracker
            ? `MPPT ${string.tracker} · ${string.name}`
            : string.name,
        })),
      ]
    : [];
  const queries = useQueries({
    queries: targets.map((target) => ({
      queryKey: ["inverter-measurements", systemId, target.id, day, timezone],
      queryFn: async () =>
        aggregates.parse(
          await sessionJsonRequest(
            `/api/v1/systems/${systemId}/channel-aggregates?${new URLSearchParams({ targetKind: target.kind, targetId: target.id, resolution: "fifteen_minute", from: String(start), to: String(end) })}`,
          ),
        ),
    })),
  });
  const channels = queries.flatMap((query, index) =>
    (query.data ?? []).map((channel) => ({
      ...channel,
      target: targets[index]?.name ?? "",
      kind: targets[index]?.kind,
    })),
  );
  return {
    channels,
    from: start,
    to: end,
    loading: queries.some((query) => query.isPending),
    error: queries.some((query) => query.isError),
  };
}
export type InverterChannel = ReturnType<
  typeof useInverterMeasurements
>["channels"][number];
