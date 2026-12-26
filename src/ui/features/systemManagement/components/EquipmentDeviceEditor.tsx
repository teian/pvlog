import type { SystemEquipmentDraft } from "@/features/systemManagement/types/systemManagement.types";
import {
  Button,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
} from "@/shared/components";
import { Trash2Icon } from "lucide-react";
import { useTranslation } from "react-i18next";

const optionalNumber = (value: string): number | null =>
  value.trim() === "" ? null : Number(value);

/** Edits one meter, battery or sensor device of the system with its identity and kind-specific attributes. @param props - Position, draft, removal state and change callbacks. @returns Device card with role or capacity field. */
export function EquipmentDeviceEditor({
  index,
  value,
  canRemove,
  onChange,
  onRemove,
}: {
  index: number;
  value: SystemEquipmentDraft;
  canRemove: boolean;
  onChange: (value: SystemEquipmentDraft) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const prefix = `equipment-${String(index)}`;
  const patch = (next: Partial<SystemEquipmentDraft>) => {
    onChange({ ...value, ...next });
  };
  return (
    <article className="flex flex-col gap-4 rounded-lg border bg-card p-4 shadow-xs">
      <header className="flex items-center gap-3">
        <select
          aria-label={t("equipment.devices.kind")}
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          id={`${prefix}-kind`}
          onChange={(event) => {
            const kind = event.target.value as SystemEquipmentDraft["kind"];
            patch({
              kind,
              meterRole: kind === "meter" ? "grid" : "",
              capacityWh: kind === "battery" ? value.capacityWh : null,
            });
          }}
          value={value.kind}
        >
          <option value="meter">{t("equipment.kinds.meter")}</option>
          <option value="battery">{t("equipment.kinds.battery")}</option>
          <option value="sensor">{t("equipment.kinds.sensor")}</option>
        </select>
        <h3 className="flex-1 text-sm font-bold">
          {t("equipment.devices.number", { number: index + 1 })}
        </h3>
        <Button
          aria-label={t("equipment.devices.delete", { number: index + 1 })}
          disabled={!canRemove}
          onClick={onRemove}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <Trash2Icon />
        </Button>
      </header>
      <FieldGroup className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${prefix}-name`}>
            {t("equipment.devices.name")}
          </FieldLabel>
          <Input
            id={`${prefix}-name`}
            onChange={(event) => {
              patch({ name: event.target.value });
            }}
            value={value.name}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-serial`}>
            {t("equipment.devices.serial")}
          </FieldLabel>
          <Input
            id={`${prefix}-serial`}
            onChange={(event) => {
              patch({ serialReference: event.target.value });
            }}
            value={value.serialReference}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-manufacturer`}>
            {t("equipment.devices.manufacturer")}
          </FieldLabel>
          <Input
            id={`${prefix}-manufacturer`}
            onChange={(event) => {
              patch({ manufacturer: event.target.value });
            }}
            value={value.manufacturer}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${prefix}-model`}>
            {t("equipment.devices.model")}
          </FieldLabel>
          <Input
            id={`${prefix}-model`}
            onChange={(event) => {
              patch({ model: event.target.value });
            }}
            value={value.model}
          />
        </Field>
        {value.kind === "meter" ? (
          <Field>
            <FieldLabel htmlFor={`${prefix}-role`}>
              {t("equipment.devices.meterRole")}
            </FieldLabel>
            <select
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              id={`${prefix}-role`}
              onChange={(event) => {
                patch({
                  meterRole: event.target
                    .value as SystemEquipmentDraft["meterRole"],
                });
              }}
              value={value.meterRole}
            >
              <option value="">{t("systemManagement.wizard.missing")}</option>
              <option value="grid">{t("equipment.roles.grid")}</option>
              <option value="consumption">
                {t("equipment.roles.consumption")}
              </option>
              <option value="production">
                {t("equipment.roles.production")}
              </option>
              <option value="submeter">{t("equipment.roles.submeter")}</option>
            </select>
          </Field>
        ) : null}
        {value.kind === "battery" ? (
          <Field>
            <FieldLabel htmlFor={`${prefix}-capacity`}>
              {t("equipment.devices.capacityWh")}
            </FieldLabel>
            <Input
              id={`${prefix}-capacity`}
              min={0}
              onChange={(event) => {
                patch({ capacityWh: optionalNumber(event.target.value) });
              }}
              placeholder={t("systemManagement.wizard.missing")}
              type="number"
              value={value.capacityWh ?? ""}
            />
          </Field>
        ) : null}
      </FieldGroup>
      {value.kind === "battery" && value.capacityWh === null ? (
        <FieldDescription>
          {t("equipment.devices.capacityMissing")}
        </FieldDescription>
      ) : null}
    </article>
  );
}
