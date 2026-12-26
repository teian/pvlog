import { PlantYieldToolbar } from "@/features/charts/components/PlantYieldToolbar";
import { PlantYieldStats } from "@/features/charts/components/PlantYieldStats";
import { PlantYieldPlot } from "@/features/charts/components/PlantYieldPlot";
import { HistoricalCharts } from "@/features/charts/components/HistoricalCharts";
import { PlantInverterBreakdown } from "@/features/charts/components/PlantInverterBreakdown";
import { type PlantWeatherPoint } from "@/features/charts/components/PlantYieldChart";
import { PlantYieldTable } from "@/features/charts/components/PlantYieldTable";
import {
  usePlantYield,
  type YieldDevice,
} from "@/features/charts/hooks/usePlantYield";
import { downloadBlob } from "@/features/charts/utils/downloadBlob";
import {
  plantDate,
  shiftPlantPeriod,
  type PlantPeriod,
} from "@/features/charts/utils/plantPeriod";
import { Button, SegmentedControl, ViewerPanel } from "@/shared/components";
import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

/** Production implementation of the demo's plant-data viewer. */
export function PlantYieldViewer({
  systemId,
  timezone,
  devices,
  lastReading,
  weatherPoints,
}: {
  systemId: string;
  timezone: string;
  devices: YieldDevice[];
  lastReading?: number;
  weatherPoints: PlantWeatherPoint[];
}) {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [period, setPeriod] = useState<PlantPeriod>("day");
  const [view, setView] = useState<"chart" | "table">("chart");
  const [weather, setWeather] = useState(true);
  const [compare, setCompare] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState(
    () => params.get("device") ?? "all",
  );
  const today = plantDate(Date.now(), timezone);
  const requestedDate = params.get("date");
  const date =
    requestedDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) &&
    !Number.isNaN(Date.parse(requestedDate)) &&
    requestedDate <= today
      ? requestedDate
      : lastReading === undefined || lastReading > Date.now()
        ? today
        : plantDate(lastReading, timezone);
  const deviceId = devices.some((device) => device.id === selectedDevice)
    ? selectedDevice
    : "all";
  const data = usePlantYield({
    systemId,
    date,
    period,
    timezone,
    deviceId,
    devices,
    weather,
  });
  const current =
    shiftPlantPeriod(date, period, 0) === shiftPlantPeriod(today, period, 0);
  const day = period === "day";
  const periodWeather = weatherPoints.filter(
    (point) =>
      point.intervalStartEpochMillis >= data.window.startEpochMillis &&
      point.intervalStartEpochMillis < data.window.endEpochMillis,
  );
  const selectDate = (next: string) =>
    setParams((previous) => {
      const out = new URLSearchParams(previous);
      out.set("date", next);
      return out;
    });
  const dateFormatter = new Intl.DateTimeFormat(i18n.language, {
    timeZone: timezone,
    dateStyle: "long",
  });
  const title = day
    ? dateFormatter.format(data.window.startEpochMillis)
    : period === "week"
      ? dateFormatter.formatRange(
          data.window.startEpochMillis,
          data.window.endEpochMillis - 1,
        )
      : new Intl.DateTimeFormat(i18n.language, {
          timeZone: timezone,
          year: "numeric",
          ...(period === "month" ? { month: "long" } : {}),
        }).format(data.window.startEpochMillis);
  const subtitle = day
    ? new Intl.DateTimeFormat(i18n.language, {
        timeZone: timezone,
        weekday: "long",
      }).format(data.window.startEpochMillis)
    : t(`plantData.subtitle.${period}`);
  const exportCsv = () => {
    const lines = [
      day
        ? "timestamp;power_w;energy_kwh;cumulative_kwh"
        : "timestamp;energy_kwh",
      ...data.rows
        .filter((row) => row.power !== null || row.energy !== null)
        .map((row) =>
          [
            new Date(row.timestamp).toISOString(),
            ...(day
              ? [row.power ?? "", row.energy ?? "", row.cumulative ?? ""]
              : [row.energy ?? ""]),
          ].join(";"),
        ),
    ];
    downloadBlob(
      new Blob(["\uFEFF" + lines.join("\r\n")], {
        type: "text/csv;charset=utf-8",
      }),
      `pvlog-${period}-${date}.csv`,
    );
  };
  return (
    <div className="flex flex-col gap-3">
      <ViewerPanel flush>
        <PlantYieldToolbar
          devices={devices}
          deviceId={deviceId}
          setSelectedDevice={setSelectedDevice}
          period={period}
          setPeriod={setPeriod}
          date={date}
          today={today}
          current={current}
          selectDate={selectDate}
          title={title}
          subtitle={subtitle}
          lastReading={lastReading}
          timezone={timezone}
        />
        <PlantYieldStats
          data={data}
          period={period}
          current={current}
          timezone={timezone}
        />
        {view === "table" ? (
          <div className="px-4 py-3 sm:px-5">
            <PlantYieldTable
              rows={data.rows}
              period={period}
              timezone={timezone}
            />
          </div>
        ) : (
          <PlantYieldPlot
            data={data}
            period={period}
            timezone={timezone}
            compare={compare}
            setCompare={setCompare}
            weather={weather}
            setWeather={setWeather}
            periodWeather={periodWeather}
            onSelectDate={(timestamp) => {
              selectDate(plantDate(timestamp, timezone));
              setPeriod(period === "year" ? "month" : "day");
            }}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 sm:px-5">
          <SegmentedControl
            ariaLabel={t("charts.viewLabel")}
            options={[
              { value: "chart", label: t("charts.view.chart") },
              { value: "table", label: t("charts.view.table") },
            ]}
            value={view}
            onValueChange={setView}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={
              !data.rows.some(
                (row) => row.energy !== null || row.power !== null,
              )
            }
            onClick={exportCsv}
          >
            <DownloadIcon data-icon="inline-start" />
            {t("charts.export.csv")}
          </Button>
        </div>
      </ViewerPanel>
      <PlantInverterBreakdown
        systemId={systemId}
        date={date}
        title={title}
        data={data}
        day={day}
      />
      <details
        className="rounded-lg border border-border bg-card px-4 py-3 text-sm"
        onToggle={(event) => setAdvanced(event.currentTarget.open)}
      >
        <summary className="cursor-pointer font-semibold">
          {t("plantData.additional")}
        </summary>
        {advanced ? (
          <div className="mt-3">
            <HistoricalCharts systemId={systemId} timezone={timezone} />
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">
            {t("plantData.additionalDescription")}
          </p>
        )}
      </details>
    </div>
  );
}
