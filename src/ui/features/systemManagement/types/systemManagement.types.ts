import { z } from "zod";

const id = z.uuid();

/** Persisted PV string returned by the nested inverter API. */
export const managedStringSchema = z.object({
  id,
  inverterId: id,
  name: z.string(),
  tracker: z.number().int().positive().nullable().default(null),
  panelCount: z.number().int().positive().nullable().default(null),
  panelManufacturer: z.string().nullable(),
  panelModel: z.string().nullable(),
  ratedPowerWatts: z.number().int().positive().nullable().default(null),
  moduleSpecificationSnapshot: z.unknown().nullable().default(null),
  modulePeakPowerWatts: z.number().int().positive().nullable().default(null),
  totalPeakPowerWatts: z.number().int().positive().nullable().default(null),
  orientationDegrees: z.number().int().nullable(),
  tiltDegrees: z.number().int().nullable(),
  temperatureCoefficientPpmPerCelsius: z
    .number()
    .int()
    .nullable()
    .default(null),
  shading: z
    .array(
      z.object({
        fromMinuteOfDay: z.number().int(),
        toMinuteOfDay: z.number().int(),
        label: z.string().default(""),
        lossBasisPoints: z.number().int(),
      }),
    )
    .default([]),
  effectiveFrom: z.number().int(),
  effectiveTo: z.number().int().nullable(),
});

export const managedTrackerSchema = z.object({
  id,
  number: z.number().int().min(1).max(255),
});

/** Persisted inverter aggregate returned by the nested inverter API. */
export const managedInverterSchema = z.object({
  id,
  systemId: id,
  name: z.string(),
  manufacturer: z.string().nullable(),
  model: z.string().nullable(),
  ratedPowerWatts: z.number().int().nullable(),
  serialReference: z.string().nullable().default(null),
  firmwareVersion: z.string().nullable().default(null),
  firmwareChangedAt: z.number().int().nullable().default(null),
  specificationSnapshot: z.unknown().nullable(),
  effectiveFrom: z.number().int(),
  effectiveTo: z.number().int().nullable(),
  version: z.number().int().positive(),
  trackers: z.array(managedTrackerSchema).default([]),
  strings: z.array(managedStringSchema).default([]),
});

/** Persisted meter, battery or sensor device of a system. */
export const managedEquipmentSchema = z.object({
  id,
  systemId: id,
  kind: z.enum(["meter", "battery", "sensor"]),
  name: z.string(),
  manufacturer: z.string().nullable().default(null),
  model: z.string().nullable().default(null),
  serialReference: z.string().nullable().default(null),
  meterRole: z
    .enum(["grid", "consumption", "production", "submeter"])
    .nullable()
    .default(null),
  capacityWh: z.number().int().nonnegative().nullable().default(null),
  effectiveFrom: z.number().int(),
  effectiveTo: z.number().int().nullable(),
  version: z.number().int().positive(),
});

/** Editable string values held locally until the equipment is saved. */
export interface SystemStringDraft {
  id?: string;
  effectiveFrom: number;
  effectiveTo: number | null;
  name: string;
  tracker: number | null;
  panelCount: number | null;
  panelManufacturer: string;
  panelModel: string;
  modulePeakPowerWatts: number | null;
  orientationDegrees: number | null;
  tiltDegrees: number | null;
  temperatureCoefficient: number | null;
  shading: {
    id: string;
    from: string;
    to: string;
    label: string;
    degree: number;
  }[];
  moduleSpecificationSnapshot: unknown;
}

/** One tracker of an inverter draft. */
export interface SystemTrackerDraft {
  id?: string;
  number: number;
}

/** Editable inverter with its trackers and strings, held locally until the equipment is saved. */
export interface SystemInverterDraft {
  id?: string;
  effectiveFrom: number;
  effectiveTo: number | null;
  name: string;
  manufacturer: string;
  model: string;
  ratedPowerWatts: number;
  specificationSnapshot: unknown;
  /** Serial the device reports under; kept as stored, so the inverter stays linked to its data. */
  serialReference?: string | null;
  /** Firmware the device last reported; read-only. */
  firmwareVersion?: string | null;
  /** Epoch milliseconds of the last firmware change; read-only. */
  firmwareChangedAt?: number | null;
  trackers: SystemTrackerDraft[];
  strings: SystemStringDraft[];
}

/** Editable meter, battery or sensor held locally until the equipment is saved. */
export interface SystemEquipmentDraft {
  id?: string;
  kind: "meter" | "battery" | "sensor";
  name: string;
  manufacturer: string;
  model: string;
  serialReference: string;
  meterRole: "grid" | "consumption" | "production" | "submeter" | "";
  capacityWh: number | null;
  effectiveFrom: number;
  effectiveTo: number | null;
}

export type ManagedInverter = z.infer<typeof managedInverterSchema>;
export type ManagedString = z.infer<typeof managedStringSchema>;
export type ManagedTracker = z.infer<typeof managedTrackerSchema>;
export type ManagedEquipment = z.infer<typeof managedEquipmentSchema>;
export type MeterRole = "grid" | "consumption" | "production" | "submeter";
