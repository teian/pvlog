/* eslint-disable max-lines-per-function -- one form owns both inverter and device drafts, validation and both entry modes */
import { EquipmentDeviceEditor } from "@/features/systemManagement/components/EquipmentDeviceEditor";
import { EquipmentQuickEntry } from "@/features/systemManagement/components/EquipmentQuickEntry";
import { InverterDraftEditor } from "@/features/systemManagement/components/InverterDraftEditor";
import type {
  ManagedEquipment,
  ManagedInverter,
  SystemEquipmentDraft,
  SystemInverterDraft,
} from "@/features/systemManagement/types/systemManagement.types";
import {
  emptyEquipment,
  emptyInverter,
  emptyString,
  equipmentDeviceDrafts,
  equipmentDrafts,
  equipmentIssue,
} from "@/features/systemManagement/utils/systemManagementDraft";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
} from "@/shared/components";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** State of the save request, owned by the caller so it survives a reload of the equipment. */
export interface EquipmentSaveState {
  pending: boolean;
  failed: boolean;
  succeeded: boolean;
}

/** Edits the inverters, strings, meters and batteries of a system. @param props - The stored equipment, whether it may only be viewed, the save state and the save callback. @returns Quick entry for a system without equipment, otherwise the detailed editor. */
export function SystemEquipmentForm({
  inverters,
  detailedEntry = false,
  equipment,
  readOnly,
  save,
  onSave,
}: {
  inverters: ManagedInverter[];
  detailedEntry?: boolean;
  equipment: ManagedEquipment[];
  readOnly: boolean;
  save: EquipmentSaveState;
  onSave: (
    inverters: SystemInverterDraft[],
    equipment: SystemEquipmentDraft[],
  ) => void;
}) {
  const { t } = useTranslation();
  const [drafts, setDrafts] = useState(() => equipmentDrafts(inverters));
  const [devices, setDevices] = useState(() =>
    equipmentDeviceDrafts(equipment),
  );
  const [detailed, setDetailed] = useState(
    detailedEntry || inverters.length > 0 || equipment.length > 0,
  );
  const issue = equipmentIssue(drafts, devices);
  const store = onSave;
  const hasEquipment = drafts.length > 0 || devices.length > 0;

  if (!detailed && !hasEquipment)
    return readOnly ? (
      <Alert>
        <AlertTitle>{t("equipment.empty.title")}</AlertTitle>
        <AlertDescription>{t("equipment.empty.description")}</AlertDescription>
      </Alert>
    ) : (
      <div className="flex flex-col gap-3">
        <EquipmentQuickEntry
          onDetailed={() => {
            setDrafts([emptyInverter()]);
            setDetailed(true);
          }}
          onSubmit={(quick) => {
            const inverter = emptyInverter();
            store(
              [
                {
                  ...inverter,
                  name: t("equipment.quick.inverterName"),
                  strings: [
                    {
                      ...emptyString(1),
                      name: t("equipment.quick.stringName"),
                      panelCount: 1,
                      modulePeakPowerWatts: quick.capacityWatts,
                      orientationDegrees: quick.orientationDegrees,
                      tiltDegrees: quick.tiltDegrees,
                    },
                  ],
                },
              ],
              [],
            );
          }}
          pending={save.pending}
        />
        {save.failed ? (
          <p className="text-sm text-destructive" role="alert">
            {t("equipment.errors.save")}
          </p>
        ) : null}
      </div>
    );

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (issue === null) store(drafts, devices);
      }}
    >
      <fieldset className="contents" disabled={readOnly}>
        {drafts.map((inverter, index) => (
          <InverterDraftEditor
            canRemove
            index={index}
            key={inverter.id ?? `new-${String(index)}`}
            onChange={(next) => {
              setDrafts(
                drafts.map((value, position) =>
                  position === index ? next : value,
                ),
              );
            }}
            onRemove={() => {
              setDrafts(drafts.filter((_, position) => position !== index));
            }}
            value={inverter}
          />
        ))}
        {devices.map((device, index) => (
          <EquipmentDeviceEditor
            canRemove
            index={index}
            key={device.id ?? `new-device-${String(index)}`}
            onChange={(next) => {
              setDevices(
                devices.map((value, position) =>
                  position === index ? next : value,
                ),
              );
            }}
            onRemove={() => {
              setDevices(devices.filter((_, position) => position !== index));
            }}
            value={device}
          />
        ))}
      </fieldset>
      {readOnly ? null : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              className="border-dashed"
              onClick={() => {
                setDrafts([...drafts, emptyInverter(drafts.length + 1)]);
                setDetailed(true);
              }}
              type="button"
              variant="outline"
            >
              <PlusIcon data-icon="inline-start" />
              {t("systemManagement.wizard.addInverter")}
            </Button>
            <Button
              className="border-dashed"
              onClick={() => {
                setDevices([...devices, emptyEquipment("meter")]);
                setDetailed(true);
              }}
              type="button"
              variant="outline"
            >
              <PlusIcon data-icon="inline-start" />
              {t("equipment.devices.add")}
            </Button>
          </div>
          {issue ? (
            <p className="text-sm text-destructive" role="alert">
              {t(`equipment.issues.${issue.kind}`, issue)}
            </p>
          ) : null}
          {save.failed ? (
            <p className="text-sm text-destructive" role="alert">
              {t("equipment.errors.save")}
            </p>
          ) : null}
          {save.succeeded ? (
            <p className="text-sm text-success" role="status">
              {t("equipment.saved")}
            </p>
          ) : null}
          <Button
            className="self-end"
            disabled={save.pending || issue !== null}
            type="submit"
          >
            {save.pending ? t("equipment.saving") : t("equipment.save")}
          </Button>
        </>
      )}
    </form>
  );
}
