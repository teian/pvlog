import {
  deviceSchemaListSchema,
  deviceSchemaSchema,
  type DeviceSchema,
  type DeviceSchemaInput,
  type DeviceSchemaList,
  type DeviceSchemaListQuery,
} from "@/features/deviceSchemas/types/deviceSchema.types";
import { sessionJsonRequest } from "@/shared/api/sessionRequest";

const collection = (systemId: string) =>
  `/api/v1/systems/${systemId}/device-schemas`;

function queryString(query: DeviceSchemaListQuery): string {
  const parameters = new URLSearchParams();
  if (query.kind) parameters.set("kind", query.kind);
  if (query.source) parameters.set("source", query.source);
  const search = query.search?.trim().slice(0, 80);
  if (search) parameters.set("search", search);
  const manufacturer = query.manufacturer?.trim().slice(0, 80);
  if (manufacturer) parameters.set("manufacturer", manufacturer);
  parameters.set("offset", String(Math.max(0, query.offset ?? 0)));
  parameters.set(
    "limit",
    String(Math.min(100, Math.max(1, query.limit ?? 50))),
  );
  return parameters.toString();
}

/** Lists bundled and user schemas of a system. @param systemId - Owning system. @param query - Filters and pagination. @returns The validated schema page. */
export async function fetchDeviceSchemas(
  systemId: string,
  query: DeviceSchemaListQuery,
): Promise<DeviceSchemaList> {
  return deviceSchemaListSchema.parse(
    await sessionJsonRequest(`${collection(systemId)}?${queryString(query)}`),
  );
}

/** Loads one schema by identifier. @param systemId - Owning system. @param schemaId - Schema slug. @returns The validated schema. */
export async function fetchDeviceSchema(
  systemId: string,
  schemaId: string,
): Promise<DeviceSchema> {
  return deviceSchemaSchema.parse(
    await sessionJsonRequest(
      `${collection(systemId)}/${encodeURIComponent(schemaId)}`,
    ),
  );
}

/** Creates, replaces or overrides a user schema. @param systemId - Owning system. @param schemaId - Stable schema slug. @param input - Schema definition. @returns The stored user schema. */
export async function saveDeviceSchema(
  systemId: string,
  schemaId: string,
  input: DeviceSchemaInput,
): Promise<DeviceSchema> {
  return deviceSchemaSchema.parse(
    await sessionJsonRequest(
      `${collection(systemId)}/${encodeURIComponent(schemaId)}`,
      { method: "PUT", body: JSON.stringify(input) },
    ),
  );
}

/** Deletes a user schema, restoring a bundled schema it overrode. @param systemId - Owning system. @param schemaId - Schema slug. @returns Completion after deletion. */
export async function deleteDeviceSchema(
  systemId: string,
  schemaId: string,
): Promise<void> {
  await sessionJsonRequest(
    `${collection(systemId)}/${encodeURIComponent(schemaId)}`,
    { method: "DELETE" },
  );
}
