import { de, shortDate } from "../time";

export interface ChartFrame {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  x: (index: number, count: number) => number;
  y: (value: number) => number;
}

export function makeChartFrame(
  width: number,
  height: number,
  max: number,
  left = 38,
  right = 12,
  top = 20,
  bottomOffset = 28,
): ChartFrame {
  const bottom = height - bottomOffset;
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    x: (index, count) =>
      left + (count <= 1 ? 0 : (index / (count - 1)) * (width - left - right)),
    y: (value) => bottom - (value / Math.max(max, 0.0001)) * (bottom - top),
  };
}

export function GridLines({
  frame,
  max,
  digits,
  rightUnit,
}: {
  frame: ChartFrame;
  max: number;
  digits?: number;
  rightUnit?: string;
}) {
  const lines = Array.from({ length: 5 }, (_, index) => {
    const value = (max * index) / 4;
    const y = frame.y(value);
    return (
      <g key={index}>
        <line
          className="stroke-border"
          x1={frame.left}
          x2={frame.width - frame.right}
          y1={y}
          y2={y}
        />
        <text
          className="fill-muted-foreground text-[11px]"
          textAnchor="end"
          x={frame.left - 7}
          y={y + 4}
        >
          {de(value, digits ?? (max <= 2 ? 1 : 0))}
        </text>
        {rightUnit ? (
          <text
            className="fill-muted-foreground text-[11px]"
            x={frame.width - frame.right + 7}
            y={y + 4}
          >
            {`${String(index * 25)}%`}
          </text>
        ) : null}
      </g>
    );
  });
  return <>{lines}</>;
}

export function XLabels({
  frame,
  labels,
  step = 1,
  formatter = (label: string) => label,
}: {
  frame: ChartFrame;
  labels: string[];
  step?: number;
  formatter?: (label: string) => string;
}) {
  return (
    <>
      {labels.map((label, index) =>
        index % step === 0 ? (
          <text
            className="fill-muted-foreground text-[11px]"
            key={`${label}-${String(index)}`}
            textAnchor="middle"
            x={frame.x(index, labels.length)}
            y={frame.bottom + 20}
          >
            {formatter(label)}
          </text>
        ) : null,
      )}
    </>
  );
}

export function dateLabels(dates: Date[]): string[] {
  return dates.map((date) => shortDate(date));
}
