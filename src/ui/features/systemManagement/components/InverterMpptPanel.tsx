import type { ManagedInverter } from "@/features/systemManagement/types/systemManagement.types";
import type { InverterChannel } from "@/features/systemManagement/hooks/useInverterMeasurements";
import {
  measurementValue,
  channelEnding,
} from "@/features/systemManagement/utils/inverterMeasurements";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  SegmentedControl,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ViewerPanel,
} from "@/shared/components";
import { formatNumber, formatQuantity } from "@/shared/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

const MODES = ["power", "voltage", "current"] as const;
const UNITS = { power: "W", voltage: "V", current: "A" };

/** MPPT chart and synchronized power, voltage and current readings. */
export function InverterMpptPanel({
  channels,
  loading,
  timestamps,
  selected,
  onSelect,
  timezone,
  device,
}: {
  channels: InverterChannel[];
  loading: boolean;
  timestamps: number[];
  selected: number;
  onSelect: (index: number) => void;
  timezone: string;
  device: ManagedInverter;
}) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<(typeof MODES)[number]>("power");
  const unit = UNITS[mode];
  const trackerChannels = channels.filter(
    (channel) => channel.kind === "tracker" || channel.kind === "string",
  );
  const grouped = new Map<string, InverterChannel[]>();
  for (const channel of trackerChannels) {
    const list = grouped.get(channel.target) ?? [];
    list.push(channel);
    grouped.set(channel.target, list);
  }
  for (const tracker of device.trackers) {
    const name = `MPPT ${tracker.number}`;
    if (
      !grouped.has(name) &&
      ![...grouped.keys()].some((key) => key.startsWith(`${name} · `))
    )
      grouped.set(name, []);
  }
  const groups = [...grouped];
  const stringNames = (name: string) =>
    device.strings
      .filter((string) => name === `MPPT ${string.tracker}`)
      .map((string) => string.name)
      .join(" · ");
  const time = (timestamp: number) =>
    new Intl.DateTimeFormat(i18n.language, {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
    }).format(timestamp);
  const data = timestamps.map((timestamp) => ({
    timestamp,
    ...Object.fromEntries(
      groups.map(([, items], index) => [
        `tracker${index}`,
        measurementValue(channelEnding(items, `.${mode}`), timestamp),
      ]),
    ),
  }));
  const fmt = (value: number | null, unit: string) =>
    formatQuantity(value, unit, i18n.language, 2);
  return (
    <ViewerPanel
      flush
      title={t("fleet.mppt")}
      description={t("tabsDesign.mpptDescription")}
      actions={
        <SegmentedControl
          ariaLabel={t("charts.fieldLabel")}
          options={MODES.map((value) => ({
            value,
            label: t(`tabsDesign.${value}`),
          }))}
          value={mode}
          onValueChange={setMode}
        />
      }
    >
      <div className="flex flex-col gap-3 px-4 py-3">
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {groups.map(([name], index) => (
            <span className="inline-flex items-center gap-1.5" key={name}>
              <i
                className="size-2.5 rounded-sm"
                style={{ background: `var(--chart-${(index % 5) + 1})` }}
              />
              {name}
              {stringNames(name) ? ` · ${stringNames(name)}` : ""}
            </span>
          ))}
        </div>
        <p className="ml-9 text-[11px] text-muted-foreground">
          {`${t(`tabsDesign.${mode}`)} (${unit})`}
        </p>
        {groups.length && data.length ? (
          <ChartContainer
            className="aspect-auto h-[210px] w-full"
            config={Object.fromEntries(
              groups.map(([name], index) => [
                `tracker${index}`,
                { label: name, color: `var(--chart-${(index % 5) + 1})` },
              ]),
            )}
          >
            <LineChart
              accessibilityLayer
              data={data}
              margin={{ top: 12, right: 12, bottom: 8, left: 0 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="timestamp"
                tickFormatter={time}
                axisLine={false}
                tickLine={false}
                interval={Math.max(0, Math.floor(timestamps.length / 8) - 1)}
              />
              <YAxis
                width={48}
                axisLine={false}
                tickLine={false}
                tickCount={5}
                tickFormatter={(value) =>
                  formatNumber(Number(value), i18n.language)
                }
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(value) => time(Number(value))}
                    valueFormatter={(value) => fmt(Number(value), unit)}
                  />
                }
              />
              {timestamps[selected] !== undefined ? (
                <ReferenceLine
                  x={timestamps[selected]}
                  stroke="var(--muted-foreground)"
                  strokeDasharray="3 3"
                />
              ) : null}
              {groups.map(([name], index) => (
                <Line
                  key={name}
                  dataKey={`tracker${index}`}
                  stroke={`var(--color-tracker${index})`}
                  dot={false}
                  strokeWidth={2.5}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ChartContainer>
        ) : (
          <p className="flex h-[210px] items-center justify-center text-sm text-muted-foreground">
            {loading ? t("reporting.loading") : t("charts.noData")}
          </p>
        )}
        <label className="flex items-center gap-2 text-xs">
          {t("tabsDesign.measurementTime")}
          <input
            className="min-w-24 flex-1 accent-primary"
            type="range"
            min={0}
            max={Math.max(0, timestamps.length - 1)}
            value={selected}
            disabled={!timestamps.length}
            onChange={(event) => onSelect(Number(event.target.value))}
          />
          <strong>
            {timestamps[selected] === undefined
              ? "—"
              : time(timestamps[selected])}
          </strong>
        </label>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("tabsDesign.mpptString")}</TableHead>
            <TableHead>{t("tabsDesign.dcPower")}</TableHead>
            <TableHead>{t("tabsDesign.dcVoltage")}</TableHead>
            <TableHead>{t("tabsDesign.dcCurrent")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map(([name, items]) => (
            <TableRow key={name}>
              <TableCell>
                <strong>{name}</strong>
                {stringNames(name) ? (
                  <p className="text-xs text-muted-foreground">
                    {stringNames(name)}
                  </p>
                ) : null}
              </TableCell>
              {MODES.map((quantity) => (
                <TableCell key={quantity}>
                  {fmt(
                    measurementValue(
                      channelEnding(items, `.${quantity}`),
                      timestamps[selected],
                    ),
                    UNITS[quantity],
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ViewerPanel>
  );
}
