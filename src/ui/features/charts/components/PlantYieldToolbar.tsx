import type { YieldDevice } from "@/features/charts/hooks/usePlantYield";
import {
  plantDate,
  shiftPlantPeriod,
  PLANT_PERIODS,
  type PlantPeriod,
} from "@/features/charts/utils/plantPeriod";
import {
  Button,
  Input,
  SegmentedControl,
  SelectInput,
} from "@/shared/components";
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SunIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";

/** Inverter selection, calendar period and date navigation from the demo. */
export function PlantYieldToolbar({
  devices,
  deviceId,
  setSelectedDevice,
  period,
  setPeriod,
  date,
  today,
  current,
  selectDate,
  title,
  subtitle,
  lastReading,
  timezone,
}: {
  devices: YieldDevice[];
  deviceId: string;
  setSelectedDevice: (id: string) => void;
  period: PlantPeriod;
  setPeriod: (period: PlantPeriod) => void;
  date: string;
  today: string;
  current: boolean;
  selectDate: (date: string) => void;
  title: string;
  subtitle: string;
  lastReading?: number | undefined;
  timezone: string;
}) {
  const { t, i18n } = useTranslation();
  const day = period === "day";
  return (
    <>
      {" "}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-md bg-brand/10 text-brand">
            <SunIcon aria-hidden="true" />
          </span>
          <strong className="text-sm font-semibold">
            {t("charts.category.generation")}
          </strong>
          <SelectInput
            aria-label={t("system.tabs.inverters")}
            className="h-8 w-auto max-w-[16rem]"
            value={deviceId}
            onChange={(event) => setSelectedDevice(event.target.value)}
          >
            <option value="all">{t("plantData.allInverters")}</option>
            {devices.map((device) => (
              <option key={device.id} value={device.id}>
                {device.name}
              </option>
            ))}
          </SelectInput>
        </div>
        <SegmentedControl
          ariaLabel={t("charts.rangeLabel")}
          options={PLANT_PERIODS.map((value) => ({
            value,
            label: t(`plantData.period.${value}`),
          }))}
          value={period}
          onValueChange={setPeriod}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-3">
          <Button
            aria-label={t("fleet.previous")}
            onClick={() => selectDate(shiftPlantPeriod(date, period, -1))}
            size="icon-sm"
            variant="outline"
          >
            <ChevronLeftIcon />
          </Button>
          <div aria-live="polite">
            <div className="text-lg font-semibold tracking-tight">{title}</div>
            <div className="text-xs text-muted-foreground">
              {subtitle}
              {day &&
              lastReading !== undefined &&
              plantDate(lastReading, timezone) === date
                ? ` · ${t("plantData.lastReading", { time: new Intl.DateTimeFormat(i18n.language, { timeZone: timezone, timeStyle: "short" }).format(lastReading) })}`
                : ""}
            </div>
          </div>
          <Button
            aria-label={t("fleet.next")}
            disabled={current}
            onClick={() => selectDate(shiftPlantPeriod(date, period, 1))}
            size="icon-sm"
            variant="outline"
          >
            <ChevronRightIcon />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={current}
            onClick={() => selectDate(today)}
          >
            {t(`plantData.current.${period}`)}
          </Button>
          <div className="inline-flex items-center gap-1.5">
            <CalendarIcon
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
            <Input
              aria-label={t("fleet.date")}
              className="h-8 w-auto"
              type="date"
              max={today}
              value={date}
              onChange={(event) => {
                if (event.target.value) selectDate(event.target.value);
              }}
            />
          </div>
        </div>
      </div>
    </>
  );
}
