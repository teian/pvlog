import type { DeviceSchema } from "@/features/deviceSchemas/types/deviceSchema.types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** Shows one device schema with its attributes, channel mappings and status labels. @param props - The schema, write permission and action callbacks. @returns The schema detail panel. */
export function DeviceSchemaDetail({
  schema,
  readOnly,
  busy,
  onEdit,
  onOverride,
  onDelete,
}: {
  schema: DeviceSchema;
  readOnly: boolean;
  busy: boolean;
  onEdit: () => void;
  onOverride: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const attributes = Object.entries(schema.attributes).filter(
    ([, value]) => value !== null && value !== undefined,
  );
  const statusLabel = (code: number, label: string, state: string | null) =>
    state === null
      ? `${String(code)} → ${label}`
      : `${String(code)} → ${label} (${t(`deviceSchemas.states.${state}`)})`;
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">
              {schema.manufacturer} {schema.model}
            </h3>
            <Badge
              variant={schema.source === "system" ? "secondary" : "success"}
            >
              {t(`deviceSchemas.sources.${schema.source}`)}
            </Badge>
            <Badge variant="outline">
              {t(`deviceSchemas.kinds.${schema.kind}`)}
            </Badge>
          </div>
          <p className="mt-1 font-mono text-xs text-muted-foreground">
            {`${schema.id} · ${t("deviceSchemas.detail.revision", { revision: schema.revision, version: schema.version })}`}
          </p>
          {schema.description ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {schema.description}
            </p>
          ) : null}
        </div>
        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-2">
            {schema.source === "system" ? (
              <Button onClick={onOverride} size="sm" variant="outline">
                <PlusIcon data-icon="inline-start" />
                {t("deviceSchemas.actions.override")}
              </Button>
            ) : (
              <>
                <Button onClick={onEdit} size="sm" variant="outline">
                  <PencilIcon data-icon="inline-start" />
                  {t("deviceSchemas.actions.edit")}
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button disabled={busy} size="sm" variant="outline">
                      <Trash2Icon data-icon="inline-start" />
                      {t("deviceSchemas.actions.delete")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {t("deviceSchemas.actions.deleteTitle")}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("deviceSchemas.actions.deleteDescription", {
                          name: schema.id,
                        })}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>
                        {t("deviceSchemas.actions.cancel")}
                      </AlertDialogCancel>
                      <AlertDialogAction onClick={onDelete}>
                        {t("deviceSchemas.actions.deleteConfirm")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )}
          </div>
        ) : null}
      </header>

      {schema.modelAliases.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("deviceSchemas.detail.aliases", {
            aliases: schema.modelAliases.join(", "),
          })}
        </p>
      ) : null}
      {schema.catalogEntryId ? (
        <p className="font-mono text-xs text-muted-foreground">
          {t("deviceSchemas.detail.catalogEntry", {
            id: schema.catalogEntryId,
          })}
        </p>
      ) : null}

      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">
          {t("deviceSchemas.detail.attributes")}
        </h4>
        {attributes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("deviceSchemas.detail.noAttributes")}
          </p>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr_auto_1fr]">
            {attributes.map(([key, value]) => (
              <div className="contents" key={key}>
                <dt className="text-muted-foreground">
                  {t(`deviceSchemas.attributes.${key}`)}
                </dt>
                <dd className="font-mono">
                  {key === "meterRole"
                    ? t(`equipment.roles.${String(value)}`)
                    : String(value)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="text-sm font-semibold">
          {t("deviceSchemas.detail.mappings", {
            count: schema.mappings.length,
          })}
        </h4>
        {schema.mappings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("deviceSchemas.detail.noMappings")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("deviceSchemas.mapping.sourceKey")}</TableHead>
                  <TableHead>{t("deviceSchemas.mapping.targetKey")}</TableHead>
                  <TableHead>{t("deviceSchemas.mapping.unit")}</TableHead>
                  <TableHead>
                    {t("deviceSchemas.mapping.aggregation")}
                  </TableHead>
                  <TableHead>{t("deviceSchemas.mapping.targetKind")}</TableHead>
                  <TableHead>
                    {t("deviceSchemas.mapping.statusLabels")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {schema.mappings.map((mapping) => (
                  <TableRow key={`${mapping.sourceKey}-${mapping.targetKey}`}>
                    <TableCell className="font-mono text-xs">
                      {mapping.sourceKey}
                      {mapping.displayName ? (
                        <span className="block text-muted-foreground">
                          {mapping.displayName}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {mapping.targetKey}
                    </TableCell>
                    <TableCell>
                      {mapping.unit}
                      {mapping.scale > 0 ? ` · ${String(mapping.scale)}` : ""}
                    </TableCell>
                    <TableCell>
                      {t(`deviceSchemas.aggregations.${mapping.aggregation}`)}
                    </TableCell>
                    <TableCell>
                      {t(`deviceSchemas.targetKinds.${mapping.targetKind}`)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {mapping.statusLabels.length > 0
                        ? mapping.statusLabels.map((entry) => (
                            <span className="block" key={entry.code}>
                              {statusLabel(
                                entry.code,
                                entry.label,
                                entry.state,
                              )}
                            </span>
                          ))
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
