import { useElementWidth } from "../../hooks/useElementWidth";
import { GridLines, makeChartFrame } from "./helpers";

export type MpptMode = "power" | "voltage" | "current";

export interface MpptRow {
  label: string;
  trackers: {
    number: number;
    color?: string;
    power: number;
    voltage: number;
    current: number;
  }[];
}

/** Multi-line chart of MPPT values with a vertical marker at the selected point. */
export function MpptChart({
  rows,
  mode,
  selectedIndex,
}: {
  rows: MpptRow[];
  mode: MpptMode;
  selectedIndex: number;
}) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const height = 210;
  const unit = mode === "power" ? "W" : mode === "voltage" ? "V" : "A";
  const largest = Math.max(
    1,
    ...rows.flatMap((row) =>
      row.trackers.map((tracker) => tracker[mode]),
    ),
  );
  const step = mode === "current" ? 0.5 : 100;
  const max = Math.ceil((largest * 1.1) / step) * step;
  const frame = makeChartFrame(width, height, max);
  const trackerNumbers = Array.from(
    new Set(rows.flatMap((row) => row.trackers.map((tracker) => tracker.number))),
  );
  const x = (index: number) => frame.x(index, rows.length);
  return (
    <div className="w-full" ref={containerRef}>
      <svg
        aria-label="Zeitverlauf der einzelnen MPPT-Eingänge"
        className="block w-full"
        height={height}
        role="img"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
      >
        <GridLines frame={frame} max={max} />
        <text className="fill-muted-foreground text-[11px]" x={frame.left} y={12}>
          {unit}
        </text>
        {trackerNumbers.map((number) => {
          const first = rows
            .flatMap((row) => row.trackers)
            .find((tracker) => tracker.number === number);
          const color = first?.color ?? "var(--primary)";
          const points = rows
            .map((row, index) => {
              const value =
                row.trackers.find((tracker) => tracker.number === number)?.[mode] ??
                0;
              return `${x(index)},${frame.y(value)}`;
            })
            .join(" ");
          return (
            <polyline
              fill="none"
              key={number}
              points={points}
              stroke={color}
              strokeLinejoin="round"
              strokeWidth="2.3"
            />
          );
        })}
        {rows.map((row, index) =>
          index % 12 === 0 ? (
            <text
              className="fill-muted-foreground text-[11px]"
              key={row.label}
              textAnchor="middle"
              x={x(index)}
              y={frame.bottom + 20}
            >
              {row.label}
            </text>
          ) : null,
        )}
        <line
          stroke="var(--muted-foreground)"
          strokeDasharray="3 3"
          x1={x(Math.min(selectedIndex, Math.max(rows.length - 1, 0)))}
          x2={x(Math.min(selectedIndex, Math.max(rows.length - 1, 0)))}
          y1={20}
          y2={frame.bottom}
        />
      </svg>
    </div>
  );
}
