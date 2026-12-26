import type { MappingDraft } from "@/features/deviceSchemas/utils/deviceSchemaDraft";
import {
  deviceSchemaAggregationSchema,
  deviceSchemaDataTypeSchema,
  deviceSchemaTargetKindSchema,
} from "@/features/deviceSchemas/types/deviceSchema.types";
import { Button, Field, FieldLabel, Input } from "@/shared/components";
import { Trash2Icon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** Edits one channel mapping of a device schema. @param props - Position, draft, removal state and callbacks. @returns One mapping form row. */
export function MappingRowEditor({
  index,
  value,
  disabled,
  canRemove,
  onChange,
  onRemove,
}: {
  index: number;
  value: MappingDraft;
  disabled: boolean;
  canRemove: boolean;
  onChange: (value: MappingDraft) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const prefix = `mapping-${String(index)}`;
  const patch = (next: Partial<MappingDraft>) => {
    onChange({ ...value, ...next });
  };
  return (
    <article className="flex flex-col gap-3 rounded-md border bg-background p-3">
      <header className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-muted-foreground">
          {t("deviceSchemas.mapping.number", { number: index + 1 })}
        </h4>
        <Button
          aria-label={t("deviceSchemas.mapping.removeLabel", {
            number: index + 1,
          })}
          disabled={disabled || !canRemove}
          onClick={onRemove}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <Trash2Icon />
        </Button>
      </header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Field>
          <FieldLabel htmlFor={`${prefix}-source`}>
            {t("deviceSchemas.mapping.sourceKey")}
          </FieldLabel>
          <Input
            disabled={disabled}
            id={`${prefix}-source`}
            onChange={(event) => {
              patch({ sourceKey: event.target.value });
            }}
            placeholder="inv.{serial}.x.pac"
            value={value.sourceKey}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-target`}>
            {t("deviceSchemas.mapping.targetKey")}
          </FieldLabel>
          <Input
            disabled={disabled}
            id={`${prefix}-target`}
            onChange={(event) => {
              patch({ targetKey: event.target.value });
            }}
            placeholder="inv.{serial}.ac.power"
            value={value.targetKey}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-display`}>
            {t("deviceSchemas.mapping.displayName")}
          </FieldLabel>
          <Input
            disabled={disabled}
            id={`${prefix}-display`}
            onChange={(event) => {
              patch({ displayName: event.target.value });
            }}
            value={value.displayName}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-type`}>
            {t("deviceSchemas.mapping.dataType")}
          </FieldLabel>
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            disabled={disabled}
            id={`${prefix}-type`}
            onChange={(event) => {
              patch({
                dataType: event.target.value as MappingDraft["dataType"],
              });
            }}
            value={value.dataType}
          >
            {deviceSchemaDataTypeSchema.options.map((option) => (
              <option key={option} value={option}>
                {t(`deviceSchemas.dataTypes.${option}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-unit`}>
            {t("deviceSchemas.mapping.unit")}
          </FieldLabel>
          <Input
            disabled={disabled}
            id={`${prefix}-unit`}
            onChange={(event) => {
              patch({ unit: event.target.value });
            }}
            value={value.unit}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-scale`}>
            {t("deviceSchemas.mapping.scale")}
          </FieldLabel>
          <Input
            disabled={disabled}
            id={`${prefix}-scale`}
            max={9}
            min={0}
            onChange={(event) => {
              patch({ scale: event.target.value });
            }}
            type="number"
            value={value.scale}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-aggregation`}>
            {t("deviceSchemas.mapping.aggregation")}
          </FieldLabel>
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            disabled={disabled}
            id={`${prefix}-aggregation`}
            onChange={(event) => {
              patch({
                aggregation: event.target.value as MappingDraft["aggregation"],
              });
            }}
            value={value.aggregation}
          >
            {deviceSchemaAggregationSchema.options.map((option) => (
              <option key={option} value={option}>
                {t(`deviceSchemas.aggregations.${option}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-target-kind`}>
            {t("deviceSchemas.mapping.targetKind")}
          </FieldLabel>
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            disabled={disabled}
            id={`${prefix}-target-kind`}
            onChange={(event) => {
              patch({
                targetKind: event.target.value as MappingDraft["targetKind"],
              });
            }}
            value={value.targetKind}
          >
            {deviceSchemaTargetKindSchema.options.map((option) => (
              <option key={option} value={option}>
                {t(`deviceSchemas.targetKinds.${option}`)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {value.unit === "code" ? (
        <Field>
          <FieldLabel htmlFor={`${prefix}-labels`}>
            {t("deviceSchemas.mapping.statusLabels")}
          </FieldLabel>
          <textarea
            className="min-h-20 rounded-md border border-input bg-background px-3 py-2 font-mono text-xs"
            disabled={disabled}
            id={`${prefix}-labels`}
            onChange={(event) => {
              patch({ statusLabelsText: event.target.value });
            }}
            placeholder={t("deviceSchemas.mapping.statusLabelsPlaceholder")}
            value={value.statusLabelsText}
          />
        </Field>
      ) : null}
    </article>
  );
}
