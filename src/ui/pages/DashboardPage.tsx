import { NoDataNotice, NoSystemNotice } from "@/entities/system";
import { mayOpen, useSession } from "@/features/auth";
import {
  DashboardHeader,
  DashboardHealthPanels,
  DashboardRecentAlerts,
  useDashboard,
} from "@/features/dashboard";
import { useSystemOverviews } from "@/features/reporting";
import { DashboardSkeleton } from "@/pages/DashboardSkeleton";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  StatsGrid,
  ViewerPanel,
} from "@/shared/components";
import { formatPercent, formatPower } from "@/shared/lib/format";
import { FleetOverview } from "@/widgets/FleetOverview";
import { useTranslation } from "react-i18next";

/** Displays current operations without presenting stale telemetry as live. @returns The operational dashboard. */
export function DashboardPage() {
  const { i18n, t } = useTranslation();
  const dashboard = useDashboard();
  const session = useSession();
  const seesSystems = mayOpen(session.data?.permissions, "system");
  const overviews = useSystemOverviews(
    seesSystems ? (session.data?.systemIds ?? []) : [],
  );

  if (dashboard.isPending) return <DashboardSkeleton />;
  if (dashboard.isError)
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("dashboard.loadErrorTitle")}</AlertTitle>
        <AlertDescription>
          {t("dashboard.loadErrorDescription")}
        </AlertDescription>
      </Alert>
    );

  const data = dashboard.data;
  const fleet =
    seesSystems && session.data?.systemIds.length ? (
      <FleetOverview systemIds={session.data.systemIds} />
    ) : null;
  const header = (
    <DashboardHeader
      ageSeconds={data.ageSeconds}
      alertTitle={
        data.recentAlerts.find((alert) => alert.state === "open")?.title
      }
      dataState={data.dataState}
      date={new Intl.DateTimeFormat(i18n.language, {
        day: "numeric",
        month: "long",
        weekday: "long",
      }).format(new Date())}
      systemCount={
        overviews.length > 0 && overviews.every((query) => query.data)
          ? overviews.filter((query) => query.data?.lifecycle === "active")
              .length
          : data.systemCount
      }
    />
  );
  // Without a reading there is nothing to measure: zeros and a live marker
  // would read as "the system produces nothing right now".
  if (data.dataState === "none") {
    const systemIds = session.data?.systemIds ?? [];
    return (
      <section className="flex flex-col gap-3">
        {header}
        {fleet}
        {data.systemCount === 0 ? (
          <NoSystemNotice
            canManage={
              session.data?.permissions.includes("system_manage") ?? false
            }
          />
        ) : (
          <NoDataNotice
            systemId={systemIds.length === 1 ? systemIds[0] : undefined}
          />
        )}
      </section>
    );
  }

  const locale = i18n.language;
  const metrics = [
    {
      label: t("dashboard.kpi.generation"),
      value: formatPower(data.generationWatts, locale),
      detail: t("dashboard.kpi.generationDetail"),
      accent: true,
    },
    {
      label: t("dashboard.kpi.consumption"),
      value: formatPower(data.consumptionWatts, locale),
      detail: t("dashboard.kpi.consumptionDetail"),
    },
    {
      label: t("dashboard.kpi.grid"),
      value: formatPower(data.gridWatts, locale),
      detail: t("dashboard.kpi.gridDetail"),
    },
    {
      label: t("dashboard.kpi.battery"),
      value: formatPercent(
        data.batteryBasisPoints === null
          ? null
          : data.batteryBasisPoints / 10_000,
        locale,
        0,
      ),
      detail: t("dashboard.kpi.batteryDetail"),
    },
  ];

  return (
    <section className="flex flex-col gap-3">
      {header}
      {fleet}
      {data.dataState === "stale" ? (
        <Alert variant="destructive">
          <AlertTitle>{t("dashboard.staleTitle")}</AlertTitle>
          <AlertDescription>{t("dashboard.staleDescription")}</AlertDescription>
        </Alert>
      ) : null}
      {!fleet ||
      data.consumptionWatts !== null ||
      data.gridWatts !== null ||
      data.batteryBasisPoints !== null ? (
        <ViewerPanel
          title={
            fleet ? t("fleet.otherMetrics") : t("dashboard.kpiSummaryTitle")
          }
        >
          <StatsGrid items={metrics} />
        </ViewerPanel>
      ) : null}
      <DashboardHealthPanels data={data} />
      <DashboardRecentAlerts alerts={data.recentAlerts} />
    </section>
  );
}
