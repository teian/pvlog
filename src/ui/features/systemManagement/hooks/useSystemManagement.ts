import {
  fetchEquipment,
  fetchInverters,
  saveEquipment,
  saveInverters,
} from "@/features/systemManagement/api/systemManagementApi";
import type {
  ManagedEquipment,
  ManagedInverter,
  SystemEquipmentDraft,
  SystemInverterDraft,
} from "@/features/systemManagement/types/systemManagement.types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const inverterKey = (systemId: string) =>
  ["system", systemId, "inverters"] as const;
const equipmentKey = (systemId: string) =>
  ["system", systemId, "equipment"] as const;

/** Loads a system's inverters with their trackers and strings. @param systemId - System whose equipment to load. @returns Query state of the inverters. */
export function useInverters(systemId: string) {
  return useQuery({
    queryKey: inverterKey(systemId),
    queryFn: () => fetchInverters(systemId),
    staleTime: 0,
  });
}

/** Loads a system's meter, battery and sensor devices. @param systemId - System whose devices to load. @returns Query state of the devices. */
export function useEquipment(systemId: string) {
  return useQuery({
    queryKey: equipmentKey(systemId),
    queryFn: () => fetchEquipment(systemId),
    staleTime: 0,
  });
}

/** Saves a system's inverters and refreshes everything derived from them. @param systemId - System whose equipment to save. @returns Save mutation state. */
export function useSaveInverters(systemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      drafts,
      current,
    }: {
      drafts: SystemInverterDraft[];
      current: ManagedInverter[];
    }) => saveInverters(systemId, drafts, current),
    onSettled: async () => {
      // Also after a failure: some inverters may already have been stored.
      await queryClient.invalidateQueries({ queryKey: ["system", systemId] });
    },
  });
}

/** Saves a system's meter, battery and sensor devices and refreshes everything derived from them. @param systemId - System whose devices to save. @returns Save mutation state. */
export function useSaveEquipment(systemId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      drafts,
      current,
    }: {
      drafts: SystemEquipmentDraft[];
      current: ManagedEquipment[];
    }) => saveEquipment(systemId, drafts, current),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["system", systemId] });
    },
  });
}
