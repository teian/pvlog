import { PlantYieldViewer } from "@/features/charts";
import { useFirstData } from "@/entities/system";
import { useInverters } from "@/features/systemManagement";
import { useSystemOverviews, useWeatherReport } from "@/features/reporting";
import { PageHeader } from "@/shared/components";
import { useTranslation } from "react-i18next";
import { useOutletContext, useParams } from "react-router";

/** Displays bounded historical charts for one system. @returns The system charts tab. */
export function SystemChartsPage() {
  const { t } = useTranslation();
  const headingProvided = useOutletContext<{
    headingProvided: boolean;
  } | null>()?.headingProvided;
  const { systemId } = useParams<{ systemId: string }>();

  const overview = useSystemOverviews(systemId ? [systemId] : [])[0]?.data;
  const inverters = useInverters(systemId ?? "");
  const first = useFirstData(systemId ?? "");
  const weather = useWeatherReport(systemId ?? "");
  return (
    <div className="flex flex-col gap-4">
      {!headingProvided ? (
        <PageHeader
          description={t("charts.description")}
          title={t("charts.title")}
        />
      ) : null}
      {systemId ? (
        <PlantYieldViewer
          key={systemId}
          systemId={systemId}
          timezone={
            overview?.timezone ??
            Intl.DateTimeFormat().resolvedOptions().timeZone
          }
          devices={inverters.data ?? []}
          {...(first.data?.received && first.data.reading
            ? { lastReading: first.data.reading.measuredAtEpochMillis }
            : {})}
          weatherPoints={weather.data?.points ?? []}
        />
      ) : null}
    </div>
  );
}
