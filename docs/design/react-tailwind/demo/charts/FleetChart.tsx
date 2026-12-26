import { useElementWidth } from "../../hooks/useElementWidth";
import {
  FLEET_PLANTS,
  type FleetPlant,
  fleetDays,
  fleetEnergy,
  fleetYearValues,
  type FleetPeriod,
  type FleetScenario,
} from "../fleet";
import { NOW, addDays, shortDate } from "../time";
import { GridLines, makeChartFrame } from "./helpers";

/** Stacked bar chart of plant yield per day or month. */
export function FleetChart({
  period,
  scenario,
  now = NOW,
  plants = FLEET_PLANTS,
}: {
  period: FleetPeriod;
  scenario: FleetScenario;
  now?: Date;
  plants?: FleetPlant[];
}) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const height = 210;
  const annual = period === "year";
  const allYearDays = annual ? fleetDays("year", now) : [];
  const days: { label: string; values: (number | null)[] }[] = annual
    ? Array.from({ length: 12 }, (_, month) => ({
        label: new Date(now.getFullYear(), month, 1, 12)
          .toLocaleDateString("de-DE", { month: "short" })
          .replace(".", ""),
        values: plants.map((plant) => {
          const value = fleetYearValues(plant, allYearDays, scenario, now)[month];
          return value?.value ?? null;
        }),
      }))
    : (period === "month"
        ? fleetDays(period, now)
        : Array.from({ length: 7 }, (_, index) => addDays(now, index - 6))
      ).map((date) => ({
        label: shortDate(date),
        values: plants.map((plant) => fleetEnergy(plant, date, scenario, now)),
      }));
  const sums = days.map((day) =>
    day.values.reduce<number>((sum, value) => sum + (value ?? 0), 0),
  );
  const largestSum = sums.reduce((largest, value) => Math.max(largest, value), 2);
  const max = Math.max(2, Math.ceil(largestSum / 2) * 2);
  const frame = makeChartFrame(width, height, max, 42, 12, 24, 28);
  const slot = (width - frame.left - frame.right) / days.length;
  const barWidth = Math.min(65, slot * 0.62);
  const x = (index: number) => frame.left + slot * (index + 0.5);
  return (
    <div className="w-full" ref={containerRef}>
      <svg
        aria-label="Erzeugte Energie pro Anlage"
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
        {days.map((day, index) => {
          let cumulative = 0;
          const available = day.values.filter((value) => value !== null).length;
          return (
            <g key={`${day.label}-${String(index)}`}>
              {day.values.map((value, plantIndex) => {
                if (value === null) return null;
                const top = frame.y(cumulative + value);
                const barHeight = frame.y(cumulative) - top;
                cumulative += value;
                const plant = plants[plantIndex];
                return plant ? (
                  <rect
                    fill={plant.color}
                    height={Math.max(barHeight, 0)}
                    key={plant.id}
                    width={barWidth}
                    x={x(index) - barWidth / 2}
                    y={top}
                  >
                    <title>{`${plant.name} · ${day.label} · ${value.toFixed(2)} kWh`}</title>
                  </rect>
                ) : null;
              })}
              {available === 0 ? (
                <text
                  className="fill-muted-foreground text-[11px]"
                  textAnchor="middle"
                  x={x(index)}
                  y={frame.bottom - 8}
                >
                  —
                </text>
              ) : null}
              {days.length <= 7 || annual || index % 3 === 0 ? (
                <text
                  className="fill-muted-foreground text-[11px]"
                  textAnchor="middle"
                  x={x(index)}
                  y={frame.bottom + 20}
                >
                  {day.label}
                </text>
              ) : null}
              {days.length <= 7 && available > 0 ? (
                <text
                  className="fill-muted-foreground text-[11px]"
                  textAnchor="middle"
                  x={x(index)}
                  y={frame.y(cumulative) - 7}
                >
                  {cumulative.toFixed(1)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
