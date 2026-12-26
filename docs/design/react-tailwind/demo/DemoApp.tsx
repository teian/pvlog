import { Badge, Button, Card } from "@/shared/components";
import { ChevronLeftIcon } from "lucide-react";
import { useState } from "react";
import {
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router";
import { PageHeader } from "../components/PageHeader";
import { ViewerPanel } from "../components/ViewerPanel";
import { stringConfigSummary } from "../utils/stringConfig";
import { DemoSidebar, type DemoView } from "./DemoSidebar";
import type { FleetPlant, FleetScenario } from "./fleet";
import {
  ADMINISTRATION_SECTIONS,
  createInitialAdministration,
  type AdministrationSection,
} from "./administration";
import { AdministrationPageContent } from "./components/AdministrationPageContent";
import { AccountPage } from "./pages/AccountPage";
import { ForecastPage } from "./pages/ForecastPage";
import { InverterPage } from "./pages/InverterPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PlantDataPage } from "./pages/PlantDataPage";
import { QualityPage } from "./pages/QualityPage";
import { SeasonalPage } from "./pages/SeasonalPage";
import { StatisticsPage } from "./pages/StatisticsPage";
import { SystemsPage } from "./pages/SystemsPage";
import { WeatherPage } from "./pages/WeatherPage";
import { WizardPage } from "./pages/WizardPage";
import { defaultPlantDataState, type PlantDataState } from "./state";
import { SystemSettingsPanel } from "./SystemSettingsPanel";
import { createInitialSystems, type DemoSystem } from "./systems";
import { NOW, addDays } from "./time";

type PlantTab = "data" | "inverters" | "forecast" | "quality" | "settings";

const PLANT_TABS: { key: PlantTab; label: string; segment: string }[] = [
  { key: "data", label: "Anlagendaten", segment: "" },
  { key: "inverters", label: "Wechselrichter", segment: "inverters" },
  { key: "forecast", label: "Prognose", segment: "forecast" },
  { key: "quality", label: "Datenqualität", segment: "data-quality" },
  { key: "settings", label: "Einstellungen", segment: "settings" },
];

const PLANT_HEADERS: Record<PlantTab, [string, string]> = {
  data: ["Anlagendaten", "Was hat deine Anlage erzeugt?"],
  inverters: [
    "Wechselrichter",
    "Gerätedaten, AC-Ausgang und MPPT-Eingänge der Anlage.",
  ],
  forecast: [
    "Prognose",
    "Wie viel Energie wird deine Anlage in den nächsten Tagen erzeugen?",
  ],
  quality: ["Datenqualität", "Erkenne Messlücken und prüfe auffällige Werte."],
  settings: ["Einstellungen", "Verwalte deine Anlage und ihre Datenquellen."],
};

const SECTION_SLUGS: Record<string, string> = {
  general: "general",
  sources: "data-sources",
  equipment: "equipment",
  channels: "channels",
  tariffs: "tariffs",
  sharing: "sharing",
};
const SECTION_BY_SLUG: Record<string, string> = {
  general: "general",
  "data-sources": "sources",
  equipment: "equipment",
  channels: "channels",
  tariffs: "tariffs",
  sharing: "sharing",
};

type Route =
  | { kind: "overview" }
  | { kind: "systems" }
  | { kind: "wizard" }
  | { kind: "statistics" }
  | { kind: "seasonal" }
  | { kind: "weather" }
  | { kind: "account" }
  | { kind: "administration" }
  | {
      kind: "plant";
      systemId: string;
      tab: PlantTab;
      sectionSlug: string;
    }
  | { kind: "system-data"; systemId: string }
  | { kind: "not-found" };

function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return { kind: "overview" };
  if (path === "/systems") return { kind: "systems" };
  if (path === "/setup") return { kind: "wizard" };
  if (path === "/statistics") return { kind: "statistics" };
  if (path === "/seasonal") return { kind: "seasonal" };
  if (path === "/weather") return { kind: "weather" };
  if (path === "/account") return { kind: "account" };
  if (path === "/administration") return { kind: "administration" };
  const segments = path.split("/").filter(Boolean);
  if (segments[0] === "systems" && segments[1]) {
    const systemId = decodeURIComponent(segments[1]);
    const sub = segments[2];
    if (!sub) return { kind: "plant", systemId, tab: "data", sectionSlug: "general" };
    if (sub === "inverters")
      return { kind: "plant", systemId, tab: "inverters", sectionSlug: "general" };
    if (sub === "forecast")
      return { kind: "plant", systemId, tab: "forecast", sectionSlug: "general" };
    if (sub === "data-quality")
      return { kind: "plant", systemId, tab: "quality", sectionSlug: "general" };
    if (sub === "settings") {
      const slug = segments[3] ?? "general";
      return {
        kind: "plant",
        systemId,
        tab: "settings",
        sectionSlug: SECTION_BY_SLUG[slug] ? slug : "general",
      };
    }
  }
  return { kind: "not-found" };
}

function DeviceTree({ system }: { system: DemoSystem }) {
  if (system.discover) {
    return (
      <p className="text-sm text-muted-foreground">
        Wechselrichter und MPPTs warten auf automatische Erkennung.
      </p>
    );
  }
  if (!system.devices.length) return null;
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">Wechselrichter und MPPT-Zuordnung</h2>
      {system.devices.map((device) => {
        const configured = device.trackers.filter((tracker) =>
          stringConfigSummary(tracker.stringConfig),
        ).length;
        return (
          <Card className="gap-0 overflow-hidden py-0" key={device.id}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-2.5">
              <div>
                <strong className="text-sm">{device.name}</strong>
                <p className="text-xs text-muted-foreground">
                  {device.serial || "Seriennummer noch offen"} ·{" "}
                  {device.trackers.length} MPPTs · {String(configured)}{" "}
                  Stringkonfigurationen
                </p>
              </div>
              <Badge variant="success">{device.kind}</Badge>
            </div>
            <div className="flex flex-col gap-2 p-4">
              {device.trackers.map((tracker) => {
                const summary = stringConfigSummary(tracker.stringConfig);
                return (
                  <div
                    className="flex flex-col gap-1 rounded-md border border-border p-2.5"
                    key={tracker.number}
                  >
                    <span className="text-xs font-semibold">
                      MPPT {tracker.number} ·{" "}
                      {tracker.stringName || "Nicht zugeordnet"}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {summary ||
                        "Stringkonfiguration nicht hinterlegt (optional)"}
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/** Complete React/Tailwind port of the plant-data-viewer HTML demo with URL routes. */
export function DemoApp() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const parsedRoute = parseRoute(location.pathname);
  const requestedSection = searchParams.get("section");
  const administrationSection = ADMINISTRATION_SECTIONS.some(
    (item) => item.key === requestedSection,
  )
    ? (requestedSection as AdministrationSection)
    : "users";
  const route: Route = parsedRoute;
  const [systems, setSystems] = useState<DemoSystem[]>(createInitialSystems);
  const [fleetScenario, setFleetScenario] = useState<FleetScenario>("mixed");
  const [plantDataState, setPlantDataState] = useState<PlantDataState>(
    defaultPlantDataState,
  );
  const [inverterId, setInverterId] = useState("wr2");
  const [inverterDate, setInverterDate] = useState(new Date(NOW));
  const [forecastDay, setForecastDay] = useState(0);
  const [forecastScale, setForecastScale] = useState(1);
  const [administration, setAdministration] = useState(
    createInitialAdministration,
  );

  const plants: FleetPlant[] = systems.map((system) => ({
    id: system.id,
    name: system.name,
    capacity: system.capacity ?? 0,
    color: system.color,
    ratio: system.ratio,
  }));
  const currentSystem =
    route.kind === "plant" || route.kind === "system-data"
      ? systems.find((system) => system.id === route.systemId)
      : undefined;
  const detailId = searchParams.get("detail");
  const isSystemData =
    route.kind === "plant" &&
    route.tab === "data" &&
    Boolean(
      currentSystem &&
        (currentSystem.archived || currentSystem.id.startsWith("new-")),
    );

  const go = (path: string) => {
    navigate(path);
    window.scrollTo(0, 0);
  };
  const openPlant = (id: string) => {
    if (id === "gehann") {
      setPlantDataState((current) => ({
        ...current,
        period: "day",
        device: "all",
        date: fleetScenario === "stale" ? addDays(NOW, -2) : new Date(NOW),
      }));
    }
    go(`/systems/${encodeURIComponent(id)}`);
  };
  const updateSystem = (next: DemoSystem) => {
    setSystems((current) =>
      current.map((system) => (system.id === next.id ? next : system)),
    );
  };
  const createSystem = (system: DemoSystem) => {
    setSystems((current) => [...current, system]);
    go("/systems");
  };

  if (route.kind === "not-found") {
    return <Navigate replace to="/" />;
  }

  const activeView: DemoView =
    route.kind === "plant"
      ? "plant"
      : route.kind === "wizard"
        ? "system-form"
        : route.kind === "system-data"
          ? "systems"
          : route.kind;
  const selectedSystemId =
    route.kind === "plant" ? route.systemId : null;

  const navigateView = (view: DemoView) => {
    if (view === "overview") go("/");
    else if (view === "systems") go("/systems");
    else if (view === "statistics") go("/statistics");
    else if (view === "seasonal") go("/seasonal");
    else if (view === "weather") go("/weather");
    else if (view === "account") go("/account");
    else if (view === "administration") {
      go(`/administration?section=${administrationSection}`);
    } else if (view === "plant") openPlant(selectedSystemId ?? "gehann");
  };

  const plantHeader =
    route.kind === "plant" ? PLANT_HEADERS[route.tab] : PLANT_HEADERS.data;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <DemoSidebar
        activeView={activeView}
        onNavigate={navigateView}
        onOpenPlant={openPlant}
        selectedSystemId={selectedSystemId}
        systems={systems}
      />
      <header className="flex items-center justify-between gap-2 border-b border-border bg-card px-4 py-3 md:hidden">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-md bg-brand/15 text-brand">
            ☀
          </span>
          <strong className="text-sm">PVLog Demo</strong>
        </div>
        <div className="flex gap-1 overflow-x-auto">
          {(["overview", "systems", "statistics", "seasonal", "weather"] as const).map(
            (view) => (
              <Button
                key={view}
                onClick={() => {
                  navigateView(view);
                }}
                size="sm"
                variant={activeView === view ? "default" : "ghost"}
              >
                {{
                  overview: "Übersicht",
                  systems: "Anlagen",
                  statistics: "Statistik",
                  seasonal: "Saison",
                  weather: "Wetter",
                }[view]}
              </Button>
            ),
          )}
          <Button
            onClick={() => {
              navigateView("account");
            }}
            size="sm"
            variant={activeView === "account" ? "default" : "ghost"}
          >
            Konto
          </Button>
          <Button
            onClick={() => {
              navigateView("administration");
            }}
            size="sm"
            variant={activeView === "administration" ? "default" : "ghost"}
          >
            Verwaltung
          </Button>
        </div>
      </header>
      <main className="flex flex-col gap-4 px-4 py-4 sm:px-6 md:ml-56 lg:px-10">
        <div className="mx-auto flex w-full max-w-[1696px] flex-col gap-4">
          {route.kind === "overview" ? (
            <OverviewPage
              detailId={detailId && plants.some((plant) => plant.id === detailId) ? detailId : null}
              onDetailChange={(id) => {
                go(id ? `/?detail=${encodeURIComponent(id)}` : "/");
              }}
              onOpenPlant={openPlant}
              onScenarioChange={setFleetScenario}
              plants={plants}
              scenario={fleetScenario}
            />
          ) : null}
          {route.kind === "systems" ? (
            <SystemsPage
              onAddSystem={() => {
                go("/setup");
              }}
              onOpenSystemData={(id) => {
                go(`/systems/${encodeURIComponent(id)}`);
              }}
              onOpenSystemSettings={(id) => {
                go(`/systems/${encodeURIComponent(id)}/settings/general`);
              }}
              scenario={fleetScenario}
              systems={systems}
            />
          ) : null}
          {route.kind === "statistics" ? (
            <StatisticsPage plants={plants} scenario={fleetScenario} />
          ) : null}
          {route.kind === "seasonal" ? (
            <SeasonalPage plants={plants} scenario={fleetScenario} />
          ) : null}
          {route.kind === "weather" ? (
            <WeatherPage
              forecastScale={forecastScale}
              onOpenForecast={(day) => {
                setForecastDay(day);
                go("/systems/gehann/forecast");
              }}
              plants={plants}
            />
          ) : null}
          {route.kind === "account" ? <AccountPage /> : null}
          {route.kind === "administration" ? (
            <AdministrationPageContent
              activeSection={administrationSection}
              onChange={(updater) => {
                setAdministration(updater);
              }}
              onLeave={() => {
                go("/");
              }}
              onSectionChange={(section) => {
                go(`/administration?section=${section}`);
              }}
              state={administration}
            />
          ) : null}
          {route.kind === "wizard" ? (
            <div className="flex flex-col gap-3">
              <div className="text-xs text-muted-foreground">
                <button
                  className="hover:underline"
                  onClick={() => {
                    go("/systems");
                  }}
                  type="button"
                >
                  Anlagen
                </button>{" "}
                / Anlage hinzufügen
              </div>
              <PageHeader
                badge={<Badge variant="outline">Interaktive Demo</Badge>}
                description="Anlage und Wechselrichter · Beispieldaten"
                title="Anlage hinzufügen"
              />
              <div>
                <Button
                  onClick={() => {
                    go("/systems");
                  }}
                  size="sm"
                  variant="outline"
                >
                  <ChevronLeftIcon data-icon="inline-start" />
                  Zur Anlagenliste
                </Button>
              </div>
              <WizardPage
                onCancel={() => {
                  go("/systems");
                }}
                onCreate={createSystem}
              />
            </div>
          ) : null}
          {route.kind === "plant" && currentSystem && isSystemData ? (
            <div className="flex flex-col gap-3">
              <div className="text-xs text-muted-foreground">
                <button
                  className="hover:underline"
                  onClick={() => {
                    go("/systems");
                  }}
                  type="button"
                >
                  Anlagen
                </button>{" "}
                / {currentSystem.name}
              </div>
              <PageHeader
                badge={<Badge variant="outline">Interaktive Demo</Badge>}
                description="Anlagendaten"
                title={currentSystem.name}
              />
              <ViewerPanel
                actions={
                  <Button
                    onClick={() => {
                      go(
                        `/systems/${encodeURIComponent(currentSystem.id)}/settings/general`,
                      );
                    }}
                    size="sm"
                  >
                    Einstellungen
                  </Button>
                }
                title={currentSystem.name}
              >
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">
                    {currentSystem.archived
                      ? "Diese Beispielanlage wurde archiviert."
                      : "Verbinde eine Datenquelle und empfange erste Messwerte."}
                  </p>
                  <DeviceTree system={currentSystem} />
                </div>
              </ViewerPanel>
            </div>
          ) : null}
          {route.kind === "plant" && currentSystem && !isSystemData ? (
            <div className="flex flex-col gap-3">
              <div className="text-xs text-muted-foreground">
                <button
                  className="hover:underline"
                  onClick={() => {
                    go("/systems");
                  }}
                  type="button"
                >
                  Anlagen
                </button>{" "}
                / {currentSystem.name}
              </div>
              <PageHeader
                badge={<Badge variant="outline">Interaktive Demo</Badge>}
                description={plantHeader[1]}
                title={plantHeader[0]}
              />
              <nav
                aria-label="Anlagenbereiche"
                className="flex gap-5 overflow-x-auto border-b border-border"
              >
                {PLANT_TABS.map((tab) => (
                  <button
                    aria-current={tab.key === route.tab ? "page" : undefined}
                    className={
                      tab.key === route.tab
                        ? "-mb-px border-b-2 border-primary px-0.5 py-2 text-xs font-semibold whitespace-nowrap text-primary sm:text-sm"
                        : "-mb-px border-b-2 border-transparent px-0.5 py-2 text-xs whitespace-nowrap text-muted-foreground transition-colors hover:border-border hover:text-foreground sm:text-sm"
                    }
                    key={tab.key}
                    onClick={() => {
                      const base = `/systems/${encodeURIComponent(currentSystem.id)}`;
                      if (tab.key === "data") go(base);
                      else if (tab.key === "settings") {
                        go(
                          `${base}/settings/${SECTION_SLUGS[route.sectionSlug] ?? "general"}`,
                        );
                      } else go(`${base}/${tab.segment}`);
                    }}
                    type="button"
                  >
                    {tab.label}
                  </button>
                ))}
              </nav>
              {route.tab === "data" ? (
                <PlantDataPage
                  onOpenInverter={(deviceId, date) => {
                    setInverterId(deviceId);
                    setInverterDate(date);
                    go(`/systems/${encodeURIComponent(currentSystem.id)}/inverters`);
                  }}
                  onStateChange={setPlantDataState}
                  state={plantDataState}
                  system={currentSystem}
                />
              ) : null}
              {route.tab === "inverters" ? (
                <InverterPage
                  date={inverterDate}
                  deviceId={inverterId}
                  onDateChange={setInverterDate}
                  onDeviceChange={setInverterId}
                  onOpenData={(deviceId, date) => {
                    setPlantDataState((current) => ({
                      ...current,
                      device: deviceId,
                      date,
                      period: "day",
                    }));
                    go(`/systems/${encodeURIComponent(currentSystem.id)}`);
                  }}
                  onOpenSettings={() => {
                    go(
                      `/systems/${encodeURIComponent(currentSystem.id)}/settings/equipment`,
                    );
                  }}
                  system={currentSystem}
                />
              ) : null}
              {route.tab === "forecast" ? (
                <ForecastPage
                  forecastDay={forecastDay}
                  forecastScale={forecastScale}
                  onForecastDayChange={setForecastDay}
                  onForecastScaleChange={setForecastScale}
                  onOpenWeather={() => {
                    go("/weather");
                  }}
                />
              ) : null}
              {route.tab === "quality" ? (
                <QualityPage
                  onOpenDate={(date) => {
                    setPlantDataState((current) => ({
                      ...current,
                      period: "day",
                      date,
                    }));
                    go(`/systems/${encodeURIComponent(currentSystem.id)}`);
                  }}
                />
              ) : null}
              {route.tab === "settings" ? (
                <SystemSettingsPanel
                  onChange={updateSystem}
                  onSectionChange={(key) => {
                    go(
                      `/systems/${encodeURIComponent(currentSystem.id)}/settings/${SECTION_SLUGS[key] ?? "general"}`,
                    );
                  }}
                  sectionKey={SECTION_BY_SLUG[route.sectionSlug] ?? "general"}
                  system={currentSystem}
                />
              ) : null}
            </div>
          ) : null}
          {route.kind === "plant" && !currentSystem ? (
            <Navigate replace to="/systems" />
          ) : null}
          <footer className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
            <span>Beispieldaten · Stand: 19. Dezember 2026, 16:05 Uhr</span>
            <span>Alle Zeiten in Europe/Berlin</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
