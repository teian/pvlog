import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "@/app";
import i18n from "@/shared/lib/i18n";

const SYSTEM_ID = "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f70";
const INVERTER_ID = "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f71";

function seriesResponse(field: string) {
  return new Response(
    JSON.stringify({
      actualResolution: "hourly",
      timezone: "UTC",
      series: [
        {
          field,
          unit: "watts",
          points: [
            {
              timestampEpochMillis: 1_700_000_000_000,
              value: 4200,
              coverageBasisPoints: 9800,
              qualityFlags: 0,
            },
          ],
          gaps: [],
        },
      ],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("SystemChartsPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    window.history.replaceState({}, "", `/systems/${SYSTEM_ID}`);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        const url = new URL(input, "http://localhost");
        if (url.pathname === "/api/v1/session") {
          return new Response(
            JSON.stringify({
              authenticated: true,
              user: { id: SYSTEM_ID, displayName: "Ada" },
              accountId: SYSTEM_ID,
              systemIds: [SYSTEM_ID],
              permissions: ["telemetry_read"],
              connectors: [],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (url.pathname === `/api/v1/systems/${SYSTEM_ID}/overview`)
          return Response.json({
            id: SYSTEM_ID,
            name: "Roof",
            timezone: "Europe/Berlin",
            lifecycle: "active",
            inverterCount: 1,
            stringCount: 0,
            capacityWatts: 5000,
            dataState: "stale",
          });
        if (url.pathname === `/api/v1/systems/${SYSTEM_ID}/inverters`)
          return Response.json([
            {
              id: INVERTER_ID,
              systemId: SYSTEM_ID,
              name: "Roof inverter",
              manufacturer: null,
              model: null,
              ratedPowerWatts: 5000,
              specificationSnapshot: null,
              effectiveFrom: 1,
              effectiveTo: null,
              version: 1,
              trackers: [],
              strings: [],
            },
          ]);
        if (url.pathname === `/api/v1/systems/${SYSTEM_ID}/first-data`)
          return Response.json({
            systemId: SYSTEM_ID,
            received: true,
            reading: {
              id: SYSTEM_ID,
              measuredAtEpochMillis: Date.parse("2026-03-29T10:00:00Z"),
              receivedAtEpochMillis: Date.parse("2026-03-29T10:00:00Z"),
              generationPowerWatts: 4200,
              test: false,
            },
          });
        if (url.pathname === `/api/v1/systems/${SYSTEM_ID}/series`) {
          return seriesResponse(url.searchParams.get("fields") ?? "");
        }
        return new Response(null, { status: 404 });
      }),
    );
  });

  it("renders the combined plant yield and controls", async () => {
    render(
      <App
        runtimeConfig={{
          apiBaseUrl: "/api",
          telemetry: {
            enabled: false,
            headers: {},
            serviceName: "pvlog-ui",
            serviceVersion: "test",
          },
        }}
      />,
    );
    expect(
      await screen.findByRole("heading", { name: "System data" }),
    ).toBeVisible();
    await waitFor(() => {
      expect(screen.getByText(/Hourly ·/)).toBeVisible();
    });
  });

  it("adds a chart when a category is toggled on", async () => {
    const user = userEvent.setup();
    render(
      <App
        runtimeConfig={{
          apiBaseUrl: "/api",
          telemetry: {
            enabled: false,
            headers: {},
            serviceName: "pvlog-ui",
            serviceVersion: "test",
          },
        }}
      />,
    );
    await screen.findByRole("heading", { name: "System data" });
    await user.click(
      screen.getByText("Additional measurements", { exact: true }),
    );
    await waitFor(() => {
      expect(screen.getAllByText(/Resolution: Hourly/)).toHaveLength(2);
    });
    await user.click(screen.getByRole("button", { name: "Battery" }));
    await waitFor(() => {
      expect(screen.getAllByText(/Resolution: Hourly/)).toHaveLength(3);
    });
  });

  it("requests a bounded point budget for every series query", async () => {
    render(
      <App
        runtimeConfig={{
          apiBaseUrl: "/api",
          telemetry: {
            enabled: false,
            headers: {},
            serviceName: "pvlog-ui",
            serviceVersion: "test",
          },
        }}
      />,
    );
    await screen.findByRole("heading", { name: "System data" });
    await waitFor(() => {
      expect(screen.getByText(/Hourly ·/)).toBeVisible();
    });
    const seriesRequests = vi
      .mocked(fetch)
      .mock.calls.map((call) => new URL(String(call[0]), "http://localhost"))
      .filter((url) => url.pathname === `/api/v1/systems/${SYSTEM_ID}/series`);
    expect(seriesRequests.length).toBeGreaterThan(0);
    for (const url of seriesRequests) {
      const maximumPoints = Number(url.searchParams.get("maximumPoints"));
      expect(maximumPoints).toBeGreaterThan(0);
      expect(maximumPoints).toBeLessThanOrEqual(10_000);
    }
  });
  it("uses the plant's local calendar day and scopes the selected inverter", async () => {
    const user = userEvent.setup();
    render(
      <App
        runtimeConfig={{
          apiBaseUrl: "/api",
          telemetry: {
            enabled: false,
            headers: {},
            serviceName: "pvlog-ui",
            serviceVersion: "test",
          },
        }}
      />,
    );
    const picker = await screen.findByLabelText("Date");
    await waitFor(() => expect(picker).toHaveValue("2026-03-29"));
    const select = screen.getByRole("combobox", { name: "Inverters" });
    await user.selectOptions(select, INVERTER_ID);
    await waitFor(() => {
      const requests = vi
        .mocked(fetch)
        .mock.calls.map((call) => new URL(String(call[0]), "http://localhost"));
      expect(
        requests.some(
          (url) =>
            url.pathname.endsWith("/series") &&
            url.searchParams.get("scopeId") === INVERTER_ID &&
            url.searchParams.get("fields") === "generation_energy" &&
            url.searchParams.get("startEpochMillis") ===
              String(Date.parse("2026-03-28T23:00:00Z")) &&
            url.searchParams.get("endEpochMillis") ===
              String(Date.parse("2026-03-29T22:00:00Z")),
        ),
      ).toBe(true);
    });
    fireEvent.change(picker, { target: { value: "2026-03-28" } });
    await waitFor(() => expect(picker).toHaveValue("2026-03-28"));
  });
});
