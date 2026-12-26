import { plantDate } from "@/features/charts/utils/plantPeriod";
import { InverterAcPanel } from "@/features/systemManagement/components/InverterAcPanel";
import {
  acEnergy,
  acPower,
  batteryReading,
  channelEnding,
  measurementValue,
} from "@/features/systemManagement/utils/inverterMeasurements";
import { InverterMpptPanel } from "@/features/systemManagement/components/InverterMpptPanel";
import { useInverterMeasurements } from "@/features/systemManagement/hooks/useInverterMeasurements";
import { InverterEvents } from "@/features/systemManagement/components/InverterEvents";
import { useInverters } from "@/features/systemManagement/hooks/useSystemManagement";
import {
  Button,
  Input,
  SelectInput,
  StatsGrid,
  Badge,
  ViewerPanel,
} from "@/shared/components";
import {
  formatNumber,
  formatQuantity,
  MISSING_VALUE,
} from "@/shared/lib/format";
import { useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

/** Displays the inverter and tracker measurement channels bound to the selected device. */
export function InverterMeasurements({
  systemId,
  readOnly,
  timezone,
  lastReading,
}: {
  systemId: string;
  readOnly: boolean;
  timezone: string;
  lastReading?: number;
}) {
  const { t, i18n } = useTranslation();
  const inverters = useInverters(systemId);
  const [params, setParams] = useSearchParams();
  const selected = params.get("device") ?? "";
  const today = plantDate(Date.now(), timezone);
  const requested = params.get("date");
  const day =
    requested &&
    /^\d{4}-\d{2}-\d{2}$/.test(requested) &&
    !Number.isNaN(Date.parse(requested)) &&
    requested <= today
      ? requested
      : plantDate(Math.min(lastReading ?? Date.now(), Date.now()), timezone);
  const device =
    inverters.data?.find((item) => item.id === selected) ?? inverters.data?.[0];
  const { channels, from, to, loading, error } = useInverterMeasurements(
    systemId,
    device,
    day,
    timezone,
  );
  const fmt = (value: number | null, digits = 2) =>
    formatNumber(value, i18n.language, digits);
  const acChannels = channels.filter((channel) => channel.kind === "inverter");
  const timestamps = [
    ...new Set(
      channels.flatMap((channel) =>
        channel.buckets.map((bucket) => bucket.startEpochMillis),
      ),
    ),
  ].toSorted((a, b) => a - b);
  const [selectedPoint, setSelectedPoint] = useState<number>();
  const index = Math.min(
    selectedPoint ?? Math.max(0, timestamps.length - 1),
    Math.max(0, timestamps.length - 1),
  );
  const timestamp = timestamps[index];
  const powers = timestamps.flatMap((time) => {
    const value = acPower(acChannels, time);
    return value === null ? [] : [value];
  });
  const energy = acEnergy(acChannels);
  const totalChannel = channelEnding(acChannels, ".ac.power");
  const peaks =
    totalChannel?.buckets.flatMap((bucket) =>
      bucket.maximum === undefined
        ? []
        : [bucket.maximum / 10 ** totalChannel.scale],
    ) ?? [];
  const peak = peaks.length
    ? Math.max(...peaks)
    : powers.length
      ? Math.max(...powers)
      : null;
  const configuredStrings =
    device?.strings.filter((string) => string.totalPeakPowerWatts != null) ??
    [];
  const capacity =
    configuredStrings.length &&
    configuredStrings.length === device?.strings.length
      ? configuredStrings.reduce(
          (sum, string) => sum + (string.totalPeakPowerWatts ?? 0),
          0,
        ) / 1000
      : null;
  const lifetimeChannel = channelEnding(acChannels, ".energy.lifetime");
  const lifetime = lifetimeChannel?.buckets.at(-1)?.maximum;
  const value = (measurement: number | null, unit: string) =>
    formatQuantity(measurement, unit, i18n.language, 2);
  if (inverters.isPending) return <p>{t("reporting.loading")}</p>;
  if (inverters.isError)
    return <p role="alert">{t("equipment.errors.loadDescription")}</p>;
  if (!device)
    return (
      <ViewerPanel title={t("system.tabs.inverters")}>
        <p className="text-sm text-muted-foreground">
          {t("equipment.empty.description")}
        </p>
        {!readOnly ? (
          <Button asChild size="sm" variant="outline">
            <Link to={`/systems/${systemId}/settings/equipment`}>
              {t("system.tabs.settings")}
            </Link>
          </Button>
        ) : null}
      </ViewerPanel>
    );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          <label className="flex items-center gap-2 text-xs">
            {t("system.tabs.inverters")}
            <SelectInput
              className="h-8 w-auto"
              value={device.id}
              onChange={(event) => {
                setParams({ device: event.target.value, date: day });
                setSelectedPoint(undefined);
              }}
            >
              {inverters.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="flex items-center gap-2 text-xs">
            {t("fleet.date")}
            <Input
              type="date"
              className="h-8 w-auto"
              max={today}
              value={day}
              onChange={(event) => {
                if (event.target.value) {
                  setParams({ device: device.id, date: event.target.value });
                  setSelectedPoint(undefined);
                }
              }}
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to={`/systems/${systemId}?date=${day}&device=${device.id}`}>
              {t("tabsDesign.inverterYield")}
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to={`/systems/${systemId}?date=${day}`}>
              {t("tabsDesign.wholeSystem")}{" "}
              <ChevronRightIcon data-icon="inline-end" />
            </Link>
          </Button>
        </div>
      </div>
      <ViewerPanel
        title={device.name}
        actions={
          timestamps.length ? (
            <Badge variant="success">
              {t("tabsDesign.measurementsRecorded")}
            </Badge>
          ) : null
        }
        description={[device.manufacturer, device.model, device.serialReference]
          .filter(Boolean)
          .join(" · ")}
      >
        <StatsGrid
          items={[
            {
              label: t("tabsDesign.acEnergy"),
              value: fmt(energy),
              unit: "kWh",
              accent: true,
              detail: t("plantData.period.day"),
            },
            {
              label: t("tabsDesign.acPeak"),
              value: fmt(peak, 0),
              unit: "W",
              detail: t("plantData.highestInterval"),
            },
            {
              label: t("tabsDesign.assignedPower"),
              value: fmt(capacity || null),
              unit: "kWp",
            },
            {
              label: t("fleet.trackers"),
              value: String(device.trackers.length),
              detail: t("tabsDesign.assignedStrings", {
                count: new Set(
                  device.strings
                    .map((string) => string.tracker)
                    .filter((tracker) => tracker !== null),
                ).size,
              }),
            },
          ]}
        />
      </ViewerPanel>
      {error ? <p role="alert">{t("charts.loadErrorDescription")}</p> : null}
      <div className="grid gap-3 xl:grid-cols-2">
        <InverterMpptPanel
          channels={channels}
          loading={loading}
          timestamps={timestamps}
          selected={index}
          onSelect={setSelectedPoint}
          timezone={timezone}
          device={device}
        />
        <InverterAcPanel channels={acChannels} timestamp={timestamp} />
        <ViewerPanel
          title={t("tabsDesign.deviceInformation")}
          description={t("tabsDesign.hardwareDescription")}
          actions={
            !readOnly ? (
              <Button asChild size="sm" variant="outline">
                <Link to={`/systems/${systemId}/settings/equipment`}>
                  {t("tabsDesign.editAssignment")}
                </Link>
              </Button>
            ) : null
          }
        >
          <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
            {[
              [t("systemManagement.wizard.firmware"), device.firmwareVersion],
              [
                t("tabsDesign.operatingTime"),
                value(
                  measurementValue(
                    channelEnding(acChannels, ".operating_time"),
                  ) === null
                    ? null
                    : measurementValue(
                        channelEnding(acChannels, ".operating_time"),
                      )! / 3600,
                  "h",
                ),
              ],
              [
                t("tabsDesign.feedInTime"),
                value(
                  measurementValue(
                    channelEnding(acChannels, ".feed_in_time"),
                  ) === null
                    ? null
                    : measurementValue(
                        channelEnding(acChannels, ".feed_in_time"),
                      )! / 3600,
                  "h",
                ),
              ],
              [
                t("tabsDesign.deviceTemperature"),
                value(
                  measurementValue(channelEnding(acChannels, ".temperature")),
                  "°C",
                ),
              ],
              [
                t("tabsDesign.signal"),
                value(
                  measurementValue(channelEnding(acChannels, ".signal")),
                  "‰",
                ),
              ],
              [
                t("tabsDesign.gridRelay"),
                (() => {
                  const code = measurementValue(
                    channelEnding(acChannels, ".grid_relay"),
                  );
                  return code === 51
                    ? t("tabsDesign.relayClosed")
                    : code === 311
                      ? t("tabsDesign.relayOpen")
                      : MISSING_VALUE;
                })(),
              ],
              [
                t("tabsDesign.battery"),
                batteryReading(acChannels, i18n.language),
              ],
              [
                t("tabsDesign.lifetimeYield"),
                value(
                  lifetime === undefined || !lifetimeChannel
                    ? null
                    : lifetime / 10 ** lifetimeChannel.scale / 1000,
                  "kWh",
                ),
              ],
            ].map(([label, reading]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-semibold">{reading ?? MISSING_VALUE}</dd>
              </div>
            ))}
          </dl>
        </ViewerPanel>
        <InverterEvents
          systemId={systemId}
          inverterId={device.id}
          from={from}
          timezone={timezone}
          to={to}
        />
      </div>
      <details className="rounded-lg border bg-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-semibold">
          {t("tabsDesign.assignmentTitle")}
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          {t("tabsDesign.assignmentDescription")}
        </p>
      </details>
    </div>
  );
}
