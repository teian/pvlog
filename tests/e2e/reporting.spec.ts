import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const systemId = "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f70";
/** The last complete year, so that the reports do not depend on today's date. */
const priorYear = new Date().getFullYear() - 1;

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/session", (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: systemId, displayName: "Ada" },
        accountId: systemId,
        systemIds: [systemId],
        permissions: ["system_read", "telemetry_read"],
        connectors: [],
      },
    }),
  );
  await page.route(`**/api/v1/systems/${systemId}/overview`, (route) =>
    route.fulfill({
      json: {
        id: systemId,
        name: "Rooftop South",
        timezone: "Europe/Berlin",
        lifecycle: "active",
        inverterCount: 1,
        stringCount: 2,
        capacityWatts: 9200,
        dataState: "current",
        lastSeenEpochMillis: Date.now(),
        locationLabel: "Berlin",
        countryCode: "DE",
        trackerCount: 2,
        dataSourceNames: ["smalog"],
      },
    }),
  );
  await page.route(
    `**/api/v1/systems/${systemId}/reporting/statistics`,
    (route) =>
      route.fulfill({
        json: {
          systemId,
          generationEnergyWh: 930_000,
          consumptionEnergyWh: 65_000,
          peakGenerationPowerWatts: 8400,
          firstObservationAtEpochMillis: Date.UTC(priorYear, 0, 1),
          lastObservationAtEpochMillis: Date.UTC(priorYear, 1, 28),
          coverageBasisPoints: 9900,
          firstMeasuredDate: `${String(priorYear)}-01-01`,
          lastMeasuredDate: `${String(priorYear)}-02-28`,
          monthly: [0, 1].map((month) => ({
            bucketStartEpochMillis: Date.UTC(priorYear, month, 1),
            generationEnergyWh: 465_000,
            consumptionEnergyWh: 32_500,
            coverageBasisPoints: 9900,
            measuredDays: 28,
            peakGenerationPowerWatts: 8400,
          })),
        },
      }),
  );
  await page.route(`**/api/v1/systems/${systemId}/seasonal`, (route) =>
    route.fulfill({
      json: {
        systemId,
        seasons: [],
        firstMeasuredDate: `${String(priorYear)}-01-01`,
        lastMeasuredDate: `${String(priorYear)}-07-31`,
        months: [1, 4, 7].map((month) => ({
          year: priorYear,
          month,
          generationEnergyWh: month * 100_000,
          measuredDays: 28,
        })),
      },
    }),
  );
  await page.route(`**/api/v1/systems/${systemId}/weather-forecast`, (route) =>
    route.fulfill({
      json: {
        systemId,
        issuedAtEpochMillis: null,
        attribution: null,
        points: [],
      },
    }),
  );
});

test("opens every reporting view from the design navigation", async ({
  page,
}) => {
  await page.goto("/systems");
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Systems" }),
  ).toBeVisible();
  // The name also appears in the sidebar and among the systems that need
  // attention, so the assertion names the table it actually cares about.
  await expect(
    page.getByRole("table").getByRole("link", { name: "Rooftop South" }),
  ).toBeVisible();

  for (const [label, heading, content] of [
    ["Statistics", "Statistics", "930 kWh"],
    ["Seasonal", "Seasons", "Winter"],
    ["Weather", "Weather", /no weather forecast/iu],
  ] as const) {
    await page.getByRole("link", { name: label, exact: true }).click();
    await expect(
      page.getByRole("heading", { exact: true, level: 1, name: heading }),
    ).toBeVisible();
    // Real content and not only the page frame has to be accessible.
    await expect(
      page.getByRole("main").getByText(content).first(),
    ).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, label).toEqual([]);
  }
});

test("shows permission failures inside the application shell", async ({
  page,
}) => {
  await page.unroute("**/api/v1/session");
  await page.route("**/api/v1/session", (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: systemId, displayName: "Ada" },
        accountId: systemId,
        systemIds: [systemId],
        permissions: [],
        connectors: [],
      },
    }),
  );

  await page.goto("/statistics");

  await expect(page).toHaveURL(/\/forbidden$/);
  await expect(
    page.getByRole("heading", { name: /access denied/i }),
  ).toBeVisible();
  await expect(page.getByRole("navigation")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /return to dashboard/i }),
  ).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});
