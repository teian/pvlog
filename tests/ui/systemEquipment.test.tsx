import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AdministrationPage } from "@/pages/AdministrationPage";
import { SystemSettingsPage } from "@/pages/SystemSettingsPage";
import i18n from "@/shared/lib/i18n";

const accountId = "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f70";
const systemId = "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f71";
const inverterId = "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f72";
const stringId = "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f73";
const equipmentId = "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f74";

function json(value: unknown, status = 200) {
  return new Response(value === null ? null : JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function storedInverter() {
  return {
    id: inverterId,
    systemId,
    name: "Fronius Symo",
    manufacturer: "Fronius",
    model: "Symo",
    ratedPowerWatts: 8000,
    specificationSnapshot: null,
    effectiveFrom: 1,
    effectiveTo: null,
    version: 1,
    strings: [
      {
        id: stringId,
        inverterId,
        name: "South",
        panelCount: 18,
        panelManufacturer: "Example",
        panelModel: "M450",
        ratedPowerWatts: 8100,
        moduleSpecificationSnapshot: null,
        modulePeakPowerWatts: 450,
        totalPeakPowerWatts: 8100,
        orientationDegrees: 180,
        tiltDegrees: 30,
        temperatureCoefficientPpmPerCelsius: -3400,
        shading: [
          {
            fromMinuteOfDay: 420,
            toMinuteOfDay: 540,
            label: "Chimney",
            lossBasisPoints: 3000,
          },
        ],
        effectiveFrom: 1,
        effectiveTo: null,
      },
    ],
  };
}

function storedEquipment(overrides: Record<string, unknown> = {}) {
  return {
    id: equipmentId,
    systemId,
    kind: "meter",
    name: "Grid meter",
    manufacturer: "Eastron",
    model: "SDM630",
    serialReference: "GRID-1",
    meterRole: "grid",
    capacityWh: null,
    effectiveFrom: 1,
    effectiveTo: null,
    version: 1,
    ...overrides,
  };
}

interface Backend {
  requests: { method: string; url: string; body: unknown }[];
  inverters: unknown[];
  equipment: unknown[];
}

function installBackend(
  permissions: string[],
  inverters: unknown[],
  equipment: unknown[] = [],
): Backend {
  const backend: Backend = { requests: [], inverters, equipment };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      const method = init?.method ?? "GET";
      if (method !== "GET")
        backend.requests.push({
          method,
          url,
          body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
        });
      if (url === "/api/v1/session")
        return json({
          authenticated: true,
          user: { id: accountId, displayName: "Ada" },
          accountId,
          systemIds: [systemId],
          permissions,
          connectors: [],
        });
      const collection = `/api/v1/systems/${systemId}/inverters`;
      if (url === collection && method === "GET")
        return json(backend.inverters);
      if (url === collection && method === "POST") {
        backend.inverters = [storedInverter()];
        return json(storedInverter(), 201);
      }
      if (url === `${collection}/${inverterId}` && method === "PUT")
        return json(storedInverter());
      const devices = `/api/v1/systems/${systemId}/equipment`;
      if (url === devices && method === "GET") return json(backend.equipment);
      if (url === devices && method === "POST") {
        backend.equipment = [storedEquipment()];
        return json(storedEquipment(), 201);
      }
      if (url === `${devices}/${equipmentId}` && method === "PUT")
        return json(storedEquipment());
      if (url === `${devices}/${equipmentId}` && method === "DELETE") {
        backend.equipment = [];
        return json(null, 204);
      }
      if (url.startsWith("/api/v1/equipment-catalog/"))
        return json({
          revision: "t",
          total: 0,
          offset: 0,
          limit: 25,
          items: [],
        });
      // Administration panels load their own data; none of it matters here.
      if (url.startsWith("/api/v1/")) return json([], 200);
      throw new Error(`Unexpected request: ${method} ${url}`);
    }),
  );
  return backend;
}

function renderEquipment() {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter
        initialEntries={[`/systems/${systemId}/settings/equipment`]}
      >
        <Routes>
          <Route
            element={<SystemSettingsPage />}
            path="/systems/:systemId/settings/:section?"
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("equipment section", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("describes a system without equipment by capacity, orientation and tilt", async () => {
    const backend = installBackend(["system_manage"], []);
    const user = userEvent.setup();
    renderEquipment();

    await user.type(
      await screen.findByLabelText("Installed capacity (kWp)"),
      "9.9",
    );
    await user.selectOptions(screen.getByLabelText("Orientation"), "East");
    await user.click(screen.getByRole("button", { name: "Save array" }));

    expect(await screen.findByText("Equipment saved.")).toBeVisible();
    const [request] = backend.requests;
    expect(request?.method).toBe("POST");
    expect(request?.body).toMatchObject({
      name: "Inverter 1",
      strings: [
        {
          name: "Array 1",
          panelCount: 1,
          modulePeakPowerWatts: 9900,
          orientationDegrees: 90,
          tiltDegrees: 30,
          panelManufacturer: null,
          panelModel: null,
        },
      ],
    });
    // After the save the stored equipment is shown in the detailed editor.
    expect(await screen.findByDisplayValue("Fronius Symo")).toBeVisible();
  });

  it("keeps string identifiers and loss inputs when equipment is edited", async () => {
    const backend = installBackend(["system_manage"], [storedInverter()]);
    const user = userEvent.setup();
    renderEquipment();

    const name = await screen.findByLabelText("String name");
    await user.clear(name);
    await user.type(name, "South roof");
    await user.click(screen.getByRole("button", { name: "Save equipment" }));

    expect(await screen.findByText("Equipment saved.")).toBeVisible();
    const [request] = backend.requests;
    expect(request?.method).toBe("PUT");
    expect(request?.url).toBe(
      `/api/v1/systems/${systemId}/inverters/${inverterId}`,
    );
    expect(request?.body).toMatchObject({
      strings: [
        {
          id: stringId,
          name: "South roof",
          temperatureCoefficientPpmPerCelsius: -3400,
          shading: [
            {
              fromMinuteOfDay: 420,
              toMinuteOfDay: 540,
              label: "Chimney",
              lossBasisPoints: 3000,
            },
          ],
        },
      ],
    });
  });

  it("shows the identity a device reported and keeps its serial when equipment is edited", async () => {
    const backend = installBackend(
      ["system_manage"],
      [
        {
          ...storedInverter(),
          serialReference: "2000123456",
          firmwareVersion: "3.10.18.R",
          firmwareChangedAt: Date.UTC(2027, 0, 15),
        },
      ],
    );
    const user = userEvent.setup();
    renderEquipment();

    expect(await screen.findByText("2000123456")).toBeVisible();
    expect(screen.getByText("3.10.18.R")).toBeVisible();
    expect(screen.getByText("(since Jan 15, 2027)")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Save equipment" }));

    expect(await screen.findByText("Equipment saved.")).toBeVisible();
    expect(backend.requests[0]?.body).toMatchObject({
      serialReference: "2000123456",
    });
    expect(backend.requests[0]?.body).not.toHaveProperty("firmwareVersion");
  });

  it("names what is missing instead of saving", async () => {
    const backend = installBackend(["system_manage"], [storedInverter()]);
    const user = userEvent.setup();
    renderEquipment();

    await user.clear(await screen.findByLabelText("String name"));

    expect(
      screen.getByText("The name for string 1 of inverter 1 is missing."),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Save equipment" }),
    ).toBeDisabled();
    expect(backend.requests).toHaveLength(0);
  });

  it("saves a partial string without module count or peak power and shows missing capacity", async () => {
    const backend = installBackend(
      ["system_manage"],
      [{ ...storedInverter(), strings: [] }],
    );
    const user = userEvent.setup();
    renderEquipment();

    await user.click(
      await screen.findByRole("button", {
        name: "Add string to inverter 1",
      }),
    );
    const name = screen.getByLabelText("String name");
    await user.clear(name);
    await user.type(name, "South roof");
    expect(screen.getByTestId("string-capacity")).toHaveTextContent(
      "Capacity missing",
    );
    // Module count and peak power stay empty; orientation and tilt are kept.
    expect(screen.getByLabelText("Modules")).toHaveValue(null);
    expect(screen.getByLabelText("Power (Wp)")).toHaveValue(null);
    await user.click(screen.getByRole("button", { name: "Save equipment" }));

    expect(await screen.findByText("Equipment saved.")).toBeVisible();
    const [request] = backend.requests.filter(
      (entry) => entry.method === "PUT",
    );
    expect(request?.body).toMatchObject({
      strings: [
        {
          name: "South roof",
          panelCount: null,
          modulePeakPowerWatts: null,
          orientationDegrees: 180,
          tiltDegrees: 30,
        },
      ],
    });
  });

  it("lists trackers and lets a string refer to one independently of a string", async () => {
    const backend = installBackend(
      ["system_manage"],
      [
        {
          ...storedInverter(),
          trackers: [
            { id: stringId, number: 1 },
            { id: equipmentId, number: 3 },
          ],
          strings: [],
        },
      ],
    );
    const user = userEvent.setup();
    renderEquipment();

    expect(await screen.findByText("MPPT inputs")).toBeVisible();
    expect(
      screen
        .getAllByLabelText("MPPT number")
        .map((input) => (input as HTMLInputElement).value),
    ).toEqual(["1", "3"]);
    await user.click(
      screen.getByRole("button", { name: "Add string to inverter 1" }),
    );
    await user.selectOptions(screen.getByLabelText("MPPT input"), "3");
    await user.click(screen.getByRole("button", { name: "Save equipment" }));

    expect(await screen.findByText("Equipment saved.")).toBeVisible();
    const [request] = backend.requests.filter(
      (entry) => entry.method === "PUT",
    );
    expect(request?.body).toMatchObject({
      trackers: [
        { id: stringId, number: 1 },
        { id: equipmentId, number: 3 },
      ],
      strings: [{ tracker: 3 }],
    });
  });

  it("creates and edits a meter with its role and a battery with its capacity", async () => {
    const backend = installBackend(["system_manage"], [], [storedEquipment()]);
    const user = userEvent.setup();
    renderEquipment();

    expect(await screen.findByLabelText("Meter role")).toHaveValue("grid");
    expect(screen.getByLabelText("Device name")).toHaveValue("Grid meter");
    await user.click(
      screen.getByRole("button", { name: "Add meter, battery or sensor" }),
    );
    const kinds = screen.getAllByLabelText("Device kind");
    await user.selectOptions(kinds[1] as HTMLElement, "battery");
    expect(screen.getByLabelText("Battery capacity (Wh)")).toHaveValue(null);
    const names = screen.getAllByLabelText("Device name");
    await user.clear(names[1] as HTMLElement);
    await user.type(names[1] as HTMLElement, "House battery");
    await user.type(screen.getByLabelText("Battery capacity (Wh)"), "10240");
    await user.click(screen.getByRole("button", { name: "Save equipment" }));

    expect(await screen.findByText("Equipment saved.")).toBeVisible();
    expect(backend.requests).toContainEqual(
      expect.objectContaining({
        method: "PUT",
        url: `/api/v1/systems/${systemId}/equipment/${equipmentId}`,
        body: expect.objectContaining({
          kind: "meter",
          name: "Grid meter",
          meterRole: "grid",
          capacityWh: null,
        }),
      }),
    );
    expect(backend.requests).toContainEqual(
      expect.objectContaining({
        method: "POST",
        url: `/api/v1/systems/${systemId}/equipment`,
        body: expect.objectContaining({
          kind: "battery",
          name: "House battery",
          meterRole: null,
          capacityWh: 10240,
        }),
      }),
    );
  });

  it("is read-only without management permission", async () => {
    installBackend(["system_read"], [storedInverter()]);
    renderEquipment();

    expect(await screen.findByLabelText("String name")).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Save equipment" }),
    ).not.toBeInTheDocument();
  });
});

describe("administration", () => {
  it("no longer edits system equipment and points to the system's settings", async () => {
    await i18n.changeLanguage("en");
    installBackend(["system_manage"], []);
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter initialEntries={["/administration?section=data-sources"]}>
          <AdministrationPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText("System equipment has moved")).toBeVisible();
    expect(
      await screen.findByRole("link", { name: "Open equipment settings" }),
    ).toHaveAttribute("href", `/systems/${systemId}/settings/equipment`);
    for (const former of [
      "Equipment templates",
      "System resources",
      "Confirm equipment snapshot",
    ])
      expect(screen.queryByText(former)).not.toBeInTheDocument();
  });
});
