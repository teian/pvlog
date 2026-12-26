import { useElementWidth } from "../../hooks/useElementWidth";
import type { WeatherHour } from "../time";
import { de } from "../time";
import { GridLines, makeChartFrame } from "./helpers";

function HourAxis({
  width,
  frame,
}: {
  width: number;
  frame: { left: number; right: number; bottom: number };
}) {
  return (
    <>
      {Array.from({ length: 6 }, (_, index) => index * 4).map((hour) => {
        const x = frame.left + ((hour + 0.5) / 24) * (width - frame.left - frame.right);
        return (
          <text
            className="fill-muted-foreground text-[11px]"
            key={hour}
            textAnchor="middle"
            x={x}
            y={frame.bottom + 19}
          >
            {`${String(hour).padStart(2, "0")}:00`}
          </text>
        );
      })}
    </>
  );
}

function BarChart({
  rows,
  valueKey,
  unit,
  color,
  digits = 0,
}: {
  rows: WeatherHour[];
  valueKey: "irradiance" | "energy";
  unit: string;
  color: string;
  digits?: number;
}) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const height = 145;
  const max = Math.max(
    valueKey === "energy" ? 0.4 : 100,
    Math.ceil(
      Math.max(...rows.map((row) => row[valueKey]), 0) /
        (valueKey === "energy" ? 0.2 : 100),
    ) * (valueKey === "energy" ? 0.2 : 100),
  );
  const frame = makeChartFrame(width, height, max, 45, 16, 18, 28);
  const barWidth = ((width - frame.left - frame.right) / 24) * 0.68;
  const x = (hour: number) =>
    frame.left + ((hour + 0.5) / 24) * (width - frame.left - frame.right);
  return (
    <div className="w-full" ref={containerRef}>
      <svg
        aria-label={valueKey === "irradiance" ? "Stündliche Sonneneinstrahlung" : "Erwarteter stündlicher PV-Ertrag"}
        className="block w-full"
        height={height}
        role="img"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
      >
        <GridLines frame={frame} max={max} />
        <text className="fill-muted-foreground text-[11px]" x={frame.left} y={11}>
          {unit}
        </text>
        {rows.map((row) => (
          <rect
            fill={color}
            height={frame.bottom - frame.y(row[valueKey])}
            key={row.hour}
            rx={2}
            width={barWidth}
            x={x(row.hour) - barWidth / 2}
            y={frame.y(row[valueKey])}
          >
            <title>{`${String(row.hour).padStart(2, "0")}:00 · ${de(row[valueKey], digits)} ${unit}`}</title>
          </rect>
        ))}
        <HourAxis frame={frame} width={width} />
      </svg>
    </div>
  );
}

/** Three weather charts: radiation, temperature/clouds and expected yield. */
export function WeatherCharts({ rows }: { rows: WeatherHour[] }) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const height = 145;
  const frame = makeChartFrame(width, height, 8, 45, 43, 18, 28);
  const cloudBottom = (value: number) =>
    frame.bottom - (value / 100) * (frame.bottom - frame.top);
  const x = (hour: number) =>
    frame.left + ((hour + 0.5) / 24) * (width - frame.left - frame.right);
  const barWidth = ((width - frame.left - frame.right) / 24) * 0.68;
  return (
    <div className="flex flex-col gap-3">
      <BarChart color="var(--brand)" rows={rows} unit="W/m²" valueKey="irradiance" />
      <div className="w-full" ref={containerRef}>
        <svg
          aria-label="Stündlicher Verlauf von Temperatur und Bewölkung"
          className="block w-full"
          height={height}
          role="img"
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
        >
          <GridLines frame={frame} max={8} rightUnit="%" />
          <text className="fill-muted-foreground text-[11px]" x={frame.left} y={11}>
            °C
          </text>
          <text
            className="fill-muted-foreground text-[11px]"
            textAnchor="end"
            x={width - frame.right}
            y={11}
          >
            Bewölkung (%)
          </text>
          {rows.map((row) => (
            <rect
              fill="var(--muted)"
              height={frame.bottom - cloudBottom(row.cloud)}
              key={row.hour}
              opacity="0.45"
              width={barWidth}
              x={x(row.hour) - barWidth / 2}
              y={cloudBottom(row.cloud)}
            />
          ))}
          <polyline
            fill="none"
            points={rows
              .map(
                (row) =>
                  `${x(row.hour)},${frame.bottom - ((row.temp + 4) / 12) * (frame.bottom - frame.top)}`,
              )
              .join(" ")}
            stroke="var(--primary)"
            strokeLinejoin="round"
            strokeWidth="2.5"
          />
          <HourAxis frame={frame} width={width} />
        </svg>
      </div>
      <BarChart color="var(--success)" digits={2} rows={rows} unit="kWh" valueKey="energy" />
    </div>
  );
}
