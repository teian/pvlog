/** Shown in place of a value that was not measured or is not known. */
export const MISSING_VALUE = "—";

/** Narrow space between a number and its unit, so that both stay on one line. */
const UNIT_SPACE = "\u00a0";

/** A value that may be missing. */
export type OptionalNumber = number | null | undefined;

const isMissing = (value: OptionalNumber): value is null | undefined =>
  value === null || value === undefined || !Number.isFinite(value);

/** Replaces the hyphen some locales use for negative numbers by a minus sign. */
const withMinusSign = (text: string) => text.replace(/^-/u, "−");

/**
 * Formats a number in the selected language.
 *
 * @param value - Number to format.
 * @param locale - Active interface language.
 * @param digits - Most decimal places shown; trailing zeros are left out.
 * @returns The number, or a dash when it is missing.
 */
export function formatNumber(
  value: OptionalNumber,
  locale: string,
  digits = 1,
): string {
  if (isMissing(value)) return MISSING_VALUE;
  return withMinusSign(
    new Intl.NumberFormat(locale, {
      maximumFractionDigits: digits,
      signDisplay: "negative",
    }).format(value),
  );
}

/**
 * Formats a number together with its unit.
 *
 * @param value - Number to format.
 * @param unit - Unit symbol placed after the number.
 * @param locale - Active interface language.
 * @param digits - Most decimal places shown.
 * @returns Number and unit, or only a dash when the number is missing.
 */
export function formatQuantity(
  value: OptionalNumber,
  unit: string,
  locale: string,
  digits = 1,
): string {
  const text = formatNumber(value, locale, digits);
  return text === MISSING_VALUE ? text : `${text}${UNIT_SPACE}${unit}`;
}

/**
 * Formats a share as a percentage in the notation of the language.
 *
 * @param share - Share between 0 and 1.
 * @param locale - Active interface language.
 * @param digits - Most decimal places shown.
 * @returns For example "99,4 %" in German and "99.4%" in English.
 */
export function formatPercent(
  share: OptionalNumber,
  locale: string,
  digits = 1,
): string {
  if (isMissing(share)) return MISSING_VALUE;
  return withMinusSign(
    new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: digits,
      signDisplay: "negative",
    }).format(share),
  );
}

/**
 * Formats a relative change as a percentage that always carries its sign.
 *
 * @param change - Change relative to the compared value; 0.1 is ten percent more.
 * @param locale - Active interface language.
 * @param digits - Most decimal places shown.
 * @returns For example "+12,5 %" or "−3 %" in German.
 */
export function formatChange(
  change: OptionalNumber,
  locale: string,
  digits = 1,
): string {
  if (isMissing(change)) return MISSING_VALUE;
  return withMinusSign(
    new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: digits,
      signDisplay: "exceptZero",
    }).format(change),
  );
}
