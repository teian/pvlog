import { useFirstData } from "@/entities/system";
import { useSystemOverviews } from "@/features/reporting";
import { useSession } from "@/features/auth";
import { InverterMeasurements } from "@/features/systemManagement";
import { PageHeader } from "@/shared/components";
import { useTranslation } from "react-i18next";
import { useOutletContext, useParams } from "react-router";

/** Shows the inverters, trackers and strings of one system. @returns The system inverters tab. */
export function SystemInvertersPage() {
  const { t } = useTranslation();
  const headingProvided = useOutletContext<{
    headingProvided: boolean;
  } | null>()?.headingProvided;
  const { systemId } = useParams<{ systemId: string }>();
  const session = useSession();
  const first = useFirstData(systemId ?? "");
  const overview = useSystemOverviews(systemId ? [systemId] : [])[0]?.data;
  if (!systemId) return null;
  const readOnly = !session.data?.permissions.includes("system_manage");
  return (
    <div className="flex flex-col gap-4">
      {!headingProvided ? (
        <PageHeader
          description={t("system.tabs.invertersDescription")}
          title={t("system.tabs.inverters")}
        />
      ) : null}
      <InverterMeasurements
        key={systemId}
        readOnly={readOnly}
        systemId={systemId}
        timezone={
          overview?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
        }
        {...(first.data?.received && first.data.reading
          ? { lastReading: first.data.reading.measuredAtEpochMillis }
          : {})}
      />
    </div>
  );
}
