import { DATA_STATES, DataStateBadge } from "@/entities/system";
import {
  Button,
  SelectInput,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ViewerPanel,
} from "@/shared/components";
import {
  formatCapacity,
  formatInstant,
  formatPower,
  formatQuantity,
} from "@/shared/lib/format";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { FleetStatusLine } from "./FleetStatusLine";
import type { FleetPeriod, FleetSystem } from "./useFleetOverview";

/**
 * Lists the active systems with status, power, yield and last reading.
 *
 * @param props - Component properties.
 * @param props.period - Period of the yield.
 * @param props.systems - Active systems.
 * @returns The systems panel.
 */
export function FleetSystemsTable({
  period,
  systems,
}: {
  period: FleetPeriod;
  systems: FleetSystem[];
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const [filter, setFilter] = useState("all");
  const rows = systems.filter(
    ({ overview }) => filter === "all" || overview.dataState === filter,
  );
  return (
    <ViewerPanel
      actions={
        <label className="flex items-center gap-2 text-xs">
          {t("reporting.systems.status")}
          <SelectInput
            className="h-8 w-auto"
            onChange={(event) => {
              setFilter(event.target.value);
            }}
            value={filter}
          >
            <option value="all">{t("reporting.systems.allStatuses")}</option>
            {DATA_STATES.map((state) => (
              <option key={state} value={state}>
                {t(`system.dataState.${state}`)}
              </option>
            ))}
          </SelectInput>
        </label>
      }
      description={t("fleet.systemsDescription")}
      flush
      title={t("fleet.systems", { count: systems.length })}
    >
      <FleetStatusLine systems={systems} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("reporting.systems.name")}</TableHead>
            <TableHead>{t("reporting.systems.status")}</TableHead>
            <TableHead>{t("fleet.power")}</TableHead>
            <TableHead>{t(`fleet.energyIn.${period}`)}</TableHead>
            <TableHead>{t("fleet.latest")}</TableHead>
            <TableHead>{t("reporting.systems.actions")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6}>
                {t("reporting.systems.noMatch")}
              </TableCell>
            </TableRow>
          ) : (
            rows.map(({ energyKwh, overview, powerWatts }) => (
              <TableRow key={overview.id}>
                <TableCell>
                  <strong className="block font-semibold">
                    {overview.name}
                  </strong>
                  <span className="text-xs text-muted-foreground">
                    {formatCapacity(overview.capacityWatts, locale)}
                  </span>
                </TableCell>
                <TableCell>
                  <DataStateBadge state={overview.dataState} />
                </TableCell>
                <TableCell className="font-semibold tabular-nums">
                  {formatPower(powerWatts, locale)}
                </TableCell>
                <TableCell className="font-semibold tabular-nums">
                  {formatQuantity(energyKwh, "kWh", locale)}
                </TableCell>
                <TableCell>
                  {formatInstant(
                    overview.lastSeenEpochMillis,
                    locale,
                    overview.timezone,
                  )}
                </TableCell>
                <TableCell>
                  <Button asChild size="sm" variant="ghost">
                    <Link
                      aria-label={t("fleet.detailsOf", { name: overview.name })}
                      to={`/systems/${overview.id}`}
                    >
                      {t("fleet.details")}
                      <ChevronRightIcon data-icon="inline-end" />
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </ViewerPanel>
  );
}
