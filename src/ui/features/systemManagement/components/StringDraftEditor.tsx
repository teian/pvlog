/* eslint-disable max-lines-per-function -- the string card keeps basic and disclosure-controlled advanced fields in one accessible form unit */
import type { SystemStringDraft } from "@/features/systemManagement/types/systemManagement.types";
import { ModuleCatalogField } from "@/features/systemManagement/components/ModuleCatalogField";
import { ORIENTATIONS } from "@/features/systemManagement/utils/orientations";
import {
  Button,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  Separator,
} from "@/shared/components";
import { formatCapacity } from "@/shared/lib/format";
import { ChevronDownIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

const optionalNumber = (value: string): number | null =>
  value.trim() === "" ? null : Number(value);

/** Edits one PV string over an optional tracker with independently optional module data. @param props - String identity, draft, tracker numbers, removal state and change callbacks. @returns Sectioned string editor card. */
export function StringDraftEditor({
  id,
  value,
  trackers,
  canRemove,
  onChange,
  onRemove,
}: {
  id: string;
  value: SystemStringDraft;
  trackers: number[];
  canRemove: boolean;
  onChange: (value: SystemStringDraft) => void;
  onRemove: () => void;
}) {
  const { i18n, t } = useTranslation();
  const [advanced, setAdvanced] = useState(false);
  const kwp =
    value.panelCount !== null && value.modulePeakPowerWatts !== null
      ? (value.panelCount * value.modulePeakPowerWatts) / 1000
      : null;
  const patch = (next: Partial<SystemStringDraft>) => {
    onChange({ ...value, ...next });
  };
  return (
    <article className="flex flex-col gap-4 rounded-md border bg-card p-4 shadow-xs">
      <header className="flex items-center gap-3">
        <Input
          aria-label={t("systemManagement.wizard.stringName")}
          className="h-8 flex-1 font-semibold"
          onChange={(event) => {
            patch({ name: event.target.value });
          }}
          value={value.name}
        />
        <span
          className="font-mono text-sm font-semibold text-brand-foreground"
          data-testid="string-capacity"
        >
          {kwp === null
            ? t("systemManagement.wizard.capacityUnknown")
            : formatCapacity(kwp * 1000, i18n.language)}
        </span>
        <Button
          aria-label={t("systemManagement.actions.deleteString", {
            name: value.name,
          })}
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
          <FieldLabel htmlFor={`${id}-tracker`}>
            {t("systemManagement.wizard.tracker")}
          </FieldLabel>
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            id={`${id}-tracker`}
            onChange={(event) => {
              patch({
                tracker:
                  event.target.value === "" ? null : Number(event.target.value),
              });
            }}
            value={value.tracker ?? ""}
          >
            <option value="">{t("systemManagement.wizard.noTracker")}</option>
            {trackers.map((number) => (
              <option key={number} value={number}>
                {t("discovery.trackerLabel", { number })}
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-manufacturer`}>
            {t("systemManagement.wizard.moduleManufacturer")}
          </FieldLabel>
          <Input
            id={`${id}-manufacturer`}
            onChange={(event) => {
              patch({ panelManufacturer: event.target.value });
            }}
            value={value.panelManufacturer}
          />
        </Field>
      </FieldGroup>
      <ModuleCatalogField
        id={`${id}-module`}
        onSelect={(entry, manual) => {
          patch(
            entry
              ? {
                  panelManufacturer: entry.manufacturer,
                  panelModel: entry.model,
                  modulePeakPowerWatts: entry.specification.peakPowerWatts,
                  moduleSpecificationSnapshot: {
                    manufacturer: entry.manufacturer,
                    model: entry.model,
                    specification: entry.specification,
                    template: {
                      entryId: entry.id,
                      revision: entry.revision,
                      valueProvenance: "catalog_copied",
                    },
                  },
                }
              : { panelModel: manual, moduleSpecificationSnapshot: null },
          );
        }}
        value={[value.panelManufacturer, value.panelModel]
          .filter(Boolean)
          .join(" ")}
      />
      <FieldGroup className="grid gap-3 sm:grid-cols-4">
        <Field>
          <FieldLabel htmlFor={`${id}-count`}>
            {t("systemManagement.wizard.moduleCount")}
          </FieldLabel>
          <Input
            id={`${id}-count`}
            min={1}
            onChange={(event) => {
              patch({ panelCount: optionalNumber(event.target.value) });
            }}
            placeholder={t("systemManagement.wizard.missing")}
            type="number"
            value={value.panelCount ?? ""}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-wp`}>
            {t("systemManagement.wizard.modulePower")}
          </FieldLabel>
          <Input
            id={`${id}-wp`}
            min={1}
            onChange={(event) => {
              patch({
                modulePeakPowerWatts: optionalNumber(event.target.value),
              });
            }}
            placeholder={t("systemManagement.wizard.missing")}
            type="number"
            value={value.modulePeakPowerWatts ?? ""}
          />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor={`${id}-orientation`}>
            {t("systemManagement.wizard.orientation")}
          </FieldLabel>
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            id={`${id}-orientation`}
            onChange={(event) => {
              patch({
                orientationDegrees:
                  event.target.value === "" ? null : Number(event.target.value),
              });
            }}
            value={value.orientationDegrees ?? ""}
          >
            <option value="">{t("systemManagement.wizard.missing")}</option>
            {ORIENTATIONS.map(([degrees, key]) => (
              <option key={key} value={degrees}>
                {t(`systemManagement.orientation.${key}`)}
              </option>
            ))}
          </select>
        </Field>
      </FieldGroup>
      <Button
        className="self-start"
        onClick={() => {
          setAdvanced((current) => !current);
        }}
        size="sm"
        type="button"
        variant="ghost"
      >
        <ChevronDownIcon
          className={advanced ? "rotate-180" : undefined}
          data-icon="inline-start"
        />
        {t("systemManagement.wizard.advanced")}
      </Button>
      {advanced ? (
        <div className="flex flex-col gap-4">
          <Separator />
          <FieldGroup className="grid gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor={`${id}-azimuth`}>
                {t("systemManagement.wizard.azimuth")}
              </FieldLabel>
              <Input
                id={`${id}-azimuth`}
                max={359}
                min={0}
                onChange={(event) => {
                  patch({
                    orientationDegrees: optionalNumber(event.target.value),
                  });
                }}
                type="number"
                value={value.orientationDegrees ?? ""}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-tilt`}>
                {t("systemManagement.wizard.tilt")}
              </FieldLabel>
              <Input
                id={`${id}-tilt`}
                max={90}
                min={0}
                onChange={(event) => {
                  patch({ tiltDegrees: optionalNumber(event.target.value) });
                }}
                type="number"
                value={value.tiltDegrees ?? ""}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-temp`}>
                {t("systemManagement.wizard.temperatureCoefficient")}
              </FieldLabel>
              <Input
                id={`${id}-temp`}
                onChange={(event) => {
                  patch({
                    temperatureCoefficient: optionalNumber(event.target.value),
                  });
                }}
                step="0.01"
                type="number"
                value={value.temperatureCoefficient ?? ""}
              />
            </Field>
          </FieldGroup>
          <FieldGroup className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${id}-effective-from`}>
                {t("systemManagement.wizard.effectiveFrom")}
              </FieldLabel>
              <Input
                id={`${id}-effective-from`}
                onChange={(event) => {
                  const from = Date.parse(`${event.target.value}T00:00:00Z`);
                  if (Number.isFinite(from)) patch({ effectiveFrom: from });
                }}
                type="date"
                value={new Date(value.effectiveFrom).toISOString().slice(0, 10)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-effective-to`}>
                {t("systemManagement.wizard.effectiveTo")}
              </FieldLabel>
              <Input
                id={`${id}-effective-to`}
                onChange={(event) => {
                  patch({
                    effectiveTo:
                      event.target.value === ""
                        ? null
                        : Date.parse(`${event.target.value}T00:00:00Z`),
                  });
                }}
                type="date"
                value={
                  value.effectiveTo === null
                    ? ""
                    : new Date(value.effectiveTo).toISOString().slice(0, 10)
                }
              />
            </Field>
          </FieldGroup>
          <Button
            onClick={() => {
              patch({
                shading: [
                  ...value.shading,
                  {
                    id: crypto.randomUUID(),
                    from: "07:00",
                    to: "09:00",
                    label: "",
                    degree: 30,
                  },
                ],
              });
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <PlusIcon data-icon="inline-start" />
            {t("systemManagement.wizard.addShading")}
          </Button>
          {value.shading.map((shade) => (
            <div
              className="grid gap-2 rounded-md bg-muted/40 p-3 sm:grid-cols-[1fr_1fr_2fr_1fr_auto]"
              key={shade.id}
            >
              {(["from", "to", "label", "degree"] as const).map((field) => (
                <Input
                  aria-label={t(`systemManagement.wizard.shading.${field}`)}
                  key={field}
                  onChange={(event) => {
                    patch({
                      shading: value.shading.map((item) =>
                        item.id === shade.id
                          ? {
                              ...item,
                              [field]:
                                field === "degree"
                                  ? Number(event.target.value)
                                  : event.target.value,
                            }
                          : item,
                      ),
                    });
                  }}
                  type={
                    field === "degree"
                      ? "number"
                      : field === "label"
                        ? "text"
                        : "time"
                  }
                  value={shade[field]}
                />
              ))}
              <Button
                aria-label={t("systemManagement.actions.deleteShading")}
                onClick={() => {
                  patch({
                    shading: value.shading.filter(
                      (item) => item.id !== shade.id,
                    ),
                  });
                }}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <Trash2Icon />
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}
