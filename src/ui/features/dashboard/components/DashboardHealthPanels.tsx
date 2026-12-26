import { StatsGrid, ViewerPanel } from "@/shared/components";
import { formatNumber, formatPercent } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import type { Dashboard } from "../api/dashboardApi";

/** Dashboard health panel properties. */
export interface DashboardHealthPanelsProps {
  /** Validated operational dashboard projection. */
  data: Dashboard;
}

/** Renders data coverage and ingestion health in redesigned panels. @param props - Dashboard projection. @returns Operational health cards. */
export function DashboardHealthPanels({ data }: DashboardHealthPanelsProps) {
  const { i18n, t } = useTranslation();
  const coverage = data.coverageBasisPoints / 100;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <ViewerPanel
        description={t("dashboard.coverageDescription", {
          value: formatPercent(coverage / 100, i18n.language),
        })}
        title={t("dashboard.coverageTitle")}
      >
        <div
          aria-label={t("dashboard.coverageLabel")}
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={coverage}
          className="h-3 overflow-hidden rounded-full bg-muted"
          role="progressbar"
        >
          <div
            className="h-full bg-primary transition-[width]"
            style={{ width: `${String(coverage)}%` }}
          />
        </div>
      </ViewerPanel>
      <ViewerPanel
        description={t("dashboard.ingestionDescription", {
          lag: formatNumber(data.ingestion.lagSeconds, i18n.language),
        })}
        title={t("dashboard.ingestionTitle")}
      >
        <StatsGrid
          items={[
            {
              label: t("dashboard.acceptedLabel"),
              value: formatNumber(data.ingestion.acceptedToday, i18n.language),
            },
            {
              label: t("dashboard.rejectedLabel"),
              value: formatNumber(data.ingestion.rejectedToday, i18n.language),
            },
          ]}
        />
      </ViewerPanel>
    </div>
  );
}
