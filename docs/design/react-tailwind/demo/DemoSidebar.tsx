import { cn } from "@/shared/lib/utils";
import type { DemoSystem } from "./systems";
import {
  BarChart3Icon,
  CloudSunIcon,
  LayoutDashboardIcon,
  ListIcon,
  SunIcon,
} from "lucide-react";
export type DemoView =
  | "overview"
  | "systems"
  | "system-form"
  | "statistics"
  | "seasonal"
  | "weather"
  | "plant"
  | "account"
  | "administration";

const NAV_ITEMS = [
  { view: "overview", label: "Übersicht", icon: LayoutDashboardIcon },
  { view: "systems", label: "Anlagen", icon: ListIcon },
  { view: "statistics", label: "Statistik", icon: BarChart3Icon },
  { view: "seasonal", label: "Jahreszeiten", icon: SunIcon },
  { view: "weather", label: "Wetter", icon: CloudSunIcon },
] as const;

/** Fixed demo sidebar mirroring the HTML prototype navigation. */
export function DemoSidebar({
  activeView,
  selectedSystemId,
  systems,
  onNavigate,
  onOpenPlant,
}: {
  activeView: DemoView;
  selectedSystemId?: string | null;
  systems: DemoSystem[];
  onNavigate: (view: DemoView) => void;
  onOpenPlant: (id: string) => void;
}) {
  const navClass = (active: boolean) =>
    cn(
      "flex w-full items-center gap-2.5 rounded-md border-l-2 border-transparent px-3 py-2.5 text-left text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
      active &&
        "border-brand bg-sidebar-accent font-semibold text-sidebar-accent-foreground",
    );
  return (
    <aside
      aria-label="PVLog Navigation (Demo)"
      className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col bg-sidebar text-sidebar-foreground md:flex"
    >
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4">
        <span className="flex size-8 items-center justify-center rounded-md bg-brand/20 text-brand">
          <SunIcon className="size-5" />
        </span>
        <div>
          <strong className="block text-sm font-bold">PVLog</strong>
          <small className="text-[10px] text-sidebar-foreground/70">
            Offenes PV-Monitoring
          </small>
        </div>
      </div>
      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              className={navClass(
                activeView === item.view ||
                  (item.view === "systems" && activeView === "system-form"),
              )}
              key={item.view}
              onClick={() => {
                onNavigate(item.view);
              }}
              type="button"
            >
              <Icon className="size-4" />
              {item.label}
            </button>
          );
        })}
        <div className="mt-2 px-3 pb-1 text-[10px] font-semibold tracking-widest text-sidebar-foreground/60 uppercase">
          Meine Anlagen
        </div>
        {systems.map((system) => (
          <button
            className={navClass(
              system.id === selectedSystemId && activeView === "plant",
            )}
            key={system.id}
            onClick={() => {
              onOpenPlant(system.id);
            }}
            type="button"
          >
            <span className="truncate">{system.name}</span>
            {system.id === selectedSystemId && activeView === "plant" ? (
              <i className="ml-auto size-2 shrink-0 rounded-full bg-brand" />
            ) : null}
          </button>
        ))}
      </nav>
      <div className="border-t border-sidebar-border p-2">
        <button
          className={navClass(activeView === "administration")}
          onClick={() => {
            onNavigate("administration");
          }}
          type="button"
        >
          Verwaltung
        </button>
        <button
          className={navClass(activeView === "account")}
          onClick={() => {
            onNavigate("account");
          }}
          type="button"
        >
          Konto
        </button>
        <div className="mt-2 flex items-center gap-2 px-2 py-2">
          <span className="flex size-7 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
            PD
          </span>
          <strong className="truncate text-xs">PVLog Developer</strong>
        </div>
      </div>
    </aside>
  );
}
