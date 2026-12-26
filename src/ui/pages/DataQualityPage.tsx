import { DataQualityView } from "@/features/dataQuality";
import { PageHeader } from "@/shared/components";
import { useTranslation } from "react-i18next";
import { useOutletContext, useParams } from "react-router";

/** Displays data-quality inspection and correction tools for one system. @returns The data quality tab. */
export function DataQualityPage() {
  const { t } = useTranslation();
  const headingProvided = useOutletContext<{
    headingProvided: boolean;
  } | null>()?.headingProvided;
  const { systemId } = useParams<{ systemId: string }>();

  return (
    <div className="flex flex-col gap-4">
      {!headingProvided ? (
        <PageHeader
          description={t("dataQuality.description")}
          title={t("dataQuality.title")}
        />
      ) : null}
      {systemId ? <DataQualityView systemId={systemId} /> : null}
    </div>
  );
}
