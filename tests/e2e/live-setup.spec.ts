import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

/**
 * Opt-in pass over the guided setup against a fresh backend: the first
 * sign-in, the setup of a system and its data source, the shared ingestion
 * fixture sent through the credential the setup issued, the assignment of the
 * devices it reports and a dashboard with data. `scripts/e2e/live-setup.mjs`
 * starts a fresh SQLite or PostgreSQL instance with one user and runs it:
 *   bun scripts/e2e/live-setup.mjs sqlite|postgres
 */
const live = process.env.PVLOG_E2E_SETUP === "1";
const email = process.env.PVLOG_E2E_EMAIL ?? "";
const password = process.env.PVLOG_E2E_PASSWORD ?? "";
/** The backend itself, which the fixture is sent to like a logger would. */
const backend = process.env.PVLOG_E2E_BACKEND ?? "";

const FIXTURE = "tests/fixtures/ingest/smalog-schema-v1.request.json";
/** Polling pages and first compiles of the Vite server take their time. */
const TIMEOUT_MILLIS = 30_000;

interface Fixture {
  measurements: { measuredAt: number }[];
  energySamples: { measuredAt: number }[];
  dailySummaries: { date: string }[];
  events: { occurredAt: number }[];
}

/**
 * The fixture's readings lie in 2027; moves them so that the newest one is a
 * minute old, which is what a running logger delivers.
 */
function currentFixture(): Fixture {
  const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;
  const newest = Math.max(
    ...fixture.measurements.map((item) => item.measuredAt),
  );
  const shift = Math.floor(Date.now() / 1000) - 60 - newest;
  const shiftDays = Math.round(shift / 86_400);
  for (const item of [...fixture.measurements, ...fixture.energySamples]) {
    item.measuredAt += shift;
  }
  for (const item of fixture.events) {
    item.occurredAt += shift;
  }
  for (const item of fixture.dailySummaries) {
    const date = new Date(`${item.date}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + shiftDays);
    item.date = date.toISOString().slice(0, 10);
  }
  return fixture;
}

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { exact: true, name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: TIMEOUT_MILLIS,
  });
}

/** Reads an API resource with the browser's session. */
async function api<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(async (resource) => {
    const response = await fetch(resource, { credentials: "include" });
    if (!response.ok) throw new Error(`${resource}: ${response.status}`);
    return (await response.json()) as T;
  }, path);
}

test.describe("guided setup against a fresh backend", () => {
  test.skip(!live, "run through scripts/e2e/live-setup.mjs");

  test("leads from the first sign-in to a dashboard with data", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.setViewportSize({ width: 1440, height: 1000 });

    await test.step("the first sign-in leads to the setup", async () => {
      await signIn(page);
      await expect(page).toHaveURL(/\/setup$/, { timeout: TIMEOUT_MILLIS });
    });

    await test.step("the system is created with its name only", async () => {
      await page.getByLabel("System name").fill("Roof");
      await page
        .getByRole("button", { name: "Create system and continue" })
        .click();
      await expect(
        page.getByRole("radio", { name: /Detect automatically/ }),
      ).toBeVisible({ timeout: TIMEOUT_MILLIS });
      await page.getByRole("radio", { name: /Detect automatically/ }).check();
      await page.getByRole("button", { name: "Open system" }).click();
      await expect(page).toHaveURL(/\/systems\/[^/]+$/, {
        timeout: TIMEOUT_MILLIS,
      });
      const createdId = new URL(page.url()).pathname.split("/").at(-1);
      await page.goto(`/setup/${createdId}`);
    });

    const { apiKey, systemId } =
      await test.step("a data source issues its credential", async () => {
        await page.getByRole("button", { name: "Create data source" }).click();
        const keyField = page.getByRole("textbox", { name: "API key" });
        await expect(keyField).not.toHaveValue("", { timeout: TIMEOUT_MILLIS });
        const credentials = {
          apiKey: await keyField.inputValue(),
          systemId: await page
            .getByRole("textbox", { name: "System ID" })
            .inputValue(),
        };
        await page
          .getByRole("button", { name: "I have copied the configuration" })
          .click();
        await expect(page.getByRole("status")).toContainText(
          "Waiting for the first reading",
        );
        return credentials;
      });

    await test.step("the logger sends the shared fixture", async () => {
      const response = await request.post(
        `${backend}/api/v1/systems/${systemId}/ingest`,
        {
          headers: { authorization: `Bearer ${apiKey}` },
          data: currentFixture(),
        },
      );
      expect(response.status(), await response.text()).toBeLessThan(300);
      await expect(page.getByText("Your system is receiving data")).toBeVisible(
        { timeout: TIMEOUT_MILLIS },
      );
    });

    await test.step("the reported devices are assigned without a question", async () => {
      // The logger profile declares the standard channels, so both inverters
      // are created with their channels; nothing is left to be adopted.
      const serials = async () => {
        const inverters = await api<{ serialReference: string }[]>(
          page,
          `/api/v1/systems/${systemId}/inverters`,
        );
        return inverters.map((inverter) => inverter.serialReference).sort();
      };
      await expect
        .poll(serials, { timeout: TIMEOUT_MILLIS })
        .toEqual(["2000123456", "3000654321"]);
      await expect(
        page.getByRole("textbox", { name: "Inverter name" }),
      ).toHaveCount(0);
      const channels = await api<{ channelKey: string; targetKind: string }[]>(
        page,
        `/api/v1/systems/${systemId}/channels`,
      );
      const powers = channels.filter((channel) =>
        /^inv\.\d+\.(ac|mppt\.\d+)\.power$/u.test(channel.channelKey),
      );
      expect(powers.length).toBeGreaterThan(0);
      expect(
        powers.filter((channel) => channel.targetKind === "unassigned"),
      ).toEqual([]);
    });

    await test.step("the dashboard shows the data", async () => {
      await page.goto("/");
      await expect(
        page.getByRole("navigation", { name: "Primary navigation" }),
      ).toBeVisible({ timeout: TIMEOUT_MILLIS });
      await expect(
        page.getByRole("cell", { name: "Receiving data" }),
      ).toBeVisible({ timeout: TIMEOUT_MILLIS });
      await expect(
        page.getByRole("heading", { name: "No data yet" }),
      ).toHaveCount(0);
      const dashboard = await api<{
        dataState: string;
        generationWatts: number;
        ingestion: { acceptedToday: number };
      }>(page, "/api/v1/dashboard");
      expect(dashboard.dataState).toBe("current");
      expect(dashboard.generationWatts).toBeGreaterThan(0);
      expect(dashboard.ingestion.acceptedToday).toBeGreaterThan(0);
    });

    expect(pageErrors).toEqual([]);
  });
});
