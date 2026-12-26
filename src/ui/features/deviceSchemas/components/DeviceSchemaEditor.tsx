/* eslint-disable max-lines-per-function -- the editor keeps the identity, attributes and mapping list of one schema together */
import { DeviceSchemaAttributeFields } from "@/features/deviceSchemas/components/DeviceSchemaAttributeFields";
import { MappingRowEditor } from "@/features/deviceSchemas/components/MappingRowEditor";
import { useSaveDeviceSchema } from "@/features/deviceSchemas/hooks/useDeviceSchemas";
import {
  deviceSchemaKindSchema,
  type DeviceSchema,
} from "@/features/deviceSchemas/types/deviceSchema.types";
import {
  draftFromSchema,
  emptyDeviceSchemaDraft,
  emptyMappingDraft,
  inputFromDraft,
  schemaSlug,
  type DeviceSchemaDraft,
  type MappingDraft,
} from "@/features/deviceSchemas/utils/deviceSchemaDraft";
import {
  Button,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Separator,
} from "@/shared/components";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** Creates or overrides one user schema. @param props - System, existing schema to override, fixed identifier, read-only flag and completion callbacks. @returns The schema editor form. */
export function DeviceSchemaEditor({
  systemId,
  existing,
  fixedId,
  readOnly,
  onCancel,
  onSaved,
}: {
  systemId: string;
  existing?: DeviceSchema | undefined;
  fixedId?: string | undefined;
  readOnly: boolean;
  onCancel: () => void;
  onSaved: (schema: DeviceSchema) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveDeviceSchema(systemId);
  const [draft, setDraft] = useState<DeviceSchemaDraft>(() =>
    existing ? draftFromSchema(existing) : emptyDeviceSchemaDraft(),
  );
  const [idTouched, setIdTouched] = useState(
    Boolean(existing) || Boolean(fixedId),
  );
  const lockedId = fixedId ?? (existing ? existing.id : null);
  const derivedId = schemaSlug(draft.manufacturer, draft.model) || "new-schema";
  const schemaId = lockedId ?? (idTouched ? draft.id : derivedId);
  const patch = (next: Partial<DeviceSchemaDraft>) => {
    setDraft((current) => {
      const updated = { ...current, ...next };
      if (!lockedId && !idTouched)
        updated.id =
          schemaSlug(updated.manufacturer, updated.model) || "new-schema";
      return updated;
    });
  };
  const setMapping = (index: number, mapping: MappingDraft) => {
    patch({
      mappings: draft.mappings.map((entry, position) =>
        position === index ? mapping : entry,
      ),
    });
  };
  const disabled = readOnly || save.isPending;
  const canEditMappings = draft.kind !== "solar_module";
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(
          { schemaId, input: inputFromDraft(draft) },
          { onSuccess: onSaved },
        );
      }}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">
          {existing?.source === "system"
            ? t("deviceSchemas.actions.overrideTitle")
            : existing
              ? t("deviceSchemas.actions.editTitle")
              : t("deviceSchemas.actions.newTitle")}
        </h3>
      </header>
      <FieldGroup className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="schema-id">
            {t("deviceSchemas.detail.id")}
          </FieldLabel>
          <Input
            disabled={disabled || Boolean(lockedId)}
            id="schema-id"
            onChange={(event) => {
              setIdTouched(true);
              patch({ id: event.target.value });
            }}
            value={schemaId}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="schema-kind">
            {t("deviceSchemas.filters.kind")}
          </FieldLabel>
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            disabled={disabled || existing?.source === "system"}
            id="schema-kind"
            onChange={(event) => {
              patch({
                kind: event.target.value as DeviceSchemaDraft["kind"],
              });
            }}
            value={draft.kind}
          >
            {deviceSchemaKindSchema.options.map((kind) => (
              <option key={kind} value={kind}>
                {t(`deviceSchemas.kinds.${kind}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor="schema-manufacturer">
            {t("equipment.devices.manufacturer")}
          </FieldLabel>
          <Input
            disabled={disabled}
            id="schema-manufacturer"
            onChange={(event) => {
              patch({ manufacturer: event.target.value });
            }}
            value={draft.manufacturer}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="schema-model">
            {t("equipment.devices.model")}
          </FieldLabel>
          <Input
            disabled={disabled}
            id="schema-model"
            onChange={(event) => {
              patch({ model: event.target.value });
            }}
            value={draft.model}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="schema-aliases">
            {t("deviceSchemas.detail.modelAliases")}
          </FieldLabel>
          <Input
            disabled={disabled}
            id="schema-aliases"
            onChange={(event) => {
              patch({ modelAliases: event.target.value });
            }}
            placeholder={t("deviceSchemas.detail.aliasesPlaceholder")}
            value={draft.modelAliases}
          />
        </Field>
        {draft.kind === "inverter" || draft.kind === "solar_module" ? (
          <Field>
            <FieldLabel htmlFor="schema-catalog">
              {t("deviceSchemas.detail.catalogEntryId")}
            </FieldLabel>
            <Input
              disabled={disabled}
              id="schema-catalog"
              onChange={(event) => {
                patch({ catalogEntryId: event.target.value });
              }}
              value={draft.catalogEntryId}
            />
          </Field>
        ) : null}
      </FieldGroup>
      <Field>
        <FieldLabel htmlFor="schema-description">
          {t("deviceSchemas.detail.description")}
        </FieldLabel>
        <textarea
          className="min-h-16 rounded-md border border-input bg-background px-3 py-2 text-sm"
          disabled={disabled}
          id="schema-description"
          onChange={(event) => {
            patch({ description: event.target.value });
          }}
          value={draft.description}
        />
      </Field>
      <DeviceSchemaAttributeFields
        disabled={disabled}
        onChange={patch}
        value={draft}
      />
      <Separator />
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold">
            {t("deviceSchemas.detail.mappings", {
              count: draft.mappings.length,
            })}
          </h4>
          {canEditMappings ? (
            <Button
              disabled={disabled}
              onClick={() => {
                patch({ mappings: [...draft.mappings, emptyMappingDraft()] });
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              <PlusIcon data-icon="inline-start" />
              {t("deviceSchemas.mapping.add")}
            </Button>
          ) : null}
        </div>
        {canEditMappings ? (
          <>
            <FieldDescription>
              {t("deviceSchemas.mapping.hint")}
            </FieldDescription>
            <div className="flex flex-col gap-3">
              {draft.mappings.map((mapping, index) => (
                <MappingRowEditor
                  canRemove={draft.mappings.length > 1}
                  disabled={disabled}
                  index={index}
                  key={index}
                  onChange={(next) => {
                    setMapping(index, next);
                  }}
                  onRemove={() => {
                    patch({
                      mappings: draft.mappings.filter(
                        (_, position) => position !== index,
                      ),
                    });
                  }}
                  value={mapping}
                />
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("deviceSchemas.detail.noMappings")}
          </p>
        )}
      </section>
      {save.isError ? (
        <p className="text-sm text-destructive" role="alert">
          {t("deviceSchemas.errors.save")}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={disabled} type="submit">
          {save.isPending
            ? t("deviceSchemas.actions.saving")
            : t("deviceSchemas.actions.save")}
        </Button>
        <Button
          disabled={save.isPending}
          onClick={onCancel}
          type="button"
          variant="outline"
        >
          {t("deviceSchemas.actions.cancel")}
        </Button>
      </div>
    </form>
  );
}
