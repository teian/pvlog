import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SystemSettingsPage } from "@/pages/SystemSettingsPage";
import i18n from "@/shared/lib/i18n";

const systemId = "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f71";

function json(value: unknown, status = 200) {
  return new Response(value === null ? null : JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function schema(overrides: Record<string, unknown>) {
  return {
    id: "fronius-symo-gen24-10-0",
    kind: "inverter",
    manufacturer: "Fronius",
    model: "Symo GEN24 10.0",
    modelAliases: ["GEN24 10"],
    revision: "test-1",
    source: "system",
    description: "System schema",
    catalogEntryId: "fronius-symo-gen24-10-0",
    attributes: {
      ratedPowerWatts: 10000,
      phaseCount: 3,
      mpptCount: 2,
      capacityWh: null,
      nominalVoltageMillivolts: null,
      efficiencyBasisPoints: null,
      meterRole: null,
    },
    mappings: [
      {
        sourceKey: "inv.{serial}.status",
        targetKey: "inv.{serial}.status",
        displayName: "Device status",
        dataType: "integer",
        unit: "code",
        scale: 0,
        aggregation: "last",
        targetKind: "inverter",
        statusLabels: [{ code: 7, label: "Running", state: "running" }],
      },
    ],
    createdAtEpochMillis: null,
    updatedAtEpochMillis: null,
    version: 1,
    ...overrides,
  };
}

interface Backend {
  requests: { method: string; url: string; body: unknown }[];
  schemas: Record<string, unknown>[];
}

function installBackend(permissions: string[]): Backend {
  const backend: Backend = {
    requests: [],
    schemas: [
      schema({}),
      schema({
        id: "custom-test-inverter",
        manufacturer: "Test Vendor",
        model: "Test Inverter",
        source: "user",
        catalogEntryId: null,
        description: "Custom schema",
      }),
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? JSON.parse(init.body) : null;
      if (method !== "GET") backend.requests.push({ method, url, body });
      if (url === "/api/v1/session")
        return json({
          authenticated: true,
          user: {
            id: "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f70",
            displayName: "Ada",
          },
          accountId: "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f70",
          systemIds: [systemId],
          permissions,
          connectors: [],
        });
      if (url === `/api/v1/systems/${systemId}`)
        return json({
          id: systemId,
          name: "PV Gehann",
          lifeCycle: "active",
          timezone: "Europe/Berlin",
        });
      const collection = `/api/v1/systems/${systemId}/device-schemas`;
      if (url.startsWith(`${collection}?`) && method === "GET") {
        const parameters = new URL(url, "http://localhost").searchParams;
        const kind = parameters.get("kind");
        const source = parameters.get("source");
        const search = parameters.get("search")?.toLowerCase();
        const items = backend.schemas.filter((entry) => {
          const record = entry as {
            kind: string;
            source: string;
            manufacturer: string;
            model: string;
          };
          return (
            (!kind || record.kind === kind) &&
            (!source || record.source === source) &&
            (!search ||
              `${record.manufacturer} ${record.model}`
                .toLowerCase()
                .includes(search))
          );
        });
        return json({
          revision: "test-1",
          total: items.length,
          offset: 0,
          limit: 50,
          items,
        });
      }
      if (url.startsWith(`${collection}/`) && method === "PUT") {
        const id = decodeURIComponent(url.slice(collection.length + 1));
        const existing = backend.schemas.find(
          (entry) => (entry as { id: string }).id === id,
        );
        const stored = schema({
          ...body,
          id,
          source: "user",
          revision: String(
            Number((existing as { version?: number })?.version ?? 0) + 1,
          ),
          version: Number((existing as { version?: number })?.version ?? 0) + 1,
        });
        backend.schemas = [
          ...backend.schemas.filter(
            (entry) => (entry as { id: string }).id !== id,
          ),
          stored,
        ];
        return json(stored);
      }
      if (url.startsWith(`${collection}/`) && method === "DELETE") {
        const id = decodeURIComponent(url.slice(collection.length + 1));
        const userIndex = backend.schemas.findIndex(
          (entry) =>
            (entry as { id: string; source: string }).id === id &&
            (entry as { source: string }).source === "user",
        );
        if (userIndex >= 0) {
          backend.schemas.splice(userIndex, 1);
        }
        if (id === "fronius-symo-gen24-10-0") {
          backend.schemas = [
            ...backend.schemas.filter(
              (entry) => (entry as { id: string }).id !== id,
            ),
            schema({}),
          ];
        }
        return json(null, 204);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    }),
  );
  return backend;
}

function renderSchemas() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[`/systems/${systemId}/settings/device-schemas`]}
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
  return client;
}

describe("device schemas section", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("lists schemas, shows mappings and filters by kind", async () => {
    const backend = installBackend(["system_manage"]);
    renderSchemas();
    expect(await screen.findByText("2 schemas")).toBeVisible();
    expect(
      (await screen.findAllByText("Fronius Symo GEN24 10.0")).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Test Vendor Test Inverter")).toBeVisible();
    expect(screen.getByText("7 → Running (Running)")).toBeVisible();
    expect(screen.getAllByText("inv.{serial}.status").length).toBe(2);

    await userEvent.selectOptions(
      screen.getByLabelText("Device kind"),
      "battery",
    );
    expect(await screen.findByText("No schemas found")).toBeVisible();
    expect(
      backend.requests.some((request) => request.url.includes("kind=battery")),
    ).toBe(false);
    expect(
      vi
        .mocked(fetch)
        .mock.calls.some(([input]) => String(input).includes("kind=battery")),
    ).toBe(true);
  });

  it("overrides and then deletes a system schema, restoring the bundled one", async () => {
    const backend = installBackend(["system_manage"]);
    renderSchemas();
    await screen.findAllByText("Fronius Symo GEN24 10.0");
    await userEvent.click(screen.getByRole("button", { name: "Customize" }));
    expect(screen.getByText("Override system schema")).toBeVisible();
    const description = screen.getByLabelText("Description");
    await userEvent.clear(description);
    await userEvent.type(description, "Operator override");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(
        backend.requests.some(
          (request) =>
            request.method === "PUT" &&
            request.url.endsWith("/device-schemas/fronius-symo-gen24-10-0"),
        ),
      ).toBe(true);
    });
    const put = backend.requests.find((request) => request.method === "PUT");
    expect((put?.body as { description: string }).description).toBe(
      "Operator override",
    );
    expect((await screen.findAllByText("User")).length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Delete schema" }),
    );
    await waitFor(() => {
      expect(
        backend.requests.some((request) => request.method === "DELETE"),
      ).toBe(true);
    });
    expect((await screen.findAllByText("System")).length).toBeGreaterThan(0);
  });

  it("is read-only without system management permission", async () => {
    installBackend([]);
    renderSchemas();
    await screen.findByText("2 schemas");
    expect(
      screen.queryByRole("button", { name: "New schema" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Customize" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Edit" }),
    ).not.toBeInTheDocument();
  });
});
