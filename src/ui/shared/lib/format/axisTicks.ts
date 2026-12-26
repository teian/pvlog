/** Step widths that read well on an axis, relative to a power of ten. */
const STEP_FACTORS = [1, 2, 2.5, 5, 10];

/** Keeps sums of binary fractions such as 0.1 + 0.2 readable. */
const tidy = (value: number) => Number(value.toPrecision(12));

/**
 * Chooses evenly spaced, round axis ticks that cover all values.
 *
 * @param minimum - Smallest value to cover.
 * @param maximum - Largest value to cover.
 * @param smallestStep - Smallest distance that the axis labels can still tell apart.
 * @returns At least two ascending ticks; the first and last span the axis.
 */
export function axisTicks(
  minimum: number,
  maximum: number,
  smallestStep = 0.1,
): number[] {
  const raw = Math.max((maximum - minimum) / 4, smallestStep);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const factor =
    STEP_FACTORS.find((candidate) => candidate >= tidy(raw / magnitude)) ?? 10;
  const step = tidy(factor * magnitude);
  const first = Math.floor(tidy(minimum / step));
  const last = Math.max(Math.ceil(tidy(maximum / step)), first + 1);
  return Array.from({ length: last - first + 1 }, (_, index) =>
    tidy((first + index) * step),
  );
}
