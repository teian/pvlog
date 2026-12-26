import { z } from "zod";

const id = z.uuid();

/** A device a data source reported that matches no equipment of the system. */
export const discoveryProposalSchema = z.object({
  id,
  deviceSerial: z.string(),
  kind: z.enum(["inverter", "meter", "battery", "sensor"]).default("inverter"),
  manufacturer: z.string().nullable().default(null),
  reportedName: z.string().nullable().default(null),
  model: z.string().nullable().default(null),
  firmware: z.string().nullable().default(null),
  role: z
    .enum(["grid", "consumption", "production", "submeter"])
    .nullable()
    .default(null),
  capacityWh: z.number().int().nonnegative().nullable().default(null),
  state: z.enum(["open", "dismissed"]),
  trackers: z.array(z.number().int().min(1).max(255)).default([]),
  channelCount: z.number().int().nonnegative(),
  firstSeenAtEpochMillis: z.number().int(),
  lastSeenAtEpochMillis: z.number().int(),
});

/** The equipment an adoption created. */
export const adoptedEquipmentSchema = z.object({
  equipmentId: id.optional(),
  kind: z.enum(["inverter", "meter", "battery", "sensor"]).default("inverter"),
  inverterId: id.nullable().default(null),
  strings: z
    .array(
      z.object({
        stringId: id,
        tracker: z.number().int().nullable().default(null),
        name: z.string(),
      }),
    )
    .default([]),
  boundChannels: z.number().int().nonnegative(),
});

export type DiscoveryProposal = z.infer<typeof discoveryProposalSchema>;
export type AdoptedEquipment = z.infer<typeof adoptedEquipmentSchema>;
export type DiscoveryDeviceKind = DiscoveryProposal["kind"];

/**
 * How a proposed device is taken over as equipment.
 *
 * @property name - Name of the adopted device.
 * @property strings - Strings to create for an inverter; a meter, battery or sensor takes none.
 */
export interface DiscoveryAdoption {
  name: string;
  strings: {
    tracker: number | null;
    name: string;
    capacityWatts?: number;
  }[];
}
