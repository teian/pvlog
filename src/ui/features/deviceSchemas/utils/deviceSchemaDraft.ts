import type {
  DeviceSchema,
  DeviceSchemaAggregation,
  DeviceSchemaAttributes,
  DeviceSchemaDataType,
  DeviceSchemaInput,
  DeviceSchemaKind,
  DeviceSchemaMapping,
  DeviceSchemaStatusLabel,
  DeviceSchemaTargetKind,
} from "@/features/deviceSchemas/types/deviceSchema.types";

/** Editable status-code entry of a mapping. */
export interface StatusLabelDraft {
  code: string;
  label: string;
  state: string;
}

/** Editable mapping held locally until the schema is saved. */
export interface MappingDraft {
  sourceKey: string;
  targetKey: string;
  displayName: string;
  dataType: DeviceSchemaDataType;
  unit: string;
  scale: string;
  aggregation: DeviceSchemaAggregation;
  targetKind: DeviceSchemaTargetKind;
  statusLabelsText: string;
}

/** Editable schema values held locally until saved. */
export interface DeviceSchemaDraft {
  id: string;
  kind: DeviceSchemaKind;
  manufacturer: string;
  model: string;
  modelAliases: string;
  description: string;
  catalogEntryId: string;
  ratedPowerWatts: string;
  phaseCount: string;
  mpptCount: string;
  capacityWh: string;
  nominalVoltageMillivolts: string;
  efficiencyBasisPoints: string;
  meterRole: string;
  mappings: MappingDraft[];
}

/** Builds a slug from a manufacturer and model. @param manufacturer - Manufacturer name. @param model - Model name. @returns A lowercase schema identifier. */
export function schemaSlug(manufacturer: string, model: string): string {
  return `${manufacturer} ${model}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** Creates an empty schema draft of one kind. @param kind - Kind to create. @returns Editable defaults. */
export function emptyDeviceSchemaDraft(
  kind: DeviceSchemaKind = "inverter",
): DeviceSchemaDraft {
  return {
    id: "",
    kind,
    manufacturer: "",
    model: "",
    modelAliases: "",
    description: "",
    catalogEntryId: "",
    ratedPowerWatts: "",
    phaseCount: kind === "inverter" || kind === "meter" ? "3" : "",
    mpptCount: kind === "inverter" ? "2" : "",
    capacityWh: "",
    nominalVoltageMillivolts: "",
    efficiencyBasisPoints: "",
    meterRole: kind === "meter" ? "grid" : "",
    mappings: [emptyMappingDraft()],
  };
}

/** Creates an empty mapping row. @returns Default mapping values. */
export function emptyMappingDraft(): MappingDraft {
  return {
    sourceKey: "",
    targetKey: "",
    displayName: "",
    dataType: "integer",
    unit: "W",
    scale: "0",
    aggregation: "mean",
    targetKind: "inverter",
    statusLabelsText: "",
  };
}

/** Formats status labels as editable lines. @param labels - Status-code labels. @returns Lines of `code=label=state`. */
function formatStatusLabels(labels: DeviceSchemaStatusLabel[]): string {
  return labels
    .map((label) => [label.code, label.label, label.state ?? ""].join("="))
    .join("\n");
}

/** Parses editable status-label lines. @param text - Lines of `code=label=state`. @returns Parsed labels. */
export function parseStatusLabels(text: string): DeviceSchemaStatusLabel[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [code, label, state] = line.split("=").map((part) => part.trim());
      return {
        code: Number(code),
        label: label ?? "",
        state: state ? state : null,
      };
    });
}

/** Builds a draft from a stored schema. @param schema - Stored schema. @returns Editable draft. */
export function draftFromSchema(schema: DeviceSchema): DeviceSchemaDraft {
  const attributes = schema.attributes;
  return {
    id: schema.id,
    kind: schema.kind,
    manufacturer: schema.manufacturer,
    model: schema.model,
    modelAliases: schema.modelAliases.join(", "),
    description: schema.description ?? "",
    catalogEntryId: schema.catalogEntryId ?? "",
    ratedPowerWatts: attributes.ratedPowerWatts?.toString() ?? "",
    phaseCount: attributes.phaseCount?.toString() ?? "",
    mpptCount: attributes.mpptCount?.toString() ?? "",
    capacityWh: attributes.capacityWh?.toString() ?? "",
    nominalVoltageMillivolts:
      attributes.nominalVoltageMillivolts?.toString() ?? "",
    efficiencyBasisPoints: attributes.efficiencyBasisPoints?.toString() ?? "",
    meterRole: attributes.meterRole ?? "",
    mappings: schema.mappings.map((mapping) => ({
      sourceKey: mapping.sourceKey,
      targetKey: mapping.targetKey,
      displayName: mapping.displayName ?? "",
      dataType: mapping.dataType,
      unit: mapping.unit,
      scale: String(mapping.scale),
      aggregation: mapping.aggregation,
      targetKind: mapping.targetKind,
      statusLabelsText: formatStatusLabels(mapping.statusLabels),
    })),
  };
}

const optionalNumber = (value: string): number | null =>
  value.trim() === "" ? null : Number(value);

const optionalText = (value: string): string | null =>
  value.trim() === "" ? null : value.trim();

/** Converts a draft into the API input, omitting fields that do not apply to its kind. @param draft - Editable draft. @returns Schema input. */
export function inputFromDraft(draft: DeviceSchemaDraft): DeviceSchemaInput {
  const attributes: DeviceSchemaAttributes = {
    ratedPowerWatts:
      draft.kind === "inverter" || draft.kind === "solar_module"
        ? optionalNumber(draft.ratedPowerWatts)
        : null,
    phaseCount:
      draft.kind === "inverter" || draft.kind === "meter"
        ? optionalNumber(draft.phaseCount)
        : null,
    mpptCount:
      draft.kind === "inverter" ? optionalNumber(draft.mpptCount) : null,
    capacityWh:
      draft.kind === "battery" ? optionalNumber(draft.capacityWh) : null,
    nominalVoltageMillivolts:
      draft.kind === "battery"
        ? optionalNumber(draft.nominalVoltageMillivolts)
        : null,
    efficiencyBasisPoints:
      draft.kind === "solar_module"
        ? optionalNumber(draft.efficiencyBasisPoints)
        : null,
    meterRole:
      draft.kind === "meter" && draft.meterRole !== ""
        ? (draft.meterRole as DeviceSchemaAttributes["meterRole"])
        : null,
  };
  const mappings: DeviceSchemaMapping[] = draft.mappings
    .filter((mapping) => mapping.sourceKey.trim() && mapping.targetKey.trim())
    .map((mapping) => ({
      sourceKey: mapping.sourceKey.trim(),
      targetKey: mapping.targetKey.trim(),
      displayName: optionalText(mapping.displayName),
      dataType: mapping.dataType,
      unit: mapping.unit.trim(),
      scale: Number(mapping.scale) || 0,
      aggregation: mapping.aggregation,
      targetKind: mapping.targetKind,
      statusLabels: parseStatusLabels(mapping.statusLabelsText),
    }));
  return {
    kind: draft.kind,
    manufacturer: draft.manufacturer.trim(),
    model: draft.model.trim(),
    modelAliases: draft.modelAliases
      .split(",")
      .map((alias) => alias.trim())
      .filter(Boolean),
    description: optionalText(draft.description),
    catalogEntryId:
      draft.kind === "inverter" || draft.kind === "solar_module"
        ? optionalText(draft.catalogEntryId)
        : null,
    attributes,
    mappings,
  };
}
