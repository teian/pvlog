import type { ReactNode } from "react";
import { ChartContainer, ChartTooltipContent } from "@/shared/components";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("recharts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("recharts")>()),
  ResponsiveContainer: ({ children }: { children: ReactNode }) => children,
}));

describe("chart tooltip", () => {
  it("formats the numeric timestamp of a chart axis", () => {
    const timestamp = Date.UTC(2026, 11, 5, 12, 20);
    const format = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      hour: "2-digit",
      minute: "2-digit",
    });

    render(
      <ChartContainer config={{ power: { label: "Power" } }}>
        <ChartTooltipContent
          active
          label={timestamp}
          labelFormatter={(value) => format.format(Number(value))}
          payload={[{ dataKey: "power", name: "power", value: 500 }]}
        />
      </ChartContainer>,
    );

    expect(screen.getByText("12:20")).toBeVisible();
    expect(screen.getByText("Power")).toBeVisible();
  });

  it("formats a value with its unit", () => {
    render(
      <ChartContainer config={{ power: { label: "Power" } }}>
        <ChartTooltipContent
          active
          hideLabel
          payload={[{ dataKey: "power", name: "power", value: 500 }]}
          valueFormatter={(value, key) =>
            `${String(value)} ${key === "power" ? "W" : "kWh"}`
          }
        />
      </ChartContainer>,
    );

    expect(screen.getByText("Power")).toBeVisible();
    expect(screen.getByText("500 W")).toBeVisible();
  });
});
