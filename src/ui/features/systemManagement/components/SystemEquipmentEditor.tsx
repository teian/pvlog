import { SystemEquipmentForm } from "@/features/systemManagement/components/SystemEquipmentForm";
import {
  useEquipment,
  useInverters,
  useSaveEquipment,
  useSaveInverters,
} from "@/features/systemManagement/hooks/useSystemManagement";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Skeleton,
} from "@/shared/components";
import { useTranslation } from "react-i18next";

/** Loads a system's inverters, meters, batteries and sensors and shows their editor. @param props - The system and whether its equipment may only be viewed. @returns The equipment section of the system settings. */
export function SystemEquipmentEditor({
  systemId,
  readOnly,
  onSaved,
  detailed = false,
}: {
  systemId: string;
  readOnly: boolean;
  onSaved?: () => void;
  detailed?: boolean;
}) {
  const { t } = useTranslation();
  const inverters = useInverters(systemId);
  const equipment = useEquipment(systemId);
  const saveInverters = useSaveInverters(systemId);
  const saveEquipment = useSaveEquipment(systemId);
  if (inverters.isPending || equipment.isPending)
    return <Skeleton className="h-64 w-full" />;
  if (inverters.isError || equipment.isError)
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("equipment.errors.loadTitle")}</AlertTitle>
        <AlertDescription>
          {t("equipment.errors.loadDescription")}
        </AlertDescription>
      </Alert>
    );
  return (
    // Remounting on new server data rebuilds the draft with the stored
    // identifiers, so a second save updates instead of creating again.
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted-foreground">
        {[
          t("reporting.systems.inverters", { count: inverters.data.length }),
          t("reporting.systems.trackers", {
            count: inverters.data.flatMap((device) => device.trackers).length,
          }),
          t("reporting.systems.strings", {
            count: inverters.data.flatMap((device) => device.strings).length,
          }),
        ].join(" · ")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("tabsDesign.assignmentDescription")}
      </p>
      <SystemEquipmentForm
        detailedEntry={detailed}
        equipment={equipment.data}
        inverters={inverters.data}
        key={`${String(inverters.dataUpdatedAt)}-${String(equipment.dataUpdatedAt)}`}
        onSave={(drafts, devices) => {
          void Promise.allSettled([
            saveInverters.mutateAsync({ drafts, current: inverters.data }),
            saveEquipment.mutateAsync({
              drafts: devices,
              current: equipment.data,
            }),
          ]).then((results) => {
            if (results.every((result) => result.status === "fulfilled"))
              onSaved?.();
          });
        }}
        readOnly={readOnly}
        save={{
          pending: saveInverters.isPending || saveEquipment.isPending,
          failed: saveInverters.isError || saveEquipment.isError,
          succeeded: saveInverters.isSuccess && saveEquipment.isSuccess,
        }}
      />
    </div>
  );
}
