import { DataStateBadge } from "@/entities/system/DataStateBadge";
import type { DataState } from "@/entities/system/system.types";
import { Badge } from "@/shared/components";
import { useTranslation } from "react-i18next";

/**
 * Shows the status of a system: whether an active one receives readings, or
 * that it is archived and none are expected.
 *
 * @param props - Component properties.
 * @param props.dataState - Data state derived from telemetry.
 * @param props.lifecycle - Lifecycle of the system.
 * @returns A labelled badge.
 */
export function SystemStatusBadge({
  dataState,
  lifecycle,
}: {
  dataState: DataState;
  lifecycle: string;
}) {
  const { t } = useTranslation();
  if (lifecycle === "active") return <DataStateBadge state={dataState} />;
  return (
    <Badge variant="outline">
      {t(`reporting.lifecycle.${lifecycle}`, { defaultValue: lifecycle })}
    </Badge>
  );
}
