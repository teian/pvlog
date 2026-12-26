import type { DeviceSchemaDraft } from "@/features/deviceSchemas/utils/deviceSchemaDraft";
import { Field, FieldGroup, FieldLabel, Input } from "@/shared/components";
import { useTranslation } from "react-i18next";

/** Edits the kind-specific technical defaults of a schema draft. @param props - Draft, disabled state and change callback. @returns The attribute fields for the draft kind. */
export function DeviceSchemaAttributeFields({
  value,
  disabled,
  onChange,
}: {
  value: DeviceSchemaDraft;
  disabled: boolean;
  onChange: (next: Partial<DeviceSchemaDraft>) => void;
}) {
  const { t } = useTranslation();
  const numberField = (
    key:
      | "ratedPowerWatts"
      | "phaseCount"
      | "mpptCount"
      | "capacityWh"
      | "nominalVoltageMillivolts"
      | "efficiencyBasisPoints",
    min = 1,
    max?: number,
  ) => (
    <Field key={key}>
      <FieldLabel htmlFor={`schema-${key}`}>
        {t(`deviceSchemas.attributes.${key}`)}
      </FieldLabel>
      <Input
        disabled={disabled}
        id={`schema-${key}`}
        max={max}
        min={min}
        onChange={(event) => {
          onChange({ [key]: event.target.value });
        }}
        placeholder={t("systemManagement.wizard.missing")}
        type="number"
        value={value[key]}
      />
    </Field>
  );
  return (
    <FieldGroup className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {value.kind === "inverter" ? (
        <>
          {numberField("ratedPowerWatts")}
          {numberField("phaseCount", 1, 3)}
          {numberField("mpptCount", 1, 255)}
        </>
      ) : null}
      {value.kind === "meter" ? (
        <>
          {numberField("phaseCount", 1, 3)}
          <Field>
            <FieldLabel htmlFor="schema-meter-role">
              {t("deviceSchemas.attributes.meterRole")}
            </FieldLabel>
            <select
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              disabled={disabled}
              id="schema-meter-role"
              onChange={(event) => {
                onChange({ meterRole: event.target.value });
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
        </>
      ) : null}
      {value.kind === "battery" ? (
        <>
          {numberField("capacityWh")}
          {numberField("nominalVoltageMillivolts")}
        </>
      ) : null}
      {value.kind === "solar_module" ? (
        <>
          {numberField("ratedPowerWatts")}
          {numberField("efficiencyBasisPoints", 1, 10_000)}
        </>
      ) : null}
    </FieldGroup>
  );
}
