import { z } from "zod";

/** Equipment kind a device schema describes. */
export const deviceSchemaKindSchema = z.enum([
  "inverter",
  "meter",
  "battery",
  "sensor",
  "solar_module",
]);
export type DeviceSchemaKind = z.infer<typeof deviceSchemaKindSchema>;

/** Who provided a device schema. */
export const deviceSchemaSourceSchema = z.enum(["system", "user"]);
export type DeviceSchemaSource = z.infer<typeof deviceSchemaSourceSchema>;

/** Channel typing declared by a schema mapping. */
export const deviceSchemaDataTypeSchema = z.enum([
  "integer",
  "decimal",
  "boolean",
  "counter",
]);
export type DeviceSchemaDataType = z.infer<typeof deviceSchemaDataTypeSchema>;

/** Aggregation kind of a mapped channel. */
export const deviceSchemaAggregationSchema = z.enum([
  "mean",
  "sum",
  "min",
  "max",
  "last",
  "counter_delta",
]);
export type DeviceSchemaAggregation = z.infer<
  typeof deviceSchemaAggregationSchema
>;

/** Canonical target kind of a mapped channel. */
export const deviceSchemaTargetKindSchema = z.enum([
  "inverter",
  "tracker",
  "meter",
  "battery",
  "sensor",
]);
export type DeviceSchemaTargetKind = z.infer<
  typeof deviceSchemaTargetKindSchema
>;

/** Meaning of one numeric status code of a mapping. */
export const deviceSchemaStatusLabelSchema = z.object({
  code: z.number().int(),
  label: z.string().min(1),
  state: z.string().nullable().default(null),
});
export type DeviceSchemaStatusLabel = z.infer<
  typeof deviceSchemaStatusLabelSchema
>;

/** One source-key to canonical-channel mapping. */
export const deviceSchemaMappingSchema = z.object({
  sourceKey: z.string().min(1),
  targetKey: z.string().min(1),
  displayName: z.string().nullable().default(null),
  dataType: deviceSchemaDataTypeSchema,
  unit: z.string().min(1),
  scale: z.number().int().min(0).max(9),
  aggregation: deviceSchemaAggregationSchema,
  targetKind: deviceSchemaTargetKindSchema,
  statusLabels: z.array(deviceSchemaStatusLabelSchema).default([]),
});
export type DeviceSchemaMapping = z.infer<typeof deviceSchemaMappingSchema>;

/** Kind-specific technical defaults of a schema. */
export const deviceSchemaAttributesSchema = z.object({
  ratedPowerWatts: z.number().int().positive().nullable().default(null),
  phaseCount: z.number().int().min(1).max(3).nullable().default(null),
  mpptCount: z.number().int().min(1).max(255).nullable().default(null),
  capacityWh: z.number().int().positive().nullable().default(null),
  nominalVoltageMillivolts: z
    .number()
    .int()
    .positive()
    .nullable()
    .default(null),
  efficiencyBasisPoints: z
    .number()
    .int()
    .min(1)
    .max(10_000)
    .nullable()
    .default(null),
  meterRole: z
    .enum(["grid", "consumption", "production", "submeter"])
    .nullable()
    .default(null),
});
export type DeviceSchemaAttributes = z.infer<
  typeof deviceSchemaAttributesSchema
>;

/** A bundled or user-defined device schema. */
export const deviceSchemaSchema = z.object({
  id: z.string().min(1),
  kind: deviceSchemaKindSchema,
  manufacturer: z.string().min(1),
  model: z.string().min(1),
  modelAliases: z.array(z.string()).default([]),
  revision: z.string().min(1),
  source: deviceSchemaSourceSchema,
  description: z.string().nullable().default(null),
  catalogEntryId: z.string().nullable().default(null),
  attributes: deviceSchemaAttributesSchema.default({
    ratedPowerWatts: null,
    phaseCount: null,
    mpptCount: null,
    capacityWh: null,
    nominalVoltageMillivolts: null,
    efficiencyBasisPoints: null,
    meterRole: null,
  }),
  mappings: z.array(deviceSchemaMappingSchema).default([]),
  createdAtEpochMillis: z.number().int().nullable().default(null),
  updatedAtEpochMillis: z.number().int().nullable().default(null),
  version: z.number().int().positive(),
});
export type DeviceSchema = z.infer<typeof deviceSchemaSchema>;

/** One page of device schemas returned by the list endpoint. */
export const deviceSchemaListSchema = z.object({
  revision: z.string(),
  total: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  items: z.array(deviceSchemaSchema),
});
export type DeviceSchemaList = z.infer<typeof deviceSchemaListSchema>;

/** Input sent when creating, replacing or overriding a user schema. */
export interface DeviceSchemaInput {
  kind: DeviceSchemaKind;
  manufacturer: string;
  model: string;
  modelAliases: string[];
  description: string | null;
  catalogEntryId: string | null;
  attributes: DeviceSchemaAttributes;
  mappings: DeviceSchemaMapping[];
}

/** List filters and pagination of the device-schema workspace. */
export interface DeviceSchemaListQuery {
  kind?: DeviceSchemaKind | undefined;
  source?: DeviceSchemaSource | undefined;
  search?: string | undefined;
  manufacturer?: string | undefined;
  offset?: number | undefined;
  limit?: number | undefined;
}
