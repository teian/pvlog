import { StatsGrid } from "@/shared/components";
import {
  formatCapacity,
  formatNumber,
  formatPower,
  formatQuantity,
} from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import type { FleetSystem } from "./useFleetOverview";

/** Adds the known values; null when none is known. */
function sumKnown(values: (number | null)[]): number | null {
  const known = values.filter((value) => value !== null);
  return known.length > 0 ? known.reduce((sum, value) => sum + value, 0) : null;
}

/**
 * Shows yield, power, capacity and data freshness of all active systems.
 *
 * @param props - Component properties.
 * @param props.incomplete - Whether measured values are missing in the period.
 * @param props.systems - Active systems.
 * @returns The key figures.
 */
export function FleetStats({
  incomplete,
  systems,
}: {
  incomplete: boolean;
  systems: FleetSystem[];
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const count = systems.length;
  const inState = (state: string) =>
    systems.filter(({ overview }) => overview.dataState === state).length;
  const live = systems.filter(({ powerWatts }) => powerWatts !== null).length;
  const energy = sumKnown(systems.map((system) => system.energyKwh));
  return (
    <StatsGrid
      items={[
        {
          label: t("fleet.energy"),
          value: formatQuantity(energy, "kWh", locale),
          detail:
            energy === null
              ? t("fleet.noEnergy")
              : t(incomplete ? "fleet.partialShort" : "fleet.allSystems"),
          accent: true,
        },
        {
          label: t("fleet.power"),
          value: formatPower(
            sumKnown(systems.map((system) => system.powerWatts)),
            locale,
          ),
          detail:
            live === 0
              ? t("fleet.noLivePower")
              : t("fleet.livePower", { live, count }),
        },
        {
          label: t("reporting.systems.capacity"),
          value: formatCapacity(
            sumKnown(systems.map(({ overview }) => overview.capacityWatts)),
            locale,
          ),
          detail: t("fleet.activeSystems", { count }),
        },
        {
          label: t("fleet.current"),
          value: t("reporting.ofDays", {
            measured: formatNumber(inState("current"), locale),
            expected: formatNumber(count, locale),
          }),
          detail: t("fleet.dataStates", {
            stale: inState("stale"),
            none: inState("none"),
          }),
        },
      ]}
    />
  );
}
