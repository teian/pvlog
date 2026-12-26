import {
  managedEquipmentSchema,
  managedInverterSchema,
  type ManagedEquipment,
  type ManagedInverter,
  type SystemEquipmentDraft,
  type SystemInverterDraft,
} from "@/features/systemManagement/types/systemManagement.types";
import { timeToMinutes } from "@/features/systemManagement/utils/systemManagementDraft";
import { sessionJsonRequest } from "@/shared/api/sessionRequest";
import { z } from "zod";

const collection = (systemId: string) =>
  `/api/v1/systems/${systemId}/inverters`;
const equipmentCollection = (systemId: string) =>
  `/api/v1/systems/${systemId}/equipment`;

/** Loads the inverters of a system with their trackers and strings. @param systemId - System whose equipment to load. @returns Validated inverters. */
export async function fetchInverters(
  systemId: string,
): Promise<ManagedInverter[]> {
  return z
    .array(managedInverterSchema)
    .parse(await sessionJsonRequest(collection(systemId)));
}

/** Loads the meter, battery and sensor devices of a system. @param systemId - System whose equipment to load. @returns Validated devices. */
export async function fetchEquipment(
  systemId: string,
): Promise<ManagedEquipment[]> {
  return z
    .array(managedEquipmentSchema)
    .parse(await sessionJsonRequest(equipmentCollection(systemId)));
}

/**
 * Converts an inverter draft into the request the API expects.
 *
 * A string keeps its identifier, so measurement channels bound to it stay
 * bound; a string without one is created. Module count and peak power are
 * independently optional.
 */
function inverterInput(inverter: SystemInverterDraft) {
  return {
    name: inverter.name.trim(),
    manufacturer: inverter.manufacturer || null,
    model: inverter.model || null,
    serialReference: inverter.serialReference ?? null,
    ratedPowerWatts: inverter.ratedPowerWatts || null,
    valueProvenance: inverter.specificationSnapshot
      ? "catalog_copied"
      : "manual",
    specificationSnapshot: inverter.specificationSnapshot,
    effectiveFrom: inverter.effectiveFrom,
    effectiveTo: inverter.effectiveTo,
    trackers: inverter.trackers.map((tracker) => ({
      ...(tracker.id ? { id: tracker.id } : {}),
      number: tracker.number,
    })),
    strings: inverter.strings.map((string) => ({
      ...(string.id ? { id: string.id } : {}),
      name: string.name.trim(),
      tracker: string.tracker,
      panelCount: string.panelCount,
      panelManufacturer: string.panelManufacturer || null,
      panelModel: string.panelModel || null,
      valueProvenance: string.moduleSpecificationSnapshot
        ? "catalog_copied"
        : "manual",
      moduleSpecificationSnapshot: string.moduleSpecificationSnapshot,
      modulePeakPowerWatts: string.modulePeakPowerWatts,
      orientationDegrees: string.orientationDegrees,
      tiltDegrees: string.tiltDegrees,
      temperatureCoefficientPpmPerCelsius:
        string.temperatureCoefficient === null
          ? null
          : Math.round(string.temperatureCoefficient * 10_000),
      shading: string.shading.map((entry) => ({
        fromMinuteOfDay: timeToMinutes(entry.from),
        toMinuteOfDay: timeToMinutes(entry.to),
        label: entry.label.trim(),
        lossBasisPoints: Math.round(entry.degree * 100),
      })),
      effectiveFrom: string.effectiveFrom,
      effectiveTo: string.effectiveTo,
    })),
  };
}

function equipmentInput(device: SystemEquipmentDraft) {
  return {
    kind: device.kind,
    name: device.name.trim(),
    manufacturer: device.manufacturer || null,
    model: device.model || null,
    serialReference: device.serialReference || null,
    meterRole:
      device.kind === "meter" && device.meterRole !== ""
        ? device.meterRole
        : null,
    capacityWh: device.kind === "battery" ? device.capacityWh : null,
    effectiveFrom: device.effectiveFrom,
    effectiveTo: device.effectiveTo,
  };
}

/** Saves a system's equipment: updates kept inverters, creates new ones and removes those left out. @param systemId - System whose equipment to save. @param drafts - Complete equipment as edited. @param current - Inverters as last loaded. @returns Completion after every change was stored. */
export async function saveInverters(
  systemId: string,
  drafts: SystemInverterDraft[],
  current: ManagedInverter[],
): Promise<void> {
  const retained = new Set(
    drafts.flatMap((inverter) => (inverter.id ? [inverter.id] : [])),
  );
  const removed = current.filter(({ id }) => !retained.has(id));
  await Promise.all([
    ...drafts.map((inverter) =>
      sessionJsonRequest(
        inverter.id
          ? `${collection(systemId)}/${inverter.id}`
          : collection(systemId),
        {
          method: inverter.id ? "PUT" : "POST",
          body: JSON.stringify(inverterInput(inverter)),
        },
      ),
    ),
    ...removed.map((inverter) =>
      sessionJsonRequest(`${collection(systemId)}/${inverter.id}`, {
        method: "DELETE",
      }),
    ),
  ]);
}

/** Saves the meter, battery and sensor devices of a system, removing those left out. @param systemId - System whose devices to save. @param drafts - Complete devices as edited. @param current - Devices as last loaded. @returns Completion after every change was stored. */
export async function saveEquipment(
  systemId: string,
  drafts: SystemEquipmentDraft[],
  current: ManagedEquipment[],
): Promise<void> {
  const retained = new Set(
    drafts.flatMap((device) => (device.id ? [device.id] : [])),
  );
  const removed = current.filter(({ id }) => !retained.has(id));
  await Promise.all([
    ...drafts.map((device) =>
      sessionJsonRequest(
        device.id
          ? `${equipmentCollection(systemId)}/${device.id}`
          : equipmentCollection(systemId),
        {
          method: device.id ? "PUT" : "POST",
          body: JSON.stringify(equipmentInput(device)),
        },
      ),
    ),
    ...removed.map((device) =>
      sessionJsonRequest(`${equipmentCollection(systemId)}/${device.id}`, {
        method: "DELETE",
      }),
    ),
  ]);
}
