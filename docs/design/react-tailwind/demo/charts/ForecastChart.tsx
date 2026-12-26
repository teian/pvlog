import { useElementWidth } from "../../hooks/useElementWidth";
import { GridLines, makeChartFrame } from "./helpers";
import { NOW, addDays, dailyEnergy, de, shortDate } from "../time";

/** Expected power line with uncertainty band. */
export function ForecastChart({ values }: { values: number[] }) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const height = 210;
  const max = Math.max(1, Math.ceil(Math.max(...values, 0) * 1.25 * 2) / 2);
  const frame = makeChartFrame(width, height, max);
  const points = (scale: number) =>
    values
      .map(
        (value, index) =>
          `${frame.x(index, values.length)},${frame.y(value * scale)}`,
      )
      .join(" ");
  return (
    <div className="w-full" ref={containerRef}>
      <svg
        aria-label="Erwartete PV-Leistung mit Unsicherheitsbereich"
        className="block w-full"
        height={height}
        role="img"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
      >
        <GridLines frame={frame} max={max} />
        <text className="fill-muted-foreground text-[11px]" x={frame.left} y={12}>
          Leistung (kW)
        </text>
        <polygon
          fill="var(--success)"
          opacity="0.15"
          points={`${points(1.25)} ${values
            .map(
              (value, index) =>
                `${frame.x(values.length - 1 - index, values.length)},${frame.y(value * 0.75)}`,
            )
            .join(" ")}`}
        />
        <polyline
          fill="none"
          points={points(1)}
          stroke="var(--success)"
          strokeWidth="2.5"
        />
        {values.map((_, index) =>
          index % 4 === 0 ? (
            <text
              className="fill-muted-foreground text-[11px]"
              key={index}
              textAnchor="middle"
              x={frame.x(index, values.length)}
              y={frame.bottom + 20}
            >
              {`${String(index).padStart(2, "0")}:00`}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}

/** Measured daily yield vs model over the last 30 days. */
export function PerformanceChart({ now = NOW }: { now?: Date }) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const height = 210;
  const days = Array.from({ length: 30 }, (_, index) => addDays(now, index - 29));
  const actual = days.map((date) => dailyEnergy(date, now) ?? 0);
  const model = actual.map(
    (value, index) => value * (1.12 + 0.35 * Math.sin(index * 1.7) ** 2),
  );
  const max = Math.ceil(Math.max(...model, 1));
  const frame = makeChartFrame(width, height, max);
  const barWidth = ((width - frame.left - frame.right) / 31) * 0.7;
  return (
    <div className="w-full" ref={containerRef}>
      <svg
        aria-label="Gemessener und modellierter Tagesertrag"
        className="block w-full"
        height={height}
        role="img"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
      >
        <GridLines frame={frame} max={max} />
        <text className="fill-muted-foreground text-[11px]" x={frame.left} y={12}>
          Ertrag (kWh)
        </text>
        {actual.map((value, index) => (
          <rect
            fill="var(--brand)"
            height={frame.bottom - frame.y(value)}
            key={shortDate(days[index] ?? now)}
            rx={2}
            width={barWidth}
            x={frame.x(index, 30) - barWidth / 2}
            y={frame.y(value)}
          >
            <title>{`${shortDate(days[index] ?? now)}: ${de(value)} kWh gemessen · ${de(model[index] ?? 0)} kWh Modell`}</title>
          </rect>
        ))}
        <polyline
          fill="none"
          points={model
            .map((value, index) => `${frame.x(index, 30)},${frame.y(value)}`)
            .join(" ")}
          stroke="var(--success)"
          strokeWidth="2"
        />
        {days.map((date, index) =>
          index % 5 === 0 ? (
            <text
              className="fill-muted-foreground text-[11px]"
              key={shortDate(date)}
              textAnchor="middle"
              x={frame.x(index, 30)}
              y={frame.bottom + 20}
            >
              {shortDate(date)}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}
