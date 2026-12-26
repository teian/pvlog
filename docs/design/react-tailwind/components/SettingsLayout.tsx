import { Card } from "@/shared/components";
import { cn } from "@/shared/lib/utils";
import type { ReactNode } from "react";
import { ViewerPanel } from "./ViewerPanel";

export interface SettingsSection {
  key: string;
  title: string;
  description: string;
}

/** Shared settings frame for plant settings and the Anlagen page settings workspace. */
export function SettingsLayout({
  sections,
  activeKey,
  onSelect,
  children,
  header,
}: {
  sections: SettingsSection[];
  activeKey: string;
  onSelect: (key: string) => void;
  children: ReactNode;
  header?: ReactNode;
}) {
  const active =
    sections.find((section) => section.key === activeKey) ?? sections[0];
  if (!active) return null;
  return (
    <div className="grid gap-4 md:grid-cols-[13rem_minmax(0,1fr)]">
      <Card className="h-fit gap-1 p-2">
        <nav
          aria-label="Anlageneinstellungen"
          className="flex flex-row flex-wrap gap-1 md:flex-col"
        >
          {sections.map((section) => {
            const selected = section.key === active.key;
            return (
              <button
                aria-pressed={selected}
                className={cn(
                  "rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  selected
                    ? "bg-accent font-semibold text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
                key={section.key}
                onClick={() => {
                  onSelect(section.key);
                }}
                type="button"
              >
                {section.title}
              </button>
            );
          })}
        </nav>
      </Card>
      <ViewerPanel
        actions={header}
        description={active.description}
        title={active.title}
      >
        {children}
      </ViewerPanel>
    </div>
  );
}
