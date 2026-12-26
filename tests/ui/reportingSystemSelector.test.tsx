import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { StatisticsPage } from "@/pages/StatisticsPage";
import i18n from "@/shared/lib/i18n";

const ARCHIVED_SYSTEM = "01a0492f-48fa-7133-a882-f8fd05fc765a";
const ACTIVE_SYSTEM = "01a04a33-cba5-76c2-9405-20b0d16e619b";

function overview(id: string, name: string, lifecycle: string) {
  return {
    id,
    name,
    timezone: "Europe/Berlin",
    lifecycle,
    inverterCount: 2,
    stringCount: 3,
    capacityWatts: 19_520,
    dataState: "current",
  };
}

function statistics(systemId: string, generationEnergyWh: number) {
  return {
    systemId,
    generationEnergyWh,
    consumptionEnergyWh: 5_069_566,
    peakGenerationPowerWatts: 8989,
    firstObservationAtEpochMillis: 1_724_882_400_000,
    lastObservationAtEpochMillis: 1_787_954_100_000,
    coverageBasisPoints: 9959,
    firstMeasuredDate: "2026-01-01",
    lastMeasuredDate: "2026-01-31",
    monthly: [
      {
        bucketStartEpochMillis: Date.UTC(2025, 11, 31, 23),
        generationEnergyWh,
        consumptionEnergyWh: 5_069_566,
        coverageBasisPoints: 9959,
        measuredDays: 31,
        peakGenerationPowerWatts: 8989,
      },
    ],
  };
}

/** Serves the session, both overviews, and per-system statistics. */
function stubApi() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const body = input.startsWith("/api/v1/session")
        ? {
            authenticated: true,
            user: { id: ACTIVE_SYSTEM, displayName: "Ada" },
            accountId: ACTIVE_SYSTEM,
            // Session order puts the older, archived system first.
            systemIds: [ARCHIVED_SYSTEM, ACTIVE_SYSTEM],
            permissions: ["telemetry_read"],
            connectors: [],
          }
        : input.includes(`${ARCHIVED_SYSTEM}/overview`)
          ? overview(ARCHIVED_SYSTEM, "Korb", "archived")
          : input.includes(`${ACTIVE_SYSTEM}/overview`)
            ? overview(ACTIVE_SYSTEM, "Testanlage Nord", "active")
            : input.includes(ARCHIVED_SYSTEM)
              ? statistics(ARCHIVED_SYSTEM, 1000)
              : statistics(ACTIVE_SYSTEM, 27_898_065);
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
}

function renderStatistics(initialEntry: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <StatisticsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("reporting system selector", () => {
  it("prefers the active system over an archived one listed first", async () => {
    await i18n.changeLanguage("en");
    stubApi();
    renderStatistics("/statistics");

    expect((await screen.findAllByText("27.9 MWh"))[0]).toBeVisible();
    expect(await screen.findByLabelText("System")).toHaveDisplayValue(
      "Testanlage Nord",
    );
  });

  it("switches the report when another system is chosen", async () => {
    await i18n.changeLanguage("en");
    stubApi();
    renderStatistics("/statistics");

    await screen.findByRole("option", { name: "Korb (archived)" });
    await userEvent.selectOptions(
      screen.getByLabelText("System"),
      "Korb (archived)",
    );

    expect((await screen.findAllByText("1 kWh"))[0]).toBeVisible();
  });

  it("honours an explicit system search parameter", async () => {
    await i18n.changeLanguage("en");
    stubApi();
    renderStatistics(`/statistics?system=${ARCHIVED_SYSTEM}`);

    expect((await screen.findAllByText("1 kWh"))[0]).toBeVisible();
  });
});
