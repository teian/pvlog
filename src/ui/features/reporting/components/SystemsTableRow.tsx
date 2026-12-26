import { SystemStatusBadge } from "@/entities/system";
import type { SystemOverview } from "@/features/reporting/api/reportingApi";
import { Button, TableCell, TableRow } from "@/shared/components";
import { formatCapacity, formatInstant } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

/**
 * Shows one system with its equipment, data sources, status and actions.
 *
 * @param props - Component properties.
 * @param props.system - Overview of the system.
 * @returns The table row.
 */
export function SystemsTableRow({ system }: { system: SystemOverview }) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const parts = [
    system.trackerCount > 0
      ? t("reporting.systems.trackers", { count: system.trackerCount })
      : null,
    system.stringCount > 0
      ? t("reporting.systems.strings", { count: system.stringCount })
      : null,
  ].filter((part) => part !== null);
  return (
    <TableRow>
      <TableCell>
        <Link
          className="font-semibold text-primary hover:underline"
          to={`/systems/${system.id}`}
        >
          {system.name}
        </Link>
        <span className="block max-w-44 text-xs whitespace-normal text-muted-foreground sm:max-w-72">
          {[system.timezone, system.locationLabel].filter(Boolean).join(" · ")}
        </span>
      </TableCell>
      <TableCell className="font-semibold tabular-nums">
        {formatCapacity(system.capacityWatts, locale)}
      </TableCell>
      <TableCell>
        <span className="font-semibold">
          {t("reporting.systems.inverters", { count: system.inverterCount })}
        </span>
        <span className="block max-w-40 text-xs whitespace-normal text-muted-foreground">
          {parts.length > 0
            ? parts.join(" · ")
            : t("reporting.systems.noTrackers")}
        </span>
      </TableCell>
      <TableCell>
        {system.dataSourceNames.length > 0
          ? system.dataSourceNames.join(", ")
          : t("reporting.systems.noSource")}
        {system.lastSeenEpochMillis === null ? null : (
          <span className="block max-w-40 text-xs whitespace-normal text-muted-foreground">
            {t("reporting.systems.lastReading", {
              time: formatInstant(
                system.lastSeenEpochMillis,
                locale,
                system.timezone,
              ),
            })}
          </span>
        )}
      </TableCell>
      <TableCell>
        <SystemStatusBadge
          dataState={system.dataState}
          lifecycle={system.lifecycle}
        />
      </TableCell>
      <TableCell>
        <div className="flex gap-1.5">
          <Button asChild size="sm" variant="ghost">
            <Link to={`/systems/${system.id}`}>{t("system.tabs.charts")}</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to={`/systems/${system.id}/settings`}>
              {t("system.tabs.settings")}
            </Link>
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
