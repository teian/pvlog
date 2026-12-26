import {
  Badge,
  Button,
  Card,
  Field,
  FieldLabel,
  Input,
} from "@/shared/components";
import { PlusIcon, Trash2Icon } from "lucide-react";
import type { DeviceConfig, MeterRole, TrackerConfig } from "../types";
import {
  DEVICE_KIND_LABELS,
  METER_ROLE_LABELS,
  emptyTracker,
  hasStringConfig,
} from "../utils/stringConfig";
import { FieldGrid } from "./FieldGrid";
import { SelectInput } from "./SelectInput";
import { TrackerEditor } from "./TrackerEditor";

function parseNumberInput(raw: string): number | "" {
  if (raw.trim() === "") return "";
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : "";
}

function nextTrackerNumber(trackers: TrackerConfig[]): number {
  const used = new Set(trackers.map((tracker) => tracker.number));
  let number = 1;
  while (used.has(number) && number < 255) number += 1;
  return number;
}

/** Device card for one inverter, meter, battery or sensor draft. */
export function DeviceCard({
  idPrefix,
  device,
  onChange,
  onRemove,
  allowRemove,
  readOnly = false,
}: {
  idPrefix: string;
  device: DeviceConfig;
  onChange: (next: DeviceConfig) => void;
  onRemove: () => void;
  allowRemove: boolean;
  readOnly?: boolean;
}) {
  const patch = (next: Partial<DeviceConfig>) => {
    onChange({ ...device, ...next });
  };
  const configuredStrings = device.trackers.filter((tracker) =>
    hasStringConfig(tracker.stringConfig),
  ).length;

  return (
    <Card className="min-w-0 gap-0 overflow-hidden py-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-sm font-semibold text-foreground">
              {device.name || DEVICE_KIND_LABELS[device.kind]}
            </strong>
            <Badge variant="outline">{DEVICE_KIND_LABELS[device.kind]}</Badge>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {device.serial ? `Seriennummer ${device.serial}` : "Seriennummer offen"}
            {device.kind === "inverter"
              ? ` · ${configuredStrings} von ${device.trackers.length} Strings konfiguriert`
              : ""}
          </p>
        </div>
        <Button
          aria-label={`${DEVICE_KIND_LABELS[device.kind]} entfernen`}
          disabled={readOnly || !allowRemove}
          onClick={onRemove}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <Trash2Icon />
        </Button>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <FieldGrid columns={3}>
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-name`}>Name</FieldLabel>
            <Input
              disabled={readOnly}
              id={`${idPrefix}-name`}
              onChange={(event) => {
                patch({ name: event.target.value });
              }}
              value={device.name}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-serial`}>Seriennummer</FieldLabel>
            <Input
              disabled={readOnly}
              id={`${idPrefix}-serial`}
              onChange={(event) => {
                patch({ serial: event.target.value });
              }}
              placeholder="Optional · aus Datenempfang erkennbar"
              value={device.serial}
            />
          </Field>
          {device.kind === "inverter" ? (
            <Field>
              <FieldLabel htmlFor={`${idPrefix}-capacity`}>
                PV-Leistung (kWp)
              </FieldLabel>
              <Input
                disabled={readOnly}
                id={`${idPrefix}-capacity`}
                min={0}
                onChange={(event) => {
                  patch({
                    capacityKw: parseNumberInput(event.target.value),
                  });
                }}
                placeholder="Optional"
                step="0.01"
                type="number"
                value={
                  device.capacityKw === "" ? "" : String(device.capacityKw)
                }
              />
            </Field>
          ) : null}
          {device.kind === "meter" ? (
            <Field>
              <FieldLabel htmlFor={`${idPrefix}-role`}>Rolle</FieldLabel>
              <SelectInput
                disabled={readOnly}
                id={`${idPrefix}-role`}
                onChange={(event) => {
                  patch({ meterRole: event.target.value as MeterRole | "" });
                }}
                value={device.meterRole}
              >
                <option value="">Nicht angegeben</option>
                {(Object.keys(METER_ROLE_LABELS) as MeterRole[]).map((role) => (
                  <option key={role} value={role}>
                    {METER_ROLE_LABELS[role]}
                  </option>
                ))}
              </SelectInput>
            </Field>
          ) : null}
          {device.kind === "battery" ? (
            <Field>
              <FieldLabel htmlFor={`${idPrefix}-battery-capacity`}>
                Kapazität (kWh)
              </FieldLabel>
              <Input
                disabled={readOnly}
                id={`${idPrefix}-battery-capacity`}
                min={0}
                onChange={(event) => {
                  patch({
                    capacityKwh: parseNumberInput(event.target.value),
                  });
                }}
                placeholder="Optional"
                step="0.1"
                type="number"
                value={
                  device.capacityKwh === ""
                    ? ""
                    : String(device.capacityKwh)
                }
              />
            </Field>
          ) : null}
        </FieldGrid>
        {device.kind === "inverter" ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              MPPT- und Stringzuordnung
            </h3>
            {device.trackers.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Noch keine MPPT-Eingänge erfasst.
              </p>
            ) : (
              device.trackers.map((tracker, trackerIndex) => (
                <TrackerEditor
                  disabled={readOnly}
                  idPrefix={`${idPrefix}-t${String(trackerIndex)}`}
                  key={`${device.id}-${String(trackerIndex)}`}
                  onChange={(next) => {
                    patch({
                      trackers: device.trackers.map((item, position) =>
                        position === trackerIndex ? next : item,
                      ),
                    });
                  }}
                  onRemove={() => {
                    patch({
                      trackers: device.trackers.filter(
                        (_, position) => position !== trackerIndex,
                      ),
                    });
                  }}
                  tracker={tracker}
                />
              ))
            )}
            <Button
              className="self-start border-dashed"
              disabled={readOnly}
              onClick={() => {
                patch({
                  trackers: [
                    ...device.trackers,
                    emptyTracker(nextTrackerNumber(device.trackers)),
                  ],
                });
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              <PlusIcon data-icon="inline-start" />
              MPPT hinzufügen
            </Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
