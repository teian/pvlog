import { formatQuantity, type OptionalNumber } from "./formatNumber";

const KILO = 1000;
const MEGA = 1_000_000;

/**
 * Formats energy in kilowatt-hours, and in megawatt-hours from 1 MWh upwards.
 *
 * @param wattHours - Energy in watt-hours.
 * @param locale - Active interface language.
 * @returns For example "845,2 kWh" or "9,35 MWh" in German.
 */
export function formatEnergy(
  wattHours: OptionalNumber,
  locale: string,
): string {
  if (typeof wattHours !== "number")
    return formatQuantity(wattHours, "kWh", locale);
  return Math.abs(wattHours) >= MEGA
    ? formatQuantity(wattHours / MEGA, "MWh", locale, 2)
    : formatQuantity(wattHours / KILO, "kWh", locale, 1);
}

/**
 * Formats power in watts, and in kilowatts from 1 kW upwards.
 *
 * @param watts - Power in watts.
 * @param locale - Active interface language.
 * @returns For example "850 W" or "7,42 kW" in German.
 */
export function formatPower(watts: OptionalNumber, locale: string): string {
  if (typeof watts !== "number") return formatQuantity(watts, "W", locale);
  return Math.abs(watts) >= KILO
    ? formatQuantity(watts / KILO, "kW", locale, 2)
    : formatQuantity(watts, "W", locale, 0);
}

/**
 * Formats the installed capacity of a system or a device.
 *
 * A capacity of zero means that no module power was entered, so it is treated
 * like an unknown one.
 *
 * @param watts - Installed module power in watts.
 * @param locale - Active interface language.
 * @returns For example "19,52 kWp" in German, or a dash.
 */
export function formatCapacity(watts: OptionalNumber, locale: string): string {
  return formatQuantity(watts ? watts / KILO : null, "kWp", locale, 2);
}
