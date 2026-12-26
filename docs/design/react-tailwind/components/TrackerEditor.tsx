import { Button, Field, FieldLabel, Input } from "@/shared/components";
import { Trash2Icon } from "lucide-react";
import type { TrackerConfig } from "../types";
import { stringConfigSummary } from "../utils/stringConfig";
import { StringConfigEditor } from "./StringConfigEditor";

/** One MPPT input with its optional string configuration. */
export function TrackerEditor({
  idPrefix,
  tracker,
  onChange,
  onRemove,
  disabled = false,
}: {
  idPrefix: string;
  tracker: TrackerConfig;
  onChange: (next: TrackerConfig) => void;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const summary = stringConfigSummary(tracker.stringConfig);
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-border p-3">
      <div className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-end gap-2">
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-number`}>MPPT-Nr.</FieldLabel>
          <Input
            disabled={disabled}
            id={`${idPrefix}-number`}
            max={255}
            min={1}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isInteger(next)) onChange({ ...tracker, number: next });
            }}
            type="number"
            value={tracker.number}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-string`}>
            String (optional)
          </FieldLabel>
          <Input
            disabled={disabled}
            id={`${idPrefix}-string`}
            onChange={(event) => {
              onChange({ ...tracker, stringName: event.target.value });
            }}
            placeholder="z. B. Dach Ost"
            value={tracker.stringName}
          />
        </Field>
        <Button
          aria-label={`MPPT ${tracker.number} entfernen`}
          disabled={disabled}
          onClick={onRemove}
          size="icon"
          type="button"
          variant="ghost"
        >
          <Trash2Icon />
        </Button>
      </div>
      <span className="text-xs text-muted-foreground">
        {summary || "Stringkonfiguration nicht hinterlegt (optional)"}
      </span>
      <StringConfigEditor
        disabled={disabled}
        id={idPrefix}
        onChange={(next) => {
          onChange({ ...tracker, stringConfig: next });
        }}
        value={tracker.stringConfig}
      />
    </div>
  );
}
