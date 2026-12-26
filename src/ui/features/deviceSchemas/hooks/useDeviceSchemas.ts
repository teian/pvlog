import {
  deleteDeviceSchema,
  fetchDeviceSchemas,
  saveDeviceSchema,
} from "@/features/deviceSchemas/api/deviceSchemasApi";
import type {
  DeviceSchemaInput,
  DeviceSchemaListQuery,
} from "@/features/deviceSchemas/types/deviceSchema.types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

/** Loads the schemas of a system, filtered and paginated. @param systemId - Owning system. @param query - Filter and pagination state. @returns TanStack Query state of the schema page. */
export function useDeviceSchemas(
  systemId: string,
  query: DeviceSchemaListQuery,
) {
  const normalized: DeviceSchemaListQuery = {
    kind: query.kind,
    source: query.source,
    search: query.search?.trim().slice(0, 80) || undefined,
    manufacturer: query.manufacturer?.trim().slice(0, 80) || undefined,
    offset: Math.max(0, query.offset ?? 0),
    limit: Math.min(100, Math.max(1, query.limit ?? 50)),
  };
  return useQuery({
    queryKey: ["deviceSchemas", systemId, normalized],
    queryFn: () => fetchDeviceSchemas(systemId, normalized),
    staleTime: 30_000,
    retry: false,
  });
}

/** Saves a user schema and refreshes the schema list. @param systemId - Owning system. @returns Mutation state of the save. */
export function useSaveDeviceSchema(systemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      schemaId,
      input,
    }: {
      schemaId: string;
      input: DeviceSchemaInput;
    }) => saveDeviceSchema(systemId, schemaId, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["deviceSchemas", systemId],
      });
      await queryClient.invalidateQueries({ queryKey: ["channels", systemId] });
      await queryClient.invalidateQueries({
        queryKey: ["discovery", systemId],
      });
    },
  });
}

/** Deletes a user schema and refreshes the schema list. @param systemId - Owning system. @returns Mutation state of the deletion. */
export function useDeleteDeviceSchema(systemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (schemaId: string) => deleteDeviceSchema(systemId, schemaId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["deviceSchemas", systemId],
      });
    },
  });
}
