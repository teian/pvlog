import type { SystemOverview } from "@/features/reporting/api/reportingApi";
import { attentionReason } from "@/features/reporting/utils/systemsList";
import { formatCapacity } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/**
 * Counts the active systems with their capacity and inverters.
 *
 * @param props - Component properties.
 * @param props.systems - Systems visible to the session.
 * @returns The figures above the systems list.
 */
export function SystemsSummary({ systems }: { systems: SystemOverview[] }) {
  const { i18n, t } = useTranslation();
  const active = systems.filter((system) => system.lifecycle === "active");
  const sum = (value: (system: SystemOverview) => number) =>
    active.reduce((total, system) => total + value(system), 0);
  const figures = [
    [String(active.length), t("reporting.systems.summary.active")],
    [
      formatCapacity(
        sum((system) => system.capacityWatts ?? 0),
        i18n.language,
      ),
      t("reporting.systems.summary.capacity"),
    ],
    [
      String(sum((system) => system.inverterCount)),
      t("reporting.systems.summary.inverters"),
    ],
    [
      String(active.filter((system) => attentionReason(system)).length),
      t("reporting.systems.summary.attention"),
    ],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:flex">
      {figures.map(([value, label]) => (
        <div className="flex flex-col-reverse gap-0.5" key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="text-xl font-bold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
