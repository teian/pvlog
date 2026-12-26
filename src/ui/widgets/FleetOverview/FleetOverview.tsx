import { SegmentedControl, ViewerPanel } from "@/shared/components";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FleetStats } from "./FleetStats";
import { FleetSystemsTable } from "./FleetSystemsTable";
import { FleetYieldChart } from "./FleetYieldChart";
import {
  PERIODS,
  useFleetOverview,
  type FleetPeriod,
} from "./useFleetOverview";

/**
 * Shows measured yield and data status of the active systems.
 *
 * @param props - Component properties.
 * @param props.systemIds - Systems visible to the session.
 * @returns The yield panel and the list of systems.
 */
export function FleetOverview({ systemIds }: { systemIds: string[] }) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<FleetPeriod>("day");
  const fleet = useFleetOverview(systemIds, period);
  if (fleet.systems.length === 0 && !fleet.loading) return null;
  return (
    <>
      <ViewerPanel
        actions={
          <SegmentedControl
            ariaLabel={t("charts.rangeLabel")}
            onValueChange={setPeriod}
            options={PERIODS.map((value) => ({
              value,
              label: t(`fleet.period.${value}`),
            }))}
            value={period}
          />
        }
        description={t("fleet.description")}
        title={t("fleet.title")}
      >
        <FleetStats incomplete={fleet.incomplete} systems={fleet.systems} />
        <FleetYieldChart
          buckets={fleet.buckets}
          incomplete={fleet.incomplete}
          loading={fleet.loading}
          period={period}
          systems={fleet.systems}
          timezone={fleet.timezone}
        />
      </ViewerPanel>
      <FleetSystemsTable period={period} systems={fleet.systems} />
    </>
  );
}
