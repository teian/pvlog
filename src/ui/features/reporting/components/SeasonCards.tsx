import {
  energyValue,
  SEASONS,
  type SeasonEnergy,
  type SeasonKey,
  type SeasonMode,
} from "@/features/reporting/utils/seasonalPeriods";
import {
  formatEnergy,
  formatMonth,
  formatNumber,
  MISSING_VALUE,
} from "@/shared/lib/format";
import {
  LeafIcon,
  SnowflakeIcon,
  SproutIcon,
  SunIcon,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";

const ICONS: Record<SeasonKey, LucideIcon> = {
  winter: SnowflakeIcon,
  spring: SproutIcon,
  summer: SunIcon,
  autumn: LeafIcon,
};

/**
 * Shows one card per meteorological season.
 *
 * @param props - Component properties.
 * @param props.mode - Average per measured day or sum.
 * @param props.seasons - Totals per season.
 * @returns The four cards.
 */
export function SeasonCards({
  mode,
  seasons,
}: {
  mode: SeasonMode;
  seasons: SeasonEnergy[];
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const largest = Math.max(
    1,
    ...seasons.map((season) => energyValue(season, mode) ?? 0),
  );
  const secondary = (season: SeasonEnergy) => {
    if (season.measuredDays === 0) return MISSING_VALUE;
    const other = mode === "average" ? "total" : "average";
    return t(`reporting.seasonal.secondary.${other}`, {
      energy: formatEnergy(energyValue(season, other), locale),
    });
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {seasons.map((season) => {
        const definition = SEASONS.find((entry) => entry.key === season.season);
        const Icon = ICONS[season.season];
        const value = energyValue(season, mode);
        return (
          <div
            className="flex flex-col gap-2 rounded-lg border border-t-4 border-border p-3"
            key={season.season}
            style={{ borderTopColor: definition?.color }}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {t(`reporting.seasonal.seasons.${season.season}`)}
              </h3>
              <Icon
                aria-hidden="true"
                className="size-4 text-muted-foreground"
              />
            </div>
            <span className="text-xs text-muted-foreground">
              {definition?.months
                .map((month) => formatMonth(month, locale, "short"))
                .join(" · ")}
            </span>
            <span className="text-xl font-bold tabular-nums">
              {formatEnergy(value, locale)}
            </span>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full"
                style={{
                  background: definition?.color,
                  width: `${String(((value ?? 0) / largest) * 100)}%`,
                }}
              />
            </div>
            <div className="flex flex-wrap justify-between gap-x-2 text-xs text-muted-foreground">
              <span>
                {t("reporting.measuredDays", {
                  count: season.measuredDays,
                  value: formatNumber(season.measuredDays, locale),
                })}
              </span>
              <span className="tabular-nums">{secondary(season)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
