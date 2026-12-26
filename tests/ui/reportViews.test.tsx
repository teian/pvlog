import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SeasonalPage } from "@/pages/SeasonalPage";
import { StatisticsPage } from "@/pages/StatisticsPage";
import { WeatherPage } from "@/pages/WeatherPage";
import i18n from "@/shared/lib/i18n";

const systemId = "01a04a33-cba5-76c2-9405-20b0d16e619b";
const NOW = Date.UTC(2026, 2, 10, 11);

/** First instant of a month in Berlin winter time. */
const month = (year: number, index: number) =>
  Date.UTC(year, index - 1, 1) - 3_600_000;

const statistics = {
  systemId,
  generationEnergyWh: 2_000_000,
  consumptionEnergyWh: null,
  peakGenerationPowerWatts: 8000,
  firstObservationAtEpochMillis: month(2025, 1),
  lastObservationAtEpochMillis: NOW,
  coverageBasisPoints: 9900,
  firstMeasuredDate: "2025-01-01",
  lastMeasuredDate: "2026-03-10",
  monthly: [
    [2025, 1, 100_000, 31],
    [2025, 2, 200_000, 28],
    [2025, 3, 600_000, 31],
    [2026, 1, 120_000, 31],
    [2026, 2, 240_000, 28],
    [2026, 3, 180_000, 10],
  ].map(([year = 0, index = 0, generationEnergyWh, measuredDays]) => ({
    bucketStartEpochMillis: month(year, index),
    generationEnergyWh,
    consumptionEnergyWh: null,
    coverageBasisPoints: 9900,
    measuredDays,
    peakGenerationPowerWatts: 8000,
  })),
};

const seasonal = {
  systemId,
  seasons: [],
  firstMeasuredDate: "2025-01-01",
  lastMeasuredDate: "2026-03-10",
  months: [
    { year: 2025, month: 1, generationEnergyWh: 100_000, measuredDays: 10 },
    { year: 2025, month: 6, generationEnergyWh: 900_000, measuredDays: 30 },
    { year: 2026, month: 1, generationEnergyWh: 60_000, measuredDays: 30 },
  ],
};

const hour = (start: number, clouds: number) => ({
  intervalStartEpochMillis: start,
  intervalEndEpochMillis: start + 3_600_000,
  irradianceWattsPerSquareMetre: 400,
  ambientTemperatureMillicelsius: 12_500,
  windSpeedMillimetresPerSecond: null,
  cloudCoverBasisPoints: clouds,
  predictedEnergyWh: 1500,
});

/** Serves one system with the given reports. */
function stubApi(options: { weather?: object; permissions?: string[] } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(input, "http://localhost");
      const body = url.pathname.endsWith("/session")
        ? {
            authenticated: true,
            user: { id: systemId, displayName: "Ada" },
            accountId: systemId,
            systemIds: [systemId],
            permissions: options.permissions ?? ["telemetry_read"],
            connectors: [],
          }
        : url.pathname.endsWith("/overview")
          ? {
              id: systemId,
              name: "Roof",
              timezone: "Europe/Berlin",
              lifecycle: "active",
              inverterCount: 1,
              stringCount: 1,
              capacityWatts: 9900,
              dataState: "current",
            }
          : url.pathname.endsWith("/daily-summaries")
            ? [
                { date: "2025-03-01", generationEnergyWh: 90_000 },
                { date: "2025-03-10", generationEnergyWh: 30_000 },
              ]
            : url.pathname.endsWith("/weather-forecast")
              ? {
                  systemId,
                  issuedAtEpochMillis: null,
                  attribution: null,
                  points: [],
                  ...options.weather,
                }
              : url.pathname.includes("seasonal")
                ? seasonal
                : statistics;
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
}

function renderPage(page: ReactElement, path = "/") {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("statistics view", () => {
  it("opens the running year with a row of totals", async () => {
    stubApi();
    renderPage(<StatisticsPage />);

    expect(await screen.findByLabelText("Period")).toHaveDisplayValue(
      "2026 (running)",
    );
    const table = within(await screen.findByRole("table"));
    expect(table.getAllByRole("row")).toHaveLength(1 + 3 + 1);
    expect(table.getByText("March (running)")).toBeVisible();
    const total = table.getByText("Total").closest("tr");
    expect(total).toHaveTextContent("540 kWh");
    // Consumption was never measured: unknown, not zero.
    expect(total).toHaveTextContent("—");
    expect(table.queryByText("0 kWh")).not.toBeInTheDocument();
  });

  it("compares with the same period of the prior year", async () => {
    stubApi();
    renderPage(<StatisticsPage />);

    await userEvent.click(
      await screen.findByLabelText("Compare generation with prior year"),
    );
    // 540 kWh against January, February and the first ten days of March.
    expect(
      await screen.findByText(/^\+28\.6\s?% against the same period/),
    ).toBeVisible();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("from=2025-03-01&to=2025-03-10"),
      expect.anything(),
    );
  });

  it("lists all years and opens the chosen one", async () => {
    stubApi();
    renderPage(<StatisticsPage />, "/?period=all");

    const year = await screen.findByRole("button", { name: "2025" });
    await userEvent.click(year);
    expect(screen.getByLabelText("Period")).toHaveDisplayValue("2025");
    expect(screen.getAllByText("Calendar year 2025")[0]).toBeVisible();
  });
});

describe("seasonal view", () => {
  it("averages over measured days and leaves empty seasons out", async () => {
    stubApi();
    renderPage(<SeasonalPage />);

    const summer = await screen.findByRole("heading", { name: "Summer" });
    expect(summer.closest("div")?.parentElement).toHaveTextContent("30 kWh");
    const winter = screen.getByRole("heading", { name: "Winter" });
    // 160 kWh on 40 measured days.
    expect(winter.closest("div")?.parentElement).toHaveTextContent("4 kWh");
    const spring = screen.getByRole("heading", { name: "Spring" });
    expect(spring.closest("div")?.parentElement).toHaveTextContent("—");

    await userEvent.click(screen.getByRole("radio", { name: "Total yield" }));
    expect(winter.closest("div")?.parentElement).toHaveTextContent("160 kWh");
  });
});

describe("weather view", () => {
  it("tells a sunny from an overcast day and offers the hours as a table", async () => {
    stubApi({
      weather: {
        issuedAtEpochMillis: NOW,
        attribution: "Weather service",
        points: [
          hour(Date.UTC(2026, 2, 11, 11), 500),
          hour(Date.UTC(2026, 2, 12, 11), 9800),
        ],
      },
    });
    renderPage(<WeatherPage />);

    expect(await screen.findByText(/^Sunny/)).toBeVisible();
    expect(screen.getByText(/^Overcast/)).toBeVisible();
    expect(screen.getByText("Weather service")).toBeVisible();

    await userEvent.click(screen.getByRole("radio", { name: "Table" }));
    // The hour is given in the timezone of the system.
    expect(
      within(screen.getByRole("table")).getByText("12:00 PM"),
    ).toBeVisible();
  });

  it("links a manager to the location when there is no forecast", async () => {
    stubApi({ permissions: ["telemetry_read", "system_manage"] });
    renderPage(<WeatherPage />);

    expect(
      await screen.findByRole("link", { name: "Check location" }),
    ).toHaveAttribute("href", `/systems/${systemId}/settings/general`);
  });
});
