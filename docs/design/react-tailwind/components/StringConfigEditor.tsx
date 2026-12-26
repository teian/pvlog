import {
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
} from "@/shared/components";
import { cn } from "@/shared/lib/utils";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import type { ShadingEntry, StringConfig } from "../types";
import {
  ORIENTATION_OPTIONS,
  emptyShadingEntry,
  emptyStringConfig,
  hasStringConfig,
  stringConfigSummary,
} from "../utils/stringConfig";
import { FieldGrid } from "./FieldGrid";
import { SelectInput } from "./SelectInput";

export interface StringConfigEditorProps {
  id: string;
  value: StringConfig | null;
  onChange: (next: StringConfig) => void;
  disabled?: boolean;
}

function numberInputValue(value: number | ""): string {
  return value === "" ? "" : String(value);
}

function parseNumberInput(raw: string): number | "" {
  if (raw.trim() === "") return "";
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : "";
}

/** Optional module, orientation, tilt and shading editor shared by setup and settings. */
export function StringConfigEditor({
  id,
  value,
  onChange,
  disabled = false,
}: StringConfigEditorProps) {
  const [open, setOpen] = useState(false);
  const config = value ?? emptyStringConfig();
  const configured = hasStringConfig(config);
  const summary = stringConfigSummary(config);

  const patch = (next: Partial<StringConfig>) => {
    onChange({ ...config, ...next });
  };
  const patchShading = (
    entryId: string,
    next: Partial<ShadingEntry>,
  ) => {
    patch({
      shading: config.shading.map((entry) =>
        entry.id === entryId ? { ...entry, ...next } : entry,
      ),
    });
  };

  return (
    <details
      className="mt-1 border-t border-dashed border-border pt-2"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
      open={open}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <span>Stringkonfiguration (optional)</span>
        <Badge variant={configured ? "success" : "warning"}>
          {configured ? "Konfiguriert" : "Nicht hinterlegt"}
        </Badge>
      </summary>
      <div className="mt-2 flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          {summary || "Stringkonfiguration nicht hinterlegt (optional)"}
        </p>
        <FieldGrid columns={3}>
          <Field>
            <FieldLabel htmlFor={`${id}-manufacturer`}>
              Modulhersteller
            </FieldLabel>
            <Input
              disabled={disabled}
              id={`${id}-manufacturer`}
              onChange={(event) => {
                patch({ moduleManufacturer: event.target.value });
              }}
              placeholder="z. B. Trina Solar"
              value={config.moduleManufacturer}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-model`}>Modulmodell</FieldLabel>
            <Input
              disabled={disabled}
              id={`${id}-model`}
              onChange={(event) => {
                patch({ moduleModel: event.target.value });
              }}
              placeholder="z. B. Vertex S+"
              value={config.moduleModel}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-count`}>Anzahl Module</FieldLabel>
            <Input
              disabled={disabled}
              id={`${id}-count`}
              min={1}
              onChange={(event) => {
                patch({ panelCount: parseNumberInput(event.target.value) });
              }}
              placeholder="optional"
              type="number"
              value={numberInputValue(config.panelCount)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-power`}>Modulleistung (W)</FieldLabel>
            <Input
              disabled={disabled}
              id={`${id}-power`}
              min={1}
              onChange={(event) => {
                patch({
                  modulePeakPowerWatts: parseNumberInput(event.target.value),
                });
              }}
              placeholder="optional"
              type="number"
              value={numberInputValue(config.modulePeakPowerWatts)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-orientation`}>Ausrichtung</FieldLabel>
            <SelectInput
              disabled={disabled}
              id={`${id}-orientation`}
              onChange={(event) => {
                patch({
                  orientationDegrees: parseNumberInput(event.target.value),
                });
              }}
              value={
                config.orientationDegrees === ""
                  ? ""
                  : String(config.orientationDegrees)
              }
            >
              <option value="">Nicht angegeben</option>
              {ORIENTATION_OPTIONS.map(([degrees, label]) => (
                <option key={degrees} value={degrees}>
                  {label}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-tilt`}>Neigung (°)</FieldLabel>
            <Input
              disabled={disabled}
              id={`${id}-tilt`}
              max={90}
              min={0}
              onChange={(event) => {
                patch({ tiltDegrees: parseNumberInput(event.target.value) });
              }}
              placeholder="0–90"
              type="number"
              value={numberInputValue(config.tiltDegrees)}
            />
          </Field>
        </FieldGrid>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-xs text-foreground">
              Verschattung (optional)
            </strong>
            <Button
              disabled={disabled}
              onClick={() => {
                patch({ shading: [...config.shading, emptyShadingEntry()] });
              }}
              size="xs"
              type="button"
              variant="outline"
            >
              <PlusIcon data-icon="inline-start" />
              Verschattung hinzufügen
            </Button>
          </div>
          {config.shading.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Keine Verschattung hinterlegt.
            </p>
          ) : (
            config.shading.map((entry) => (
              <div
                className={cn(
                  "grid grid-cols-2 items-end gap-2 md:grid-cols-[minmax(7rem,1.4fr)_repeat(3,minmax(0,1fr))_auto]",
                )}
                key={entry.id}
              >
                <Field>
                  <FieldLabel htmlFor={`${id}-${entry.id}-label`}>
                    Bezeichnung
                  </FieldLabel>
                  <Input
                    disabled={disabled}
                    id={`${id}-${entry.id}-label`}
                    onChange={(event) => {
                      patchShading(entry.id, { label: event.target.value });
                    }}
                    placeholder="z. B. Kamin"
                    value={entry.label}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${id}-${entry.id}-from`}>Von</FieldLabel>
                  <Input
                    disabled={disabled}
                    id={`${id}-${entry.id}-from`}
                    onChange={(event) => {
                      patchShading(entry.id, { from: event.target.value });
                    }}
                    type="time"
                    value={entry.from}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${id}-${entry.id}-to`}>Bis</FieldLabel>
                  <Input
                    disabled={disabled}
                    id={`${id}-${entry.id}-to`}
                    onChange={(event) => {
                      patchShading(entry.id, { to: event.target.value });
                    }}
                    type="time"
                    value={entry.to}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${id}-${entry.id}-loss`}>
                    Verlust (%)
                  </FieldLabel>
                  <Input
                    disabled={disabled}
                    id={`${id}-${entry.id}-loss`}
                    max={100}
                    min={0}
                    onChange={(event) => {
                      patchShading(entry.id, {
                        lossPercent: parseNumberInput(event.target.value),
                      });
                    }}
                    placeholder="0–100"
                    type="number"
                    value={numberInputValue(entry.lossPercent)}
                  />
                </Field>
                <Button
                  aria-label="Verschattung entfernen"
                  disabled={disabled}
                  onClick={() => {
                    patch({
                      shading: config.shading.filter(
                        (item) => item.id !== entry.id,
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
            ))
          )}
        </div>
      </div>
    </details>
  );
}
