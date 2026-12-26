import { Card } from "@/shared/components";
import { cn } from "@/shared/lib/utils";
import { Link } from "react-router";

/** One section a page can be divided into. */
export interface NavigationSection {
  /** Stable identifier compared with the open section. */
  key: string;
  /** Visible, localized name. */
  label: string;
  /** Address that opens the section. */
  to: string;
}

/**
 * Lists the sections of a page and marks the open one.
 *
 * Shown beside the content on wide screens and as a wrapping row above it on
 * narrow ones. System settings and administration share it.
 *
 * @param props - Component properties.
 * @param props.active - Key of the open section.
 * @param props.label - Accessible name of the navigation.
 * @param props.sections - Sections in display order.
 * @returns The section navigation.
 */
export function SectionNavigation({
  active,
  label,
  sections,
}: {
  active: string;
  label: string;
  sections: NavigationSection[];
}) {
  return (
    <Card className="h-fit gap-1 p-2 md:sticky md:top-4">
      <nav
        aria-label={label}
        className="flex flex-row flex-wrap gap-1 md:flex-col"
      >
        {sections.map((section) => (
          <Link
            aria-current={section.key === active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              section.key === active
                ? "bg-accent font-semibold text-accent-foreground"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
            key={section.key}
            to={section.to}
          >
            {section.label}
          </Link>
        ))}
      </nav>
    </Card>
  );
}
