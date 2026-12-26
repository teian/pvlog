import { Badge, Button } from "@/shared/components";
import { ChevronLeftIcon } from "lucide-react";
import {
  ADMINISTRATION_SECTIONS,
  type AdministrationSection,
  type AdministrationSectionProps,
} from "../administration";
import { AdministrationAlertRulesPanel } from "./AdministrationAlertRulesPanel";
import { AdministrationAuditPanel } from "./AdministrationAuditPanel";
import { AdministrationDataSourcesPanel } from "./AdministrationDataSourcesPanel";
import { AdministrationNotificationsPanel } from "./AdministrationNotificationsPanel";
import { AdministrationRetentionPanel } from "./AdministrationRetentionPanel";
import { AdministrationUsersPanel } from "./AdministrationUsersPanel";

/** Administration workspace with dedicated section navigation and live demo state. */
export function AdministrationPageContent({
  activeSection,
  onSectionChange,
  onLeave,
  state,
  onChange,
}: AdministrationSectionProps & {
  activeSection: AdministrationSection;
  onSectionChange: (section: AdministrationSection) => void;
  onLeave: () => void;
}) {
  const active =
    ADMINISTRATION_SECTIONS.find((section) => section.key === activeSection) ??
    ADMINISTRATION_SECTIONS[0];

  const renderSection = () => {
    if (activeSection === "users")
      return <AdministrationUsersPanel onChange={onChange} state={state} />;
    if (activeSection === "data-sources")
      return (
        <AdministrationDataSourcesPanel onChange={onChange} state={state} />
      );
    if (activeSection === "alert-rules")
      return <AdministrationAlertRulesPanel onChange={onChange} state={state} />;
    if (activeSection === "notifications")
      return (
        <AdministrationNotificationsPanel onChange={onChange} state={state} />
      );
    if (activeSection === "retention-backup")
      return <AdministrationRetentionPanel onChange={onChange} state={state} />;
    return <AdministrationAuditPanel onChange={onChange} state={state} />;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
              Verwaltung
            </h1>
            <Badge variant="outline">Interaktive Demo</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Systemkonfiguration für die pvlog-Plattform · Beispieldaten
          </p>
        </div>
        <Button onClick={onLeave} size="sm" type="button" variant="outline">
          <ChevronLeftIcon aria-hidden="true" className="size-4" />
          Verwaltung verlassen
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[15.75rem_minmax(0,1fr)]">
        <nav
          aria-label="Verwaltung"
          className="h-fit rounded-lg border border-border bg-card p-2 lg:sticky lg:top-4"
        >
          <p className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            Verwaltung
          </p>
          <div className="flex flex-row flex-wrap gap-1 lg:flex-col">
            {ADMINISTRATION_SECTIONS.map((section) => {
              const selected = section.key === activeSection;
              return (
                <button
                  aria-current={selected ? "page" : undefined}
                  className={
                    selected
                      ? "flex w-full min-w-fit items-center gap-2 rounded-md border-l-2 border-brand bg-sidebar-accent px-3 py-2 text-left text-sm font-semibold text-sidebar-accent-foreground transition-colors"
                      : "flex w-full min-w-fit items-center gap-2 rounded-md border-l-2 border-transparent px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                  }
                  key={section.key}
                  onClick={() => {
                    onSectionChange(section.key);
                  }}
                  type="button"
                >
                  {section.label}
                </button>
              );
            })}
          </div>
        </nav>
        <div className="flex min-w-0 flex-col gap-4">
          {active ? (
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-bold tracking-tight text-foreground">
                {active.label}
              </h2>
              <p className="text-sm text-muted-foreground">
                {active.description}
              </p>
            </div>
          ) : null}
          {renderSection()}
        </div>
      </div>
    </div>
  );
}
