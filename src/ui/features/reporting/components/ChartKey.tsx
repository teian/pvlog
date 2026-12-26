/** One series of a chart. */
export interface ChartKeyItem {
  label: string;
  /** Colour token of the mark. */
  color: string;
  /** Shape that repeats the mark in the chart. */
  shape?: "bar" | "line";
}

/**
 * Names the series of a chart above its plot area.
 *
 * @param props - Component properties.
 * @param props.items - Series in display order.
 * @returns The legend.
 */
export function ChartKey({ items }: { items: ChartKeyItem[] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
      {items.map((item) => (
        <li className="inline-flex items-center gap-1.5" key={item.label}>
          <span
            aria-hidden="true"
            className={
              item.shape === "line"
                ? "inline-block h-0.5 w-3"
                : "inline-block size-2.5 rounded-sm"
            }
            style={{ background: item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
