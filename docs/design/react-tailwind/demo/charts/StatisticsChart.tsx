import { useElementWidth } from "../../hooks/useElementWidth";
import type { StatisticsRow } from "../fleet";
import { de } from "../time";
import { GridLines, makeChartFrame } from "./helpers";

/** Generation and consumption bars with optional prior-year line. */
export function StatisticsChart({
  rows,
  prior,
  all,
}: {
  rows: StatisticsRow[];
  prior: StatisticsRow[] | null;
  all: boolean;
}) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const height = 215;
  const largest = Math.max(
    1,
    ...rows.flatMap((row) => [row.energy ?? 0, row.consumption ?? 0]),
    ...(prior ?? []).map((row) => row.energy ?? 0),
  );
  const step = largest < 50 ? 10 : largest < 250 ? 50 : largest < 1000 ? 100 : 500;
  const max = Math.ceil((largest * 1.1) / step) * step;
  const frame = makeChartFrame(width, height, max, 46, 16, 25, 28);
  const slot = (width - frame.left - frame.right) / Math.max(rows.length, 1);
  const paired = rows.some((row) => row.consumption !== null);
  const barWidth = Math.min(paired ? 32 : 58, slot * (paired ? 0.32 : 0.58));
  const x = (index: number) => frame.left + slot * (index + 0.5);
  return (
    <div className="w-full" ref={containerRef}>
      <svg
        aria-label="Erzeugung und Verbrauch pro Zeitraum"
        className="block w-full"
        height={height}
        role="img"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
      >
        <GridLines frame={frame} max={max} />
        <text className="fill-muted-foreground text-[11px]" x={frame.left} y={12}>
          Energie (kWh)
        </text>
        {rows.map((row, index) => {
          const label = all
            ? String(row.year)
            : new Date(row.year, row.month, 1)
                .toLocaleDateString("de-DE", { month: "short" })
                .replace(".", "")
                .slice(0, 3);
          const generationX = x(index) - (paired ? barWidth + 2 : barWidth / 2);
          return (
            <g key={`${String(row.year)}-${String(row.month)}`}>
              {row.energy !== null ? (
                <rect
                  fill="var(--brand)"
                  height={frame.bottom - frame.y(row.energy)}
                  rx={2}
                  width={barWidth}
                  x={generationX}
                  y={frame.y(row.energy)}
                >
                  <title>{`${label} · Erzeugung: ${de(row.energy, 1)} kWh`}</title>
                </rect>
              ) : null}
              {row.consumption !== null ? (
                <rect
                  fill="var(--primary)"
                  height={frame.bottom - frame.y(row.consumption)}
                  rx={2}
                  width={barWidth}
                  x={x(index) + 2}
                  y={frame.y(row.consumption)}
                >
                  <title>{`${label} · Verbrauch: ${de(row.consumption, 1)} kWh`}</title>
                </rect>
              ) : null}
              {row.energy === null && row.consumption === null ? (
                <text
                  className="fill-muted-foreground text-[11px]"
                  textAnchor="middle"
                  x={x(index)}
                  y={frame.bottom - 8}
                >
                  —
                </text>
              ) : null}
              <text
                className="fill-muted-foreground text-[11px]"
                textAnchor="middle"
                x={x(index)}
                y={frame.bottom + 19}
              >
                {label}
              </text>
            </g>
          );
        })}
        {prior ? (
          <polyline
            fill="none"
            points={prior
              .map(
                (row, index) =>
                  row.energy === null
                    ? null
                    : `${x(index)},${frame.y(row.energy)}`,
              )
              .filter(Boolean)
              .join(" ")}
            stroke="var(--muted-foreground)"
            strokeDasharray="5 4"
            strokeWidth="2"
          />
        ) : null}
      </svg>
    </div>
  );
}
