export type DeviceKind = "inverter" | "meter" | "battery" | "sensor";

export type MeterRole = "grid" | "consumption" | "production" | "submeter";

export interface ShadingEntry {
  id: string;
  label: string;
  from: string;
  to: string;
  lossPercent: number | "";
}

export interface StringConfig {
  moduleManufacturer: string;
  moduleModel: string;
  panelCount: number | "";
  modulePeakPowerWatts: number | "";
  orientationDegrees: number | "";
  tiltDegrees: number | "";
  shading: ShadingEntry[];
}

export interface TrackerConfig {
  number: number;
  stringName: string;
  stringConfig: StringConfig | null;
  /** Share of the inverter DC power for the demo readings. */
  share?: number;
  /** SVG colour token for the MPPT chart. */
  color?: string;
}

export interface DeviceConfig {
  id: string;
  kind: DeviceKind;
  name: string;
  serial: string;
  manufacturer: string;
  model: string;
  firmware: string;
  /** Installed PV capacity in kWp; only used for inverters. */
  capacityKw: number | "";
  /** Battery capacity in kWh; only used for batteries. */
  capacityKwh: number | "";
  /** Grid-tie role; only used for meters. */
  meterRole: MeterRole | "";
  trackers: TrackerConfig[];
  /** Share of the plant yield for the demo readings. */
  share?: number;
  /** Number of AC phases for the demo inverter view. */
  phases?: number;
  /** Per-device connection used by the demo data-source section. */
  source?: "API-Push" | "Historischer Import" | "";
  profile?: "generic" | "smalog" | "sbfspot";
}
