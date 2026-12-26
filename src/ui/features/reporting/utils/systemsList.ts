import type { SystemOverview } from "@/features/reporting/api/reportingApi";

/** Status a system is filtered and sorted by. */
export type SystemStatus = SystemOverview["dataState"] | "archived";

/** Sort orders of the systems list. */
export type SystemSort = "name" | "capacity" | "status";

/** Search, filter and order of the systems list. */
export interface SystemsQuery {
  search: string;
  status: SystemStatus | "all";
  sort: SystemSort;
}

/** Why an active system needs attention. */
export type AttentionReason = "noSource" | "stale" | "none";

/** The list as it is shown before the reader changes anything. */
export const DEFAULT_SYSTEMS_QUERY: SystemsQuery = {
  search: "",
  status: "all",
  sort: "name",
};

/** Order of the status sort: what needs attention comes first. */
const STATUS_ORDER: SystemStatus[] = ["none", "stale", "current", "archived"];

/**
 * Returns the status of a system; an archived one has no data status.
 *
 * @param system - Overview of the system.
 * @returns The status shown in lists.
 */
export const systemStatus = (system: SystemOverview): SystemStatus =>
  system.lifecycle === "active" ? system.dataState : "archived";

/**
 * Applies search, status filter and order to the systems.
 *
 * The search covers name, location and data sources.
 *
 * @param systems - Systems visible to the session.
 * @param query - Search, filter and order.
 * @param locale - Active interface language.
 * @returns The systems to list.
 */
export function filterSystems(
  systems: SystemOverview[],
  query: SystemsQuery,
  locale: string,
): SystemOverview[] {
  const term = query.search.trim().toLocaleLowerCase(locale);
  const byName = (a: SystemOverview, b: SystemOverview) =>
    a.name.localeCompare(b.name, locale);
  return systems
    .filter(
      (system) =>
        (query.status === "all" || systemStatus(system) === query.status) &&
        [
          system.name,
          system.locationLabel ?? "",
          ...system.dataSourceNames,
        ].some((text) => text.toLocaleLowerCase(locale).includes(term)),
    )
    .toSorted((a, b) => {
      const order =
        query.sort === "capacity"
          ? (b.capacityWatts ?? -1) - (a.capacityWatts ?? -1)
          : query.sort === "status"
            ? STATUS_ORDER.indexOf(systemStatus(a)) -
              STATUS_ORDER.indexOf(systemStatus(b))
            : 0;
      return order || byName(a, b);
    });
}

/**
 * Says why a system needs attention.
 *
 * @param system - Overview of the system.
 * @returns The reason, or null when it works or is archived.
 */
export function attentionReason(
  system: SystemOverview,
): AttentionReason | null {
  if (system.lifecycle !== "active") return null;
  if (system.dataSourceNames.length === 0) return "noSource";
  return system.dataState === "current" ? null : system.dataState;
}
