import {
  PlantYieldChart,
  type PlantWeatherPoint,
} from "@/features/charts/components/PlantYieldChart";
import type { usePlantYield } from "@/features/charts/hooks/usePlantYield";
import type { PlantPeriod } from "@/features/charts/utils/plantPeriod";
import { Switch } from "@/shared/components";
import { SunIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** The generation plot, toggles, legend and data status. */
export function PlantYieldPlot({
  data,
  period,
  timezone,
  compare,
  setCompare,
  weather,
  setWeather,
  periodWeather,
  onSelectDate,
}: {
  data: ReturnType<typeof usePlantYield>;
  period: PlantPeriod;
  timezone: string;
  compare: boolean;
  setCompare: (value: boolean) => void;
  weather: boolean;
  setWeather: (value: boolean) => void;
  periodWeather: PlantWeatherPoint[];
  onSelectDate: (timestamp: number) => void;
}) {
  const { t } = useTranslation();
  const day = period === "day";
  return (
    <div className="px-4 py-3 sm:px-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <i className="size-2.5 rounded-sm bg-primary" />
            {day ? t("plantData.powerAxis") : t("plantData.energyAxis")}
          </span>
          {day ? (
            <span className="inline-flex items-center gap-1.5">
              <i className="size-2.5 rounded-sm bg-brand" />
              {t("plantData.cumulativeAxis")}
            </span>
          ) : null}
          {compare ? (
            <span className="inline-flex items-center gap-1.5">
              <i className="h-0.5 w-3 bg-muted-foreground" />
              {t("plantData.previous")}
            </span>
          ) : null}
          {weather ? (
            <span className="inline-flex items-center gap-1.5">
              <SunIcon className="size-3 text-brand" />
              {t("nav.weather")}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="flex items-center gap-2">
            <Switch checked={weather} onCheckedChange={setWeather} size="sm" />
            {t("plantData.showWeather")}
          </label>
          <label className="flex items-center gap-2">
            <Switch checked={compare} onCheckedChange={setCompare} size="sm" />
            {t(`plantData.compare.${period}`)}
          </label>
        </div>
      </div>
      <PlantYieldChart
        rows={data.rows}
        previous={data.previous}
        period={period}
        timezone={timezone}
        compare={compare}
        weather={weather}
        weatherPoints={periodWeather}
        previousOffset={
          data.window.startEpochMillis - data.previousWindow.startEpochMillis
        }
        onSelectDate={onSelectDate}
      />
      <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {data.loading
            ? t("reporting.loading")
            : data.error
              ? t("charts.loadErrorDescription")
              : data.resolution
                ? `${t(`charts.actualResolution.${data.resolution}`)} · ${data.partial ? t("fleet.partial") : t("plantData.buckets", { count: data.summary.count })}`
                : t("charts.noData")}
        </span>
        <span>
          {day ? t("plantData.chartHint") : t("plantData.drillHint")}
          {weather &&
          !periodWeather.length &&
          !data.rows.some((row) => row.temperature !== null)
            ? ` · ${t("plantData.noWeather")}`
            : ""}
        </span>
      </div>
    </div>
  );
}
