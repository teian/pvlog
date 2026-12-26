/* eslint-disable max-lines-per-function -- the manager couples filter state, the selectable list and the detail/editor pane */
import { DeviceSchemaDetail } from "@/features/deviceSchemas/components/DeviceSchemaDetail";
import { DeviceSchemaEditor } from "@/features/deviceSchemas/components/DeviceSchemaEditor";
import {
  useDeleteDeviceSchema,
  useDeviceSchemas,
} from "@/features/deviceSchemas/hooks/useDeviceSchemas";
import {
  deviceSchemaKindSchema,
  type DeviceSchema,
  type DeviceSchemaKind,
  type DeviceSchemaSource,
} from "@/features/deviceSchemas/types/deviceSchema.types";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Input,
  Skeleton,
} from "@/shared/components";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

type EditorMode =
  | { kind: "create" }
  | { kind: "override"; schema: DeviceSchema }
  | { kind: "edit"; schema: DeviceSchema }
  | null;

/** Lists device schemas and opens their detail or editor. @param props - The system and whether it may only be viewed. @returns The device-schema workspace. */
export function DeviceSchemaManager({
  systemId,
  readOnly,
}: {
  systemId: string;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const [kindFilter, setKindFilter] = useState<"all" | DeviceSchemaKind>("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | DeviceSchemaSource>(
    "all",
  );
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<EditorMode>(null);
  const schemas = useDeviceSchemas(systemId, {
    kind: kindFilter === "all" ? undefined : kindFilter,
    source: sourceFilter === "all" ? undefined : sourceFilter,
    search,
    limit: 100,
  });
  const remove = useDeleteDeviceSchema(systemId);

  if (schemas.isPending) return <Skeleton className="h-64 w-full" />;
  if (schemas.isError)
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("deviceSchemas.errors.loadTitle")}</AlertTitle>
        <AlertDescription>
          {t("deviceSchemas.errors.loadDescription")}
        </AlertDescription>
      </Alert>
    );

  const items = schemas.data.items;
  const selected =
    items.find((schema) => schema.id === selectedId) ?? items[0] ?? null;
  const showEditor = mode !== null;
  return (
    <div className="grid gap-4 lg:grid-cols-[21rem_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t("deviceSchemas.filters.kind")}
            className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm"
            onChange={(event) => {
              setKindFilter(event.target.value as "all" | DeviceSchemaKind);
            }}
            value={kindFilter}
          >
            <option value="all">{t("deviceSchemas.filters.allKinds")}</option>
            {deviceSchemaKindSchema.options.map((kind) => (
              <option key={kind} value={kind}>
                {t(`deviceSchemas.kinds.${kind}`)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("deviceSchemas.filters.source")}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            onChange={(event) => {
              setSourceFilter(event.target.value as "all" | DeviceSchemaSource);
            }}
            value={sourceFilter}
          >
            <option value="all">{t("deviceSchemas.filters.allSources")}</option>
            <option value="system">{t("deviceSchemas.sources.system")}</option>
            <option value="user">{t("deviceSchemas.sources.user")}</option>
          </select>
        </div>
        <Input
          aria-label={t("deviceSchemas.filters.search")}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
          placeholder={t("deviceSchemas.filters.searchPlaceholder")}
          value={search}
        />
        {!readOnly ? (
          <Button
            onClick={() => {
              setMode({ kind: "create" });
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <PlusIcon data-icon="inline-start" />
            {t("deviceSchemas.actions.new")}
          </Button>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {t("deviceSchemas.list.count", { count: schemas.data.total })}
        </p>
        {items.length === 0 ? (
          <Alert>
            <AlertTitle>{t("deviceSchemas.list.empty")}</AlertTitle>
            <AlertDescription>
              {t("deviceSchemas.list.emptyHint")}
            </AlertDescription>
          </Alert>
        ) : (
          <ul className="flex max-h-[38rem] flex-col gap-1 overflow-y-auto pr-1">
            {items.map((schema) => (
              <li key={schema.id}>
                <button
                  aria-current={
                    !showEditor && selected?.id === schema.id
                      ? "true"
                      : undefined
                  }
                  className={
                    !showEditor && selected?.id === schema.id
                      ? "flex w-full flex-col gap-1 rounded-md border border-brand bg-accent px-3 py-2 text-left text-sm"
                      : "flex w-full flex-col gap-1 rounded-md border border-transparent px-3 py-2 text-left text-sm hover:bg-accent"
                  }
                  onClick={() => {
                    setMode(null);
                    setSelectedId(schema.id);
                  }}
                  type="button"
                >
                  <span className="font-medium">
                    {schema.manufacturer} {schema.model}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline">
                      {t(`deviceSchemas.kinds.${schema.kind}`)}
                    </Badge>
                    <Badge
                      variant={
                        schema.source === "system" ? "secondary" : "success"
                      }
                    >
                      {t(`deviceSchemas.sources.${schema.source}`)}
                    </Badge>
                    <span
                      className={
                        !showEditor && selected?.id === schema.id
                          ? "text-xs text-foreground/80"
                          : "text-xs text-muted-foreground"
                      }
                    >
                      {t("deviceSchemas.list.mappings", {
                        count: schema.mappings.length,
                      })}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="min-w-0 rounded-lg border border-border bg-card p-4">
        {showEditor ? (
          <DeviceSchemaEditor
            existing={mode.kind === "create" ? undefined : mode.schema}
            fixedId={mode.kind === "override" ? mode.schema.id : undefined}
            onCancel={() => {
              setMode(null);
            }}
            onSaved={(saved) => {
              setMode(null);
              setSelectedId(saved.id);
            }}
            readOnly={readOnly}
            systemId={systemId}
          />
        ) : selected ? (
          <>
            <DeviceSchemaDetail
              busy={remove.isPending}
              onDelete={() => {
                remove.mutate(selected.id, {
                  onSuccess: () => {
                    setSelectedId(null);
                  },
                });
              }}
              onEdit={() => {
                setMode({ kind: "edit", schema: selected });
              }}
              onOverride={() => {
                setMode({ kind: "override", schema: selected });
              }}
              readOnly={readOnly}
              schema={selected}
            />
            {remove.isError ? (
              <p className="mt-3 text-sm text-destructive" role="alert">
                {t("deviceSchemas.errors.delete")}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("deviceSchemas.list.selectHint")}
          </p>
        )}
      </div>
    </div>
  );
}
