import type {
  DeviceConfig,
  DeviceKind,
  MeterRole,
  ShadingEntry,
  StringConfig,
  TrackerConfig,
} from "../types";

export const ORIENTATION_OPTIONS = [
  [0, "Nord (0°)"],
  [45, "Nordost (45°)"],
  [90, "Ost (90°)"],
  [135, "Südost (135°)"],
  [180, "Süd (180°)"],
  [225, "Südwest (225°)"],
  [270, "West (270°)"],
  [315, "Nordwest (315°)"],
] as const;

export const DEVICE_KIND_LABELS: Record<DeviceKind, string> = {
  inverter: "Wechselrichter",
  meter: "Meter",
  battery: "Batterie",
  sensor: "Sensor",
};

export const METER_ROLE_LABELS: Record<MeterRole, string> = {
  grid: "Netzanschluss",
  consumption: "Verbrauch",
  production: "Erzeugung",
  submeter: "Unterzähler",
};

let shadingCounter = 0;

/** Creates a stable id for a shading row in the editable draft. */
export function nextShadingId(): string {
  shadingCounter += 1;
  return `shade-${shadingCounter}`;
}

/** Creates an empty optional shading row. */
export function emptyShadingEntry(): ShadingEntry {
  return {
    id: nextShadingId(),
    label: "",
    from: "",
    to: "",
    lossPercent: "",
  };
}

/** Creates an empty optional string configuration. */
export function emptyStringConfig(): StringConfig {
  return {
    moduleManufacturer: "",
    moduleModel: "",
    panelCount: "",
    modulePeakPowerWatts: "",
    orientationDegrees: "",
    tiltDegrees: "",
    shading: [],
  };
}

/** Reports whether a string configuration carries at least one value. */
export function hasStringConfig(
  config: StringConfig | null | undefined,
): config is StringConfig {
  if (!config) return false;
  const values = [
    config.moduleManufacturer,
    config.moduleModel,
    config.panelCount,
    config.modulePeakPowerWatts,
    config.orientationDegrees,
    config.tiltDegrees,
  ];
  return (
    values.some((value) => String(value ?? "").trim() !== "") ||
    config.shading.some(
      (entry) =>
        entry.label.trim() !== "" ||
        entry.from.trim() !== "" ||
        entry.to.trim() !== "" ||
        String(entry.lossPercent).trim() !== "",
    )
  );
}

/** Formats an azimuth in the compass labels used by the prototype. */
export function orientationLabel(degrees: number | ""): string {
  if (degrees === "") return "";
  const option = ORIENTATION_OPTIONS.find(([value]) => value === degrees);
  return option ? option[1] : `${degrees}°`;
}

/** Returns the compact summary shown while the string editor is collapsed. */
export function stringConfigSummary(config: StringConfig | null): string {
  if (!hasStringConfig(config)) return "";
  const parts: string[] = [];
  const count = String(config.panelCount ?? "").trim();
  const peak = String(config.modulePeakPowerWatts ?? "").trim();
  if (count && peak) parts.push(`${count} × ${peak} W`);
  else if (count) parts.push(`${count} Module`);
  else if (peak) parts.push(`${peak} W Module`);
  const moduleName = [config.moduleManufacturer, config.moduleModel]
    .map((value) => value.trim())
    .filter(Boolean)
    .join(" ");
  if (moduleName) parts.push(moduleName);
  const orientation = orientationLabel(config.orientationDegrees);
  if (orientation) parts.push(orientation);
  const tilt = String(config.tiltDegrees ?? "").trim();
  if (tilt !== "") parts.push(`${tilt}° Neigung`);
  const shading = config.shading.filter(
    (entry) =>
      entry.label.trim() !== "" ||
      entry.from.trim() !== "" ||
      entry.to.trim() !== "" ||
      String(entry.lossPercent).trim() !== "",
  ).length;
  if (shading > 0)
    parts.push(`${shading} Verschattung${shading === 1 ? "" : "en"}`);
  return parts.join(" · ");
}

/** Creates a tracker with empty optional metadata. */
export function emptyTracker(number = 1): TrackerConfig {
  return { number, stringName: "", stringConfig: null };
}

/** Creates a device draft of the requested kind. */
export function emptyDevice(
  kind: DeviceKind,
  index: number,
  id = `device-${index + 1}`,
): DeviceConfig {
  return {
    id,
    kind,
    name:
      kind === "inverter"
        ? `Wechselrichter ${index + 1}`
        : DEVICE_KIND_LABELS[kind] + ` ${index + 1}`,
    serial: "",
    manufacturer: "",
    model: "",
    firmware: "",
    capacityKw: "",
    capacityKwh: "",
    meterRole: kind === "meter" ? "grid" : "",
    trackers: kind === "inverter" ? [emptyTracker()] : [],
  };
}

/** Converts the editable draft into the API-oriented basis-point shape. */
export function shadingToBasisPoints(entry: ShadingEntry): {
  fromMinuteOfDay: number;
  toMinuteOfDay: number;
  label: string;
  lossBasisPoints: number;
} {
  const parseMinutes = (value: string) => {
    const [hours = "0", minutes = "0"] = value.split(":");
    return Number(hours) * 60 + Number(minutes);
  };
  return {
    fromMinuteOfDay: parseMinutes(entry.from),
    toMinuteOfDay: parseMinutes(entry.to),
    label: entry.label.trim(),
    lossBasisPoints: Math.round(Number(entry.lossPercent || 0) * 100),
  };
}
