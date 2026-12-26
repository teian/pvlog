import type {
  ManagedEquipment,
  ManagedInverter,
  SystemEquipmentDraft,
  SystemInverterDraft,
  SystemStringDraft,
} from "@/features/systemManagement/types/systemManagement.types";

/** Creates a new empty PV string draft. @param index - One-based display position. @param tracker - Optional tracker number it is connected to. @returns Valid editable defaults with module data left empty. */
export function emptyString(
  index = 1,
  tracker: number | null = null,
): SystemStringDraft {
  return {
    effectiveFrom: Date.now(),
    effectiveTo: null,
    name: `STR-${String(index)}`,
    tracker,
    panelCount: null,
    panelManufacturer: "",
    panelModel: "",
    modulePeakPowerWatts: null,
    orientationDegrees: 180,
    tiltDegrees: 30,
    temperatureCoefficient: -0.35,
    shading: [],
    moduleSpecificationSnapshot: null,
  };
}

/** Creates a new empty inverter draft. @param index - One-based display position. @returns Valid editable defaults with no tracker or string required. */
export function emptyInverter(index = 1): SystemInverterDraft {
  return {
    effectiveFrom: Date.now(),
    effectiveTo: null,
    name: `INV-${String(index)}`,
    manufacturer: "",
    model: "",
    ratedPowerWatts: 0,
    specificationSnapshot: null,
    trackers: [],
    strings: [],
  };
}

/** Creates a new empty meter or battery draft. @param kind - Device kind to create. @returns Valid editable defaults. */
export function emptyEquipment(
  kind: SystemEquipmentDraft["kind"] = "meter",
): SystemEquipmentDraft {
  return {
    kind,
    name:
      kind === "meter" ? "Meter" : kind === "battery" ? "Battery" : "Sensor",
    manufacturer: "",
    model: "",
    serialReference: "",
    meterRole: kind === "meter" ? "grid" : "",
    capacityWh: null,
    effectiveFrom: Date.now(),
    effectiveTo: null,
  };
}

const minutesToTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Parses a time of day. @param time - Text in the form HH:MM. @returns Minutes after midnight, or NaN for unusable text. */
export function timeToMinutes(time: string): number {
  const match = /^(\d{1,2}):(\d{2})$/u.exec(time.trim());
  if (!match) return Number.NaN;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes <= 1_440 ? minutes : Number.NaN;
}

/** Builds editable drafts from the stored inverters of a system. @param inverters - Inverters as last loaded. @returns One draft per inverter that carries the identifiers of its inverter, trackers and strings. */
export function equipmentDrafts(
  inverters: ManagedInverter[],
): SystemInverterDraft[] {
  return inverters.map((inverter) => ({
    id: inverter.id,
    effectiveFrom: inverter.effectiveFrom,
    effectiveTo: inverter.effectiveTo,
    name: inverter.name,
    manufacturer: inverter.manufacturer ?? "",
    model: inverter.model ?? "",
    ratedPowerWatts: inverter.ratedPowerWatts ?? 0,
    specificationSnapshot: inverter.specificationSnapshot,
    serialReference: inverter.serialReference,
    firmwareVersion: inverter.firmwareVersion,
    firmwareChangedAt: inverter.firmwareChangedAt,
    trackers: inverter.trackers.map((tracker) => ({
      id: tracker.id,
      number: tracker.number,
    })),
    strings: inverter.strings.map((string) => ({
      id: string.id,
      effectiveFrom: string.effectiveFrom,
      effectiveTo: string.effectiveTo,
      name: string.name,
      tracker: string.tracker,
      panelCount: string.panelCount,
      panelManufacturer: string.panelManufacturer ?? "",
      panelModel: string.panelModel ?? "",
      modulePeakPowerWatts: string.modulePeakPowerWatts,
      orientationDegrees: string.orientationDegrees,
      tiltDegrees: string.tiltDegrees,
      temperatureCoefficient:
        string.temperatureCoefficientPpmPerCelsius === null
          ? null
          : string.temperatureCoefficientPpmPerCelsius / 10_000,
      shading: string.shading.map((entry, index) => ({
        id: `${string.id}-${String(index)}`,
        from: minutesToTime(entry.fromMinuteOfDay),
        to: minutesToTime(entry.toMinuteOfDay),
        label: entry.label,
        degree: entry.lossBasisPoints / 100,
      })),
      moduleSpecificationSnapshot: string.moduleSpecificationSnapshot,
    })),
  }));
}

/** Builds editable drafts from stored meter and battery records. @param equipment - Equipment as last loaded. @returns One draft per record. */
export function equipmentDeviceDrafts(
  equipment: ManagedEquipment[],
): SystemEquipmentDraft[] {
  return equipment.map((device) => ({
    id: device.id,
    kind: device.kind,
    name: device.name,
    manufacturer: device.manufacturer ?? "",
    model: device.model ?? "",
    serialReference: device.serialReference ?? "",
    meterRole: device.meterRole ?? "",
    capacityWh: device.capacityWh,
    effectiveFrom: device.effectiveFrom,
    effectiveTo: device.effectiveTo,
  }));
}

/** First reason why equipment drafts cannot be saved. */
export type EquipmentIssue =
  | { kind: "inverterName"; inverter: number }
  | {
      kind:
        "stringName" | "moduleCount" | "modulePower" | "shading" | "tracker";
      inverter: number;
      string: number;
    }
  | { kind: "equipmentName" | "capacity" | "meterRole"; equipment: number };

/** Finds the first reason why equipment drafts cannot be saved. @param drafts - Inverter drafts to check. @param equipment - Meter and battery drafts to check. @returns The first issue with the one-based position it concerns, or null when the drafts can be saved. */
export function equipmentIssue(
  drafts: SystemInverterDraft[],
  equipment: SystemEquipmentDraft[] = [],
): EquipmentIssue | null {
  for (const [inverterIndex, inverter] of drafts.entries()) {
    const issue = inverterIssue(inverter, inverterIndex + 1);
    if (issue) return issue;
  }
  for (const [index, device] of equipment.entries()) {
    const issue = deviceIssue(device, index + 1);
    if (issue) return issue;
  }
  return null;
}

function inverterIssue(
  inverter: SystemInverterDraft,
  position: number,
): EquipmentIssue | null {
  if (!inverter.name.trim())
    return { kind: "inverterName", inverter: position };
  for (const [stringIndex, string] of inverter.strings.entries()) {
    const issue = stringIssue(string, {
      inverter: position,
      string: stringIndex + 1,
    });
    if (issue) return issue;
  }
  return null;
}

function stringIssue(
  string: SystemStringDraft,
  context: { inverter: number; string: number },
): EquipmentIssue | null {
  const issue =
    (!string.name.trim() && "stringName") ||
    (string.tracker !== null &&
      (string.tracker < 1 || string.tracker > 255) &&
      "tracker") ||
    (string.panelCount !== null && string.panelCount <= 0 && "moduleCount") ||
    (string.modulePeakPowerWatts !== null &&
      string.modulePeakPowerWatts <= 0 &&
      "modulePower") ||
    (!string.shading.every((entry) => {
      const from = timeToMinutes(entry.from);
      const to = timeToMinutes(entry.to);
      return from < to && entry.degree >= 0 && entry.degree <= 100;
    }) &&
      "shading");
  return issue ? { kind: issue, ...context } : null;
}

function deviceIssue(
  device: SystemEquipmentDraft,
  equipment: number,
): EquipmentIssue | null {
  if (!device.name.trim()) return { kind: "equipmentName", equipment };
  if (device.capacityWh !== null && device.capacityWh < 0)
    return { kind: "capacity", equipment };
  if (device.meterRole !== "" && device.kind !== "meter")
    return { kind: "meterRole", equipment };
  return null;
}

/** Formats a compass direction from an azimuth for compact management cards. @param degrees - Azimuth degrees. @returns Localizable direction key suffix. */
export function orientationKey(degrees: number | null): string {
  if (degrees === null) return "unknown";
  const directions = [
    "north",
    "northEast",
    "east",
    "southEast",
    "south",
    "southWest",
    "west",
    "northWest",
  ];
  return directions[Math.round(degrees / 45) % directions.length] ?? "unknown";
}
