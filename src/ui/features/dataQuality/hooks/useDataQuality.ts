import { fetchDataQuality } from "@/features/dataQuality/api/dataQualityApi";
import { useQuery } from "@tanstack/react-query";

/** Fetches data-quality issues for a range ending now, optionally re-polling while reconciliation is expected to be in progress. @param systemId - System to inspect. @param startEpochMillis - Start of the selected calendar range. @param refetchIntervalMillis - Re-poll interval while truthy; omit to fetch once per range change. @returns The data-quality query state. */
export function useDataQuality(
  systemId: string,
  startEpochMillis: number,
  refetchIntervalMillis?: number,
) {
  return useQuery({
    queryKey: ["dataQuality", systemId, startEpochMillis],
    queryFn: ({ signal }) => {
      const endEpochMillis = Math.max(startEpochMillis + 1, Date.now());
      return fetchDataQuality(
        systemId,
        startEpochMillis,
        endEpochMillis,
        signal,
      );
    },
    staleTime: 30_000,
    refetchInterval: refetchIntervalMillis ?? false,
  });
}
