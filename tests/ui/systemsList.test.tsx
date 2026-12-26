import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SystemsPage } from "@/pages/SystemsPage";
import i18n from "@/shared/lib/i18n";
import { FleetOverview } from "@/widgets/FleetOverview";

const id = (index: number) =>
  `01a04a33-cba5-76c2-9405-20b0d16e619${String(index)}`;

/** Two days before the readings were received. */
const MEASURED = Date.UTC(2026, 2, 8, 11);

const overview = (index: number, name: string, values: object) => ({
  id: id(index),
  name,
  timezone: "Europe/Berlin",
  lifecycle: "active",
  inverterCount: 1,
  stringCount: 1,
  trackerCount: 2,
  capacityWatts: 5000,
  dataState: "current",
  lastSeenEpochMillis: MEASURED,
  locationLabel: null,
  countryCode: null,
  dataSourceNames: ["Logger"],
  ...values,
});

const systems = [
  overview(0, "Roof", { locationLabel: "Hillside" }),
  overview(1, "Barn", { dataState: "stale", capacityWatts: 9900 }),
  overview(2, "Carport", {
    dataState: "none",
    dataSourceNames: [],
    capacityWatts: null,
    lastSeenEpochMillis: null,
  }),
  overview(3, "Old roof", { lifecycle: "archived", dataState: "none" }),
];

function renderSystems(element: ReactElement, permissions = ["system_read"]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const system = systems.find((entry) => input.includes(entry.id));
      const body = input.includes("/session")
        ? {
            authenticated: true,
            user: { id: id(9), displayName: "Ada" },
            accountId: id(9),
            systemIds: systems.map((entry) => entry.id),
            permissions,
            connectors: [],
          }
        : input.includes("/overview")
          ? system
          : input.includes("first-data")
            ? { received: false, reading: null }
            : {
                series: [
                  {
                    field: "generation_energy",
                    unit: "Wh",
                    points: [],
                    gaps: [],
                  },
                ],
              };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const row = (name: string) => {
  const cell = within(screen.getByRole("table")).getByText(name);
  return cell.closest("tr") as HTMLElement;
};

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

describe("systems list", () => {
  it("shows equipment, sources, last reading and status of a system", async () => {
    renderSystems(<SystemsPage />);

    await screen.findByText("4 of 4 systems");
    expect(row("Roof")).toHaveTextContent("Europe/Berlin · Hillside");
    expect(row("Roof")).toHaveTextContent("5 kWp");
    expect(row("Roof")).toHaveTextContent("1 inverter2 MPPT inputs · 1 string");
    expect(row("Roof")).toHaveTextContent("Last reading: 3/8/26, 12:00 PM");
    expect(row("Carport")).toHaveTextContent("No data source");
    expect(row("Carport")).toHaveTextContent("—");
    expect(row("Old roof")).toHaveTextContent("Archived");
    expect(row("Old roof")).not.toHaveTextContent("No data yet");
    expect(
      screen.queryByRole("link", { name: "Add system" }),
    ).not.toBeInTheDocument();
  });

  it("searches, filters and resets", async () => {
    renderSystems(<SystemsPage />);
    await screen.findByText("4 of 4 systems");

    await userEvent.type(screen.getByLabelText("Search systems"), "hill");
    expect(screen.getByText("1 of 4 systems")).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Reset selection" }),
    );
    await userEvent.selectOptions(
      screen.getByLabelText("Filter by status"),
      "Archived",
    );
    expect(screen.getByText("1 of 4 systems")).toBeVisible();
    expect(row("Old roof")).toBeVisible();
  });

  it("gives the reason why a system needs attention", async () => {
    renderSystems(<SystemsPage />);
    await screen.findByText("4 of 4 systems");

    expect(
      screen.getByRole("link", { name: "Set up Carport" }),
    ).toHaveAttribute("href", `/systems/${id(2)}/settings/data-sources`);
    expect(screen.getByRole("link", { name: "Check Barn" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /Old roof$/ })).toHaveAttribute(
      "href",
      `/systems/${id(3)}`,
    );
  });
});

describe("fleet overview", () => {
  it("counts active systems only and names what is missing", async () => {
    renderSystems(<FleetOverview systemIds={systems.map(({ id }) => id)} />);

    expect(
      await screen.findByRole("heading", { name: "My systems (3)" }),
    ).toBeVisible();
    expect(screen.queryByText("Old roof")).not.toBeInTheDocument();
    expect(screen.getByText("1 of 3")).toBeVisible();
    expect(
      screen.getByText(
        "1 system delivers no recent data. 1 system has no readings yet. Power and yield are incomplete accordingly.",
      ),
    ).toBeVisible();
    // The time of the reading, not of its reception.
    expect(row("Barn")).toHaveTextContent("3/8/26, 12:00 PM");
  });
});
