import { Button } from "@/shared/components";
import { PlusIcon } from "lucide-react";
import type { DeviceConfig, DeviceKind } from "../types";
import { emptyDevice } from "../utils/stringConfig";
import { DeviceCard } from "./DeviceCard";

function newDeviceId(kind: DeviceKind): string {
  const suffix =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : String(Date.now());
  return `${kind}-${suffix}`;
}

/** Shared equipment editor for setup and settings; supports inverters, meters and batteries. */
export function EquipmentEditor({
  devices,
  onChange,
  readOnly = false,
  allowAddDevices = true,
  allowRemoveDevices = true,
}: {
  devices: DeviceConfig[];
  onChange: (devices: DeviceConfig[]) => void;
  readOnly?: boolean;
  allowAddDevices?: boolean;
  allowRemoveDevices?: boolean;
}) {
  const updateDevice = (index: number, next: DeviceConfig) => {
    onChange(
      devices.map((device, position) => (position === index ? next : device)),
    );
  };
  const addDevice = (kind: DeviceKind) => {
    onChange([
      ...devices,
      emptyDevice(kind, devices.length, newDeviceId(kind)),
    ]);
  };

  return (
    <div className="flex flex-col gap-3">
      {devices.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Noch keine Anlagenkomponenten erfasst.
        </p>
      ) : (
        <div
          className={
            devices.length > 1 ? "grid gap-3 xl:grid-cols-2" : "grid gap-3"
          }
        >
          {devices.map((device, index) => (
            <DeviceCard
              allowRemove={allowRemoveDevices}
              device={device}
              idPrefix={`${device.id}`}
              key={device.id}
              onChange={(next) => {
                updateDevice(index, next);
              }}
              onRemove={() => {
                onChange(
                  devices.filter((_, position) => position !== index),
                );
              }}
              readOnly={readOnly}
            />
          ))}
        </div>
      )}
      {allowAddDevices && !readOnly ? (
        <div className="flex flex-wrap gap-2">
          <Button
            className="border-dashed"
            onClick={() => {
              addDevice("inverter");
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <PlusIcon data-icon="inline-start" />
            Wechselrichter hinzufügen
          </Button>
          <Button
            className="border-dashed"
            onClick={() => {
              addDevice("meter");
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <PlusIcon data-icon="inline-start" />
            Meter hinzufügen
          </Button>
          <Button
            className="border-dashed"
            onClick={() => {
              addDevice("battery");
            }}
            size="sm"
            type="button"
            variant="outline"
          >
            <PlusIcon data-icon="inline-start" />
            Batterie hinzufügen
          </Button>
        </div>
      ) : null}
    </div>
  );
}
