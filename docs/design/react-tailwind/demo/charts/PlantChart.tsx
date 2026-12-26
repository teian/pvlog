import { useElementWidth } from "../../hooks/useElementWidth";
import type { DailyReading } from "../time";
import {
  dailyWeather,
  shortDate,
  weatherForRow,
  type Period,
} from "../time";
import { GridLines, makeChartFrame } from "./helpers";

/** Main plant yield chart: day lines or period bars with weather and comparison. */
export function PlantChart({
  rows,
  previous,
  period,
  compare,
  weather,
  onSelectDate,
}: {
  rows: DailyReading[];
  previous: DailyReading[];
  period: Period;
  compare: boolean;
  weather: boolean;
  onSelectDate?: (date: Date) => void;
}) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const height = 290;
  const isDay = period === "day";

  if (isDay) {
    const frame = makeChartFrame(width, height, Math.max(...rows.map((row) => row.power ?? 0), 1), 46, 46, 26, 28);
    const maxCumulative = Math.max(
      ...rows.map((row) => row.cumulative ?? 0),
      0.01,
    );
    const cumulativeY = (value: number) =>
      frame.bottom -
      (value / maxCumulative) * (frame.bottom - frame.top);
    const powerPoints = rows
      .map((row, index) => `${frame.x(index, rows.length)},${frame.y(row.power ?? 0)}`)
      .join(" ");
    const cumulativePoints = rows
      .map(
        (row, index) =>
          `${frame.x(index, rows.length)},${cumulativeY(row.cumulative ?? 0)}`,
      )
      .join(" ");
    return (
      <div className="w-full" ref={containerRef}>
        <svg
          aria-label="Leistung und aufsummierte Energie im Tagesverlauf"
          className="block w-full"
          height={height}
          role="img"
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
        >
          <GridLines frame={frame} max={Math.max(...rows.map((row) => row.power ?? 0), 1)} />
          <text className="fill-muted-foreground text-[11px]" x={frame.left} y={12}>
            Leistung (W)
          </text>
          <text
            className="fill-muted-foreground text-[11px]"
            textAnchor="end"
            x={width - frame.right}
            y={12}
          >
            Energie (kWh)
          </text>
          <polygon
            fill="var(--primary)"
            opacity="0.12"
            points={`${powerPoints} ${frame.x(rows.length - 1, rows.length)},${frame.bottom} ${frame.x(0, rows.length)},${frame.bottom}`}
          />
          <polyline
            fill="none"
            points={powerPoints}
            stroke="var(--primary)"
            strokeWidth="2.3"
          />
          <polyline
            fill="none"
            points={cumulativePoints}
            stroke="var(--brand)"
            strokeWidth="2"
          />
          {weather
            ? rows.map((row, index) => {
                // Readings are 5-minute values; weather is shown every 15
                // minutes (hourly on narrow screens to avoid overlap).
                const weatherStride = width < 600 ? 12 : 3;
                if (index % weatherStride !== 0 || row.energy === null)
                  return null;
                const info = dailyWeather(row.date, 9 + index / 12);
                return (
                  <g data-weather-marker="true" key={row.label}>
                    <text
                      textAnchor="middle"
                      x={frame.x(index, rows.length)}
                      y={36}
                    >
                      {info.icon}
                    </text>
                    {index % 12 === 0 ? (
                      <text
                        className="fill-muted-foreground text-[10px]"
                        textAnchor="middle"
                        x={frame.x(index, rows.length)}
                        y={52}
                      >
                        {info.temperature}°
                      </text>
                    ) : null}
                  </g>
                );
              })
            : null}
          {rows.map((row, index) =>
            index % 12 === 0 ? (
              <text
                className="fill-muted-foreground text-[11px]"
                key={row.label}
                textAnchor="middle"
                x={frame.x(index, rows.length)}
                y={frame.bottom + 20}
              >
                {row.label}
              </text>
            ) : null,
          )}
        </svg>
      </div>
    );
  }

  const values = rows.map((row) => row.energy ?? 0);
  const previousValues = compare ? previous.map((row) => row.energy ?? 0) : [];
  const largest = Math.max(...values, ...previousValues, 1);
  const max = Math.max(2, Math.ceil(largest * 1.15));
  const frame = makeChartFrame(width, height, max, 42, 14, 26, 28);
  const slot = (width - frame.left - frame.right) / rows.length;
  const barWidth = Math.min(58, slot * 0.62);
  const x = (index: number) => frame.left + slot * (index + 0.5);
  return (
    <div className="w-full" ref={containerRef}>
      <svg
        aria-label="Erzeugte Energie im gewählten Zeitraum"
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
          const value = row.energy;
          const info = weather
            ? weatherForRow(row, period, index)
            : null;
          return (
            <g key={`${row.label}-${String(index)}`}>
              {value !== null ? (
                <rect
                  className={onSelectDate ? "cursor-pointer" : undefined}
                  fill="var(--primary)"
                  height={frame.bottom - frame.y(value)}
                  onClick={() => {
                    onSelectDate?.(row.date);
                  }}
                  rx={3}
                  width={barWidth}
                  x={x(index) - barWidth / 2}
                  y={frame.y(value)}
                >
                  <title>
                    {period === "year"
                      ? `${row.date.toLocaleDateString("de-DE", { month: "long", year: "numeric" })}: ${value.toFixed(2)} kWh`
                      : `${shortDate(row.date)}: ${value.toFixed(2)} kWh`}
                  </title>
                </rect>
              ) : (
                <text
                  className="fill-muted-foreground text-[11px]"
                  textAnchor="middle"
                  x={x(index)}
                  y={frame.bottom - 8}
                >
                  —
                </text>
              )}
              {info ? (
                <>
                  <text textAnchor="middle" x={x(index)} y={22}>
                    {info.icon}
                  </text>
                  {period === "year" || rows.length <= 7 ? (
                    <text
                      className="fill-muted-foreground text-[10px]"
                      textAnchor="middle"
                      x={x(index)}
                      y={37}
                    >
                      {info.temperature}°
                    </text>
                  ) : null}
                </>
              ) : null}
              {rows.length <= 12 || index % 3 === 0 ? (
                <text
                  className="fill-muted-foreground text-[11px]"
                  textAnchor="middle"
                  x={x(index)}
                  y={frame.bottom + 20}
                >
                  {row.label}
                </text>
              ) : null}
            </g>
          );
        })}
        {compare && previous.length > 0 ? (
          <polyline
            fill="none"
            points={previous
              .map(
                (row, index) =>
                  `${x(index)},${row.energy === null ? frame.bottom : frame.y(row.energy)}`,
              )
              .join(" ")}
            stroke="var(--muted-foreground)"
            strokeDasharray="5 4"
            strokeWidth="1.8"
          />
        ) : null}
      </svg>
    </div>
  );
}
