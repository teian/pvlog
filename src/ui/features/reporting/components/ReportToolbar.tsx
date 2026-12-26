import { useSystemOverviews } from "@/features/reporting/hooks/useReporting";
import type { ReportPeriod } from "@/features/reporting/hooks/useSelectedPeriod";
import { SelectInput } from "@/shared/components";
import { useTranslation } from "react-i18next";

/** Calendar years offered by the period selection. */
export interface PeriodSelection {
  period: ReportPeriod;
  onSelect: (period: ReportPeriod) => void;
  /** Years with values, newest first. */
  years: number[];
  /** Year that is still running, when it is among the offered ones. */
  runningYear: number;
}

interface ReportToolbarProps {
  systemIds: string[];
  systemId: string;
  onSelectSystem: (systemId: string) => void;
  /** Omitted for reports without a period. */
  periods?: PeriodSelection | undefined;
  /** What the shown values are based on. */
  summary?: string | undefined;
}

/**
 * Lets the reader pick the system and the period a report describes.
 *
 * The system selection is left out for a single visible system, because the
 * report already describes it unambiguously.
 *
 * @param props - Selections and the line that says what the values rest on.
 * @returns The toolbar between the page header and the first panel.
 */
export function ReportToolbar({
  systemIds,
  systemId,
  onSelectSystem,
  periods,
  summary,
}: ReportToolbarProps) {
  const { t } = useTranslation();
  const overviews = useSystemOverviews(systemIds);
  const systemName = (index: number, id: string) => {
    const overview = overviews[index]?.data;
    const name = overview?.name ?? id;
    return overview?.lifecycle === "archived"
      ? t("reporting.systemSelector.archived", { name })
      : name;
  };
  if (systemIds.length < 2 && !periods && !summary) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {systemIds.length > 1 ? (
          <label className="flex min-w-0 items-center gap-2 text-xs">
            {t("reporting.systemSelector.label")}
            <SelectInput
              className="h-8 w-auto max-w-56"
              onChange={(event) => {
                onSelectSystem(event.target.value);
              }}
              value={systemId}
            >
              {systemIds.map((id, index) => (
                <option key={id} value={id}>
                  {systemName(index, id)}
                </option>
              ))}
            </SelectInput>
          </label>
        ) : null}
        {periods ? (
          <label className="flex items-center gap-2 text-xs">
            {t("reporting.period")}
            <SelectInput
              className="h-8 w-auto"
              onChange={(event) => {
                const { value } = event.target;
                periods.onSelect(value === "all" ? "all" : Number(value));
              }}
              value={String(periods.period)}
            >
              <option value="all">{t("reporting.allYears")}</option>
              {periods.years.map((year) => (
                <option key={year} value={year}>
                  {year === periods.runningYear
                    ? t("reporting.running", { period: year })
                    : year}
                </option>
              ))}
            </SelectInput>
          </label>
        ) : null}
      </div>
      {summary ? (
        <span className="text-xs text-muted-foreground">{summary}</span>
      ) : null}
    </div>
  );
}
