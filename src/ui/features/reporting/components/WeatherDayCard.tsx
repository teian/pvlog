import type {
  WeatherCondition,
  WeatherDay,
} from "@/features/reporting/utils/weatherDays";
import {
  formatCalendarDate,
  formatEnergy,
  formatPercent,
  formatQuantity,
} from "@/shared/lib/format";
import { cn } from "@/shared/lib/utils";
import {
  CloudIcon,
  CloudSunIcon,
  CloudyIcon,
  HelpCircleIcon,
  SunIcon,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";

const ICONS: Record<WeatherCondition, LucideIcon> = {
  sunny: SunIcon,
  partlyCloudy: CloudSunIcon,
  cloudy: CloudIcon,
  overcast: CloudyIcon,
  unknown: HelpCircleIcon,
};

/**
 * Summarizes one forecast day and opens its hours.
 *
 * @param props - Component properties.
 * @param props.active - Whether the day's hours are shown.
 * @param props.day - Forecast of the day.
 * @param props.onSelect - Shows the day's hours.
 * @returns The selectable card.
 */
export function WeatherDayCard({
  active,
  day,
  onSelect,
}: {
  active: boolean;
  day: WeatherDay;
  onSelect: () => void;
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const Icon = ICONS[day.condition];
  // The tint of the chosen card is too dark for muted text.
  const secondary = active ? "text-foreground/80" : "text-muted-foreground";
  return (
    <button
      aria-pressed={active}
      className={cn(
        "grid gap-1 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        active ? "border-primary bg-accent/50" : "hover:bg-muted/40",
      )}
      onClick={onSelect}
      type="button"
    >
      <span
        className={cn(
          "flex items-center justify-between text-xs font-medium",
          secondary,
        )}
      >
        {formatCalendarDate(day.date, locale, {
          weekday: "long",
          day: "numeric",
          month: "short",
        })}
        <Icon
          aria-hidden="true"
          className={cn("size-5", day.condition === "sunny" && "text-brand")}
        />
      </span>
      <span className="flex items-baseline gap-1.5">
        <strong className="text-xl tabular-nums">
          {formatQuantity(day.highestCelsius, "°C", locale, 0)}
        </strong>
        <span className={cn("text-xs tabular-nums", secondary)}>
          {formatQuantity(day.lowestCelsius, "°C", locale, 0)}
        </span>
      </span>
      <span className={cn("text-xs", secondary)}>
        {t("reporting.weather.cloudSummary", {
          condition: t(`reporting.weather.condition.${day.condition}`),
          share: formatPercent(day.cloudCover, locale, 0),
        })}
      </span>
      <span className="text-xs">
        {t("reporting.weather.predicted")}{" "}
        <strong className="tabular-nums">
          {formatEnergy(day.energyWh, locale)}
        </strong>
      </span>
    </button>
  );
}
