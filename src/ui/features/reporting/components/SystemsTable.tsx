import type { SystemOverview } from "@/features/reporting/api/reportingApi";
import { SystemsTableRow } from "@/features/reporting/components/SystemsTableRow";
import { SystemsToolbar } from "@/features/reporting/components/SystemsToolbar";
import {
  DEFAULT_SYSTEMS_QUERY,
  filterSystems,
} from "@/features/reporting/utils/systemsList";
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ViewerPanel,
} from "@/shared/components";
import { useState } from "react";
import { useTranslation } from "react-i18next";

const COLUMNS = [
  "name",
  "capacity",
  "equipment",
  "dataSource",
  "status",
  "actions",
] as const;

/**
 * Lists the systems with search, status filter and order.
 *
 * @param props - Component properties.
 * @param props.systems - Systems visible to the session.
 * @returns The systems panel.
 */
export function SystemsTable({ systems }: { systems: SystemOverview[] }) {
  const { i18n, t } = useTranslation();
  const [query, setQuery] = useState(DEFAULT_SYSTEMS_QUERY);
  const rows = filterSystems(systems, query, i18n.language);
  const active = systems.filter(
    (system) => system.lifecycle === "active",
  ).length;
  const changed =
    query.search !== "" ||
    query.status !== DEFAULT_SYSTEMS_QUERY.status ||
    query.sort !== DEFAULT_SYSTEMS_QUERY.sort;
  return (
    <ViewerPanel
      actions={<SystemsToolbar onChange={setQuery} query={query} />}
      description={t("reporting.systems.shown", {
        count: systems.length,
        shown: rows.length,
      })}
      flush
      title={t("reporting.systems.cardTitle")}
    >
      <Table>
        <TableHeader>
          <TableRow>
            {COLUMNS.map((column) => (
              <TableHead key={column}>
                {t(`reporting.systems.${column}`)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={COLUMNS.length}>
                {t("reporting.systems.noMatch")}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((system) => (
              <SystemsTableRow key={system.id} system={system} />
            ))
          )}
        </TableBody>
      </Table>
      <div className="flex min-h-13 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
        <span>
          {t("reporting.systems.lifecycleSummary", {
            active,
            archived: systems.length - active,
          })}
        </span>
        {changed ? (
          <Button
            onClick={() => {
              setQuery(DEFAULT_SYSTEMS_QUERY);
            }}
            size="sm"
            variant="outline"
          >
            {t("reporting.systems.reset")}
          </Button>
        ) : null}
      </div>
    </ViewerPanel>
  );
}
