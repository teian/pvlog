import type { DeviceConfig, StringConfig, TrackerConfig } from "../types";
import {
  FLEET_PLANTS,
  fleetLast,
  fleetStatus,
  type FleetScenario,
} from "./fleet";

export type SourceTransmission = "API-Push" | "Historischer Import" | "";

export interface DemoSystem {
  id: string;
  name: string;
  description: string;
  location: string;
  timezone: string;
  commissioning: string;
  interval: number;
  capacity: number | null;
  color: string;
  ratio: number;
  archived: boolean;
  source: SourceTransmission;
  sourceProfile: "generic" | "smalog" | "sbfspot";
  loggerName: string;
  sharedLogger: boolean;
  devices: DeviceConfig[];
  tariffs: { feedIn: string; consumption: string; validFrom: string };
  sharing: boolean;
  discover: boolean;
  lastReceive: string | null;
}

export const SOURCE_PROFILE_LABELS = {
  generic: "Generisch (HTTP/API)",
  smalog: "smalog",
  sbfspot: "SBFspot",
} as const;

function stringConfig(
  manufacturer: string,
  model: string,
  count: number,
  peak: number,
  orientation: number,
  tilt: number,
  shading: StringConfig["shading"] = [],
): StringConfig {
  return {
    moduleManufacturer: manufacturer,
    moduleModel: model,
    panelCount: count,
    modulePeakPowerWatts: peak,
    orientationDegrees: orientation,
    tiltDegrees: tilt,
    shading,
  };
}

function tracker(
  number: number,
  stringName: string,
  share: number,
  color: string,
  config: StringConfig | null = null,
): TrackerConfig {
  return { number, stringName, share, color, stringConfig: config };
}

function inverter(
  id: string,
  name: string,
  serial: string,
  capacityKw: number,
  share: number,
  phases: number,
  firmware: string,
  trackers: TrackerConfig[],
  model = "SMA",
): DeviceConfig {
  return {
    id,
    kind: "inverter",
    name,
    serial,
    manufacturer: "SMA",
    model,
    firmware,
    capacityKw,
    capacityKwh: "",
    meterRole: "",
    trackers,
    share,
    phases,
  };
}

export const GEHANN_DEVICES: DeviceConfig[] = [
  inverter(
    "wr2",
    "SolarGehannWR2",
    "2000000002",
    5.94,
    0.689,
    3,
    "2.10.0",
    [
      tracker(
        1,
        "Dach Ost",
        0.56,
        "var(--primary)",
        stringConfig("Trina Solar", "Vertex S+ 420 W", 8, 420, 90, 25),
      ),
      tracker(
        3,
        "Dach West",
        0.44,
        "var(--brand)",
        stringConfig("Trina Solar", "Vertex S+ 430 W", 6, 430, 270, 25, [
          {
            id: "shade-kamin",
            label: "Kamin",
            from: "16:00",
            to: "17:30",
            lossPercent: 35,
          },
        ]),
      ),
    ],
    "STP 6.0-3SE-40",
  ),
  inverter(
    "wr1",
    "SolarGehannWR1",
    "2000000001",
    3.96,
    0.311,
    1,
    "2.08.0",
    [
      tracker(
        1,
        "Dach Süd",
        0.65,
        "var(--primary)",
        stringConfig("Trina Solar", "Vertex S 435 W", 6, 435, 180, 35),
      ),
      tracker(2, "Carport", 0.35, "var(--brand)"),
    ],
    "SB 3.0-1AV-41",
  ),
  {
    id: "meter-grid",
    kind: "meter",
    name: "Netzzähler",
    serial: "MTR-0001",
    manufacturer: "SMA",
    model: "Energy Meter",
    firmware: "1.2.3",
    capacityKw: "",
    capacityKwh: "",
    meterRole: "grid",
    trackers: [],
  },
  {
    id: "battery-1",
    kind: "battery",
    name: "Batteriespeicher",
    serial: "BAT-0001",
    manufacturer: "SMA",
    model: "Sunny Boy Storage",
    firmware: "2.0.4",
    capacityKw: "",
    capacityKwh: 10,
    meterRole: "",
    trackers: [],
  },
];

export function demoDevicesForSystem(
  systemId: string,
): DeviceConfig[] {
  if (systemId === "gehann") return cloneDevices(GEHANN_DEVICES);
  if (systemId === "sbf") {
    return [
      inverter(
        "sbf-wr1",
        "SolarWechselrichter 1",
        "3000123456",
        3.6,
        0.6,
        3,
        "3.10.18.R",
        [
          tracker(1, "Dach West", 0.6, "var(--primary)"),
          tracker(2, "Dach Nord", 0.4, "var(--brand)"),
        ],
      ),
      inverter(
        "sbf-wr2",
        "SolarWechselrichter 2",
        "3000654321",
        2.34,
        0.4,
        1,
        "2.4.6.R",
        [
          tracker(1, "", 0.55, "var(--primary)"),
          tracker(2, "Garage", 0.45, "var(--brand)"),
        ],
      ),
    ];
  }
  if (systemId === "live") {
    return [
      inverter(
        "live-wr1",
        "Wechselrichter Live",
        "4000000001",
        7.2,
        1,
        3,
        "1.8.0",
        [
          tracker(1, "Süddach", 0.62, "var(--primary)"),
          tracker(2, "Westdach", 0.38, "var(--brand)"),
        ],
      ),
    ];
  }
  return [];
}

export function cloneDevices(devices: DeviceConfig[]): DeviceConfig[] {
  return devices.map((device) => ({
    ...device,
    trackers: device.trackers.map((item) => ({
      ...item,
      stringConfig: item.stringConfig
        ? {
            ...item.stringConfig,
            shading: item.stringConfig.shading.map((shade) => ({ ...shade })),
          }
        : null,
    })),
  }));
}

export function createInitialSystems(): DemoSystem[] {
  return FLEET_PLANTS.map((plant) => ({
    id: plant.id,
    name: plant.name,
    description:
      plant.id === "gehann" ? "PV-Anlage mit 2 Wechselrichtern" : "",
    location: "Deutschland",
    timezone: "Europe/Berlin",
    commissioning: plant.id === "gehann" ? "2012-07-11" : "",
    interval: 300,
    capacity: plant.capacity,
    color: plant.color,
    ratio: plant.ratio,
    archived: false,
    source: "API-Push",
    sourceProfile:
      plant.id === "sbf" ? "sbfspot" : plant.id === "gehann" ? "smalog" : "generic",
    loggerName:
      plant.id === "sbf"
        ? "SBFspot-Logger"
        : plant.id === "live"
          ? "Live-API"
          : "Gemeinsamer Logger",
    sharedLogger: true,
    devices: demoDevicesForSystem(plant.id),
    tariffs: { feedIn: "0.195", consumption: "0.32", validFrom: "2026-01-01" },
    sharing: false,
    discover: false,
    lastReceive: null,
  }));
}

export function createBlankSystem(): DemoSystem {
  return {
    id: `new-${String(Date.now())}`,
    name: "",
    description: "",
    location: "",
    timezone: "Europe/Berlin",
    commissioning: "",
    interval: 300,
    capacity: null,
    color: "var(--chart-3)",
    ratio: 1,
    archived: false,
    source: "API-Push",
    sourceProfile: "generic",
    loggerName: "Gemeinsamer Logger",
    sharedLogger: true,
    devices: [
      {
        id: `new-device-${String(Date.now())}`,
        kind: "inverter",
        name: "Wechselrichter 1",
        serial: "",
        manufacturer: "",
        model: "",
        firmware: "",
        capacityKw: "",
        capacityKwh: "",
        meterRole: "",
        trackers: [
          {
            number: 1,
            stringName: "",
            stringConfig: null,
            share: 1,
            color: "var(--primary)",
          },
        ],
        share: 1,
        phases: 1,
      },
    ],
    tariffs: { feedIn: "0.195", consumption: "0.32", validFrom: "2026-01-01" },
    sharing: false,
    discover: false,
    lastReceive: null,
  };
}

export function systemInverters(system: DemoSystem): DeviceConfig[] {
  return system.devices.filter((device) => device.kind === "inverter");
}

export function systemCounts(system: DemoSystem): {
  inverters: number;
  mppts: number | null;
  strings: number | null;
} {
  if (system.discover) return { inverters: 0, mppts: null, strings: null };
  const inverters = systemInverters(system);
  return {
    inverters: inverters.length,
    mppts: inverters.reduce((sum, device) => sum + device.trackers.length, 0),
    strings: inverters.reduce(
      (sum, device) =>
        sum + device.trackers.filter((tracker) => tracker.stringName).length,
      0,
    ),
  };
}

export function capacityFromDevices(system: DemoSystem): number | null {
  const inverters = systemInverters(system);
  if (!inverters.length) return null;
  const values = inverters.map((device) => Number(device.capacityKw || 0));
  return values.every((value) => value > 0)
    ? values.reduce((sum, value) => sum + value, 0)
    : null;
}

export function systemSourceLabel(system: DemoSystem): string {
  if (system.source === "Historischer Import") return "Dateiimport";
  if (system.source !== "API-Push") return "Nicht eingerichtet";
  if (!system.sharedLogger && system.devices.length > 1)
    return "Eigene Geräteanbindungen";
  return system.sourceProfile && system.sourceProfile !== "generic"
    ? `API · ${SOURCE_PROFILE_LABELS[system.sourceProfile]}`
    : "API (automatisch)";
}

export type SystemStatus = "current" | "stale" | "none" | "archived";

export function systemStatus(
  system: DemoSystem,
  scenario: FleetScenario,
): SystemStatus {
  if (system.archived) return "archived";
  if (system.id.startsWith("new-")) return "none";
  const plant = FLEET_PLANTS.find((item) => item.id === system.id);
  if (!plant) return "none";
  return fleetStatus(plant, scenario);
}

export const SYSTEM_STATUS_LABELS: Record<SystemStatus, string> = {
  current: "Aktuelle Daten",
  stale: "Veraltete Daten",
  none: "Keine Daten",
  archived: "Archiviert",
};

export function systemLast(
  system: DemoSystem,
  scenario: FleetScenario,
): string {
  const status = systemStatus(system, scenario);
  if (status === "archived") return "Außer Betrieb";
  if (system.id.startsWith("new-")) return "Noch kein Empfang";
  const plant = FLEET_PLANTS.find((item) => item.id === system.id);
  return plant ? fleetLast(plant, scenario) : "Noch keine Daten";
}

export function plantFactor(deviceId: string): number {
  if (deviceId === "wr2") return 0.689;
  if (deviceId === "wr1") return 0.311;
  return 1;
}
