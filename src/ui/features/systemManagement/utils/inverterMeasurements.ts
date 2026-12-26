import type { InverterChannel } from "@/features/systemManagement/hooks/useInverterMeasurements";
import {
  formatPercent,
  formatQuantity,
  MISSING_VALUE,
} from "@/shared/lib/format";

/** Converts channel base units to the displayed SI unit. */
export function measurementValue(
  channel: InverterChannel | undefined,
  timestamp?: number,
): number | null {
  const bucket =
    timestamp === undefined
      ? channel?.buckets.at(-1)
      : channel?.buckets.find((item) => item.startEpochMillis === timestamp);
  if (!channel || bucket?.value == null) return null;
  return (
    bucket.value /
    10 ** channel.scale /
    (["mA", "mV", "mHz", "m°C"].includes(channel.unit) ? 1000 : 1)
  );
}
export function channelEnding(
  channels: InverterChannel[],
  ...suffixes: string[]
) {
  return suffixes
    .map((suffix) =>
      channels.find((channel) => channel.channelKey.endsWith(suffix)),
    )
    .find(Boolean);
}
export function acPower(channels: InverterChannel[], timestamp: number) {
  const total = measurementValue(
    channelEnding(channels, ".ac.power"),
    timestamp,
  );
  if (total !== null) return total;
  const phases = [1, 2, 3].flatMap((phase) => {
    const value = measurementValue(
      channelEnding(channels, `.ac.l${phase}.power`),
      timestamp,
    );
    return value === null ? [] : [value];
  });
  return phases.length ? phases.reduce((sum, value) => sum + value, 0) : null;
}
export function acEnergy(channels: InverterChannel[], timestamp?: number) {
  const day = channelEnding(
    channels,
    ".energy.production_today",
    ".energy.today",
  );
  const total = measurementValue(day, timestamp);
  if (total !== null) return total / 1000;
  const delta = channelEnding(
    channels,
    ".energy.production",
    ".energy.lifetime",
  );
  const values =
    delta?.buckets
      .filter(
        (bucket) =>
          timestamp === undefined || bucket.startEpochMillis <= timestamp,
      )
      .flatMap((bucket) =>
        bucket.value == null ? [] : [bucket.value / 10 ** delta.scale],
      ) ?? [];
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / 1000
    : null;
}

/**
 * Describes the battery of a hybrid inverter.
 *
 * @param channels - Channels of the inverter.
 * @param locale - Active interface language.
 * @returns State of charge and power as far as measured, or a dash.
 */
export function batteryReading(
  channels: InverterChannel[],
  locale: string,
): string {
  const charge = measurementValue(channelEnding(channels, ".battery.soc"));
  const power = measurementValue(channelEnding(channels, ".battery.power"));
  const parts = [
    // The state of charge is measured in per mille.
    charge === null ? null : formatPercent(charge / 1000, locale),
    power === null ? null : formatQuantity(power, "W", locale, 0),
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(" · ") : MISSING_VALUE;
}
