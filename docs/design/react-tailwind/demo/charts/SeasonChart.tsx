import { useElementWidth } from "../../hooks/useElementWidth";
import {
  SEASONS,
  seasonValue,
  type MonthStats,
  type SeasonMode,
} from "../fleet";
import { de } from "../time";
import { GridLines, makeChartFrame } from "./helpers";

/** Monthly bars coloured by meteorological season. */
export function SeasonChart({
  months,
  mode,
}: {
  months: MonthStats[];
  mode: SeasonMode;
}) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const height = 215;
  const largest = Math.max(0, ...months.map((month) => seasonValue(month, mode) ?? 0));
  const step =
    largest < 10 ? 1 : largest < 100 ? 10 : largest < 500 ? 50 : largest < 2000 ? 200 : 500;
  const max = Math.max(step, Math.ceil((largest * 1.12) / step) * step);
  const frame = makeChartFrame(width, height, max, 46, 16, 30, 30);
  const slot = (width - frame.left - frame.right) / 12;
  const barWidth = Math.min(80, slot * 0.62);
  const unit = mode === "average" ? "kWh/Tag" : "kWh";
  return (
    <div className="w-full" ref={containerRef}>
      <svg
        aria-label="Monatlicher Ertrag nach Jahreszeiten"
        className="block w-full"
        height={height}
        role="img"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
      >
        <GridLines frame={frame} max={max} digits={max < 10 ? 1 : 0} />
        <text className="fill-muted-foreground text-[11px]" x={frame.left} y={12}>
          {unit}
        </text>
        {months.map((month) => {
          const season = SEASONS.find((item) => item.months.includes(month.month));
          const value = seasonValue(month, mode);
          const label = new Date(2026, month.month, 1, 12)
            .toLocaleDateString("de-DE", { month: "short" })
            .replace(".", "");
          const x = frame.left + slot * (month.month + 0.5);
          return (
            <g key={month.month}>
              {value !== null ? (
                <rect
                  fill={season?.color ?? "var(--primary)"}
                  height={frame.bottom - frame.y(value)}
                  rx={3}
                  width={barWidth}
                  x={x - barWidth / 2}
                  y={frame.y(value)}
                >
                  <title>{`${label} · ${season?.name ?? ""}: ${de(value, mode === "average" ? 2 : 1)} ${unit} · ${String(month.days)} Messtage`}</title>
                </rect>
              ) : (
                <text
                  className="fill-muted-foreground text-[11px]"
                  textAnchor="middle"
                  x={x}
                  y={frame.bottom - 8}
                >
                  —
                </text>
              )}
              {value !== null && width > 650 ? (
                <text
                  className="fill-muted-foreground text-[11px]"
                  textAnchor="middle"
                  x={x}
                  y={frame.y(value) - 7}
                >
                  {de(value, 1)}
                </text>
              ) : null}
              <text
                className="fill-muted-foreground text-[11px]"
                textAnchor="middle"
                x={x}
                y={frame.bottom + 19}
              >
                {label.slice(0, 3)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
