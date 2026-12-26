import type { WeatherReport } from "@/features/reporting/api/reportingApi";
import { ReportNotes } from "@/features/reporting/components/ReportNotes";
import { WeatherDayCard } from "@/features/reporting/components/WeatherDayCard";
import { WeatherHours } from "@/features/reporting/components/WeatherHours";
import {
  weatherDays,
  type WeatherDay,
} from "@/features/reporting/utils/weatherDays";
import { Button, SegmentedControl, ViewerPanel } from "@/shared/components";
import {
  formatCalendarDate,
  formatEnergy,
  type OptionalNumber,
} from "@/shared/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

const totalEnergy = (days: WeatherDay[]): OptionalNumber =>
  days.reduce<number | null>(
    (sum, day) => (day.energyWh === null ? sum : (sum ?? 0) + day.energyWh),
    null,
  );

/**
 * Shows the weather forecast of a system by day, with the hours of one day.
 *
 * @param props - Component properties.
 * @param props.report - Forecast with at least one hour.
 * @param props.timezone - Timezone of the system.
 * @returns Day selection, hourly values and an explanation.
 */
export function WeatherReportView({
  report,
  timezone,
}: {
  report: WeatherReport;
  timezone: string;
}) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState("");
  const [view, setView] = useState<"chart" | "table">("chart");
  const days = weatherDays(report.points, timezone);
  const day = days.find((entry) => entry.date === selected) ?? days[0];
  if (!day) return null;
  return (
    <>
      <ViewerPanel
        actions={
          <div className="text-right">
            <span className="block text-xs text-muted-foreground">
              {t("reporting.weather.totalPredicted", { count: days.length })}
            </span>
            <strong className="text-lg tabular-nums">
              {formatEnergy(totalEnergy(days), i18n.language)}
            </strong>
          </div>
        }
        description={t("reporting.weather.daysDescription")}
        title={t("reporting.weather.days")}
      >
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
          {days.map((entry) => (
            <WeatherDayCard
              active={entry.date === day.date}
              day={entry}
              key={entry.date}
              onSelect={() => {
                setSelected(entry.date);
              }}
            />
          ))}
        </div>
      </ViewerPanel>
      <ViewerPanel
        actions={
          <SegmentedControl
            ariaLabel={t("charts.viewLabel")}
            onValueChange={setView}
            options={[
              { value: "chart", label: t("charts.view.chart") },
              { value: "table", label: t("charts.view.table") },
            ]}
            value={view}
          />
        }
        description={t("reporting.weather.hoursDescription")}
        title={t("reporting.weather.hours", {
          day: formatCalendarDate(day.date, i18n.language, {
            weekday: "long",
            day: "numeric",
            month: "long",
          }),
        })}
      >
        <WeatherHours points={day.points} timezone={timezone} view={view} />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
          <span className="text-muted-foreground">
            {report.attribution ?? t("reporting.weather.noAttribution")}
          </span>
          <Button asChild size="sm" variant="outline">
            <Link to={`/systems/${report.systemId}/forecast`}>
              {t("reporting.weather.openForecast")}
            </Link>
          </Button>
        </div>
      </ViewerPanel>
      <ReportNotes
        notes={[
          t("reporting.weather.notes.condition"),
          t("reporting.weather.notes.energy"),
        ]}
        title={t("reporting.weather.notes.title")}
      />
    </>
  );
}
