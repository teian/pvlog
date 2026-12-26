import { SystemStatusBadge, useFirstData } from "@/entities/system";
import { useSession } from "@/features/auth";
import { useSystemOverviews } from "@/features/reporting";
import { SetupChecklist } from "@/features/systemSetup";
import { PageHeader } from "@/shared/components";
import { formatInstant } from "@/shared/lib/format";
import { cn } from "@/shared/lib/utils";
import { AppShell } from "@/widgets";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useParams, useLocation } from "react-router";

const tabClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    "-mb-px border-b-2 px-0.5 py-2 text-xs whitespace-nowrap transition-colors sm:text-sm",
    isActive
      ? "border-primary font-semibold text-primary"
      : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
  );

/** Renders the system detail shell with the redesigned five-tab navigation. @returns The system layout page. */
export function SystemLayoutPage() {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const { systemId } = useParams();
  const path = useLocation().pathname.split("/")[3];
  const heading =
    path === "inverters"
      ? ["system.tabs.inverters", "system.tabs.invertersDescription"]
      : path === "forecast"
        ? ["forecasting.page.title", "forecasting.page.description"]
        : path === "data-quality"
          ? ["dataQuality.title", "dataQuality.description"]
          : path === "settings"
            ? ["system.tabs.settings", "fleet.settingsDescription"]
            : ["charts.title", "charts.description"];

  const overview = useSystemOverviews(systemId ? [systemId] : [])[0]?.data;
  const first = useFirstData(systemId ?? "");
  const last = first.data?.received ? first.data.reading : null;
  return (
    <AppShell systemIds={session.data?.systemIds}>
      <section className="flex flex-col gap-3">
        <header className="space-y-3">
          <div className="text-xs text-muted-foreground">
            <Link className="hover:underline" to="/systems">
              {t("nav.systems")}
            </Link>
            {overview ? ` / ${overview.name}` : null}
          </div>
          <PageHeader
            title={t(heading[0] ?? "charts.title")}
            description={t(heading[1] ?? "charts.description")}
            badge={
              overview && overview.lifecycle !== "active" ? (
                <SystemStatusBadge
                  dataState={overview.dataState}
                  lifecycle={overview.lifecycle}
                />
              ) : undefined
            }
          />
          <nav
            aria-label={t("system.tabsLabel")}
            className="flex max-w-full gap-5 overflow-x-auto overflow-y-hidden border-b border-border"
          >
            <NavLink className={tabClass} end to=".">
              {t("system.tabs.charts")}
            </NavLink>
            <NavLink className={tabClass} to="inverters">
              {t("system.tabs.inverters")}
            </NavLink>
            <NavLink className={tabClass} to="forecast">
              {t("forecasting.page.tab")}
            </NavLink>
            <NavLink className={tabClass} to="data-quality">
              {t("system.tabs.dataQuality")}
            </NavLink>
            <NavLink className={tabClass} to="settings">
              {t("system.tabs.settings")}
            </NavLink>
          </nav>
        </header>
        {systemId && path === undefined ? (
          <SetupChecklist systemId={systemId} />
        ) : null}
        <Outlet context={{ headingProvided: true }} />
        {overview ? (
          <footer className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {last
                ? t("tabsDesign.lastUpdated", {
                    time: formatInstant(
                      last.measuredAtEpochMillis,
                      i18n.language,
                      overview.timezone,
                      { dateStyle: "long", timeStyle: "short" },
                    ),
                  })
                : null}
            </span>
            <span>
              {t("tabsDesign.allTimes", { timezone: overview.timezone })}
            </span>
          </footer>
        ) : null}
      </section>
    </AppShell>
  );
}
