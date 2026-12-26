import {
  expectedDays,
  measuredSpan,
} from "@/features/reporting/utils/measuredSpan";
import {
  bestByAverage,
  energyValue,
  monthTotals,
  seasonTotals,
} from "@/features/reporting/utils/seasonalPeriods";
import { statisticsCsv } from "@/features/reporting/utils/statisticsCsv";
import {
  bestCompletedYear,
  comparePriorYear,
  dayCoverage,
  statisticsYears,
} from "@/features/reporting/utils/statisticsPeriods";
import {
  weatherCondition,
  weatherDays,
} from "@/features/reporting/utils/weatherDays";
import { describe, expect, it } from "vitest";

const BERLIN = "Europe/Berlin";
const TODAY = "2026-03-10";

/** Local midnight of the first day of a month in Berlin, in winter time. */
const winterMonth = (year: number, month: number) =>
  Date.UTC(year, month - 1, 1) - 3_600_000;

function month(year: number, index: number, energy: number, days: number) {
  return {
    bucketStartEpochMillis: winterMonth(year, index),
    generationEnergyWh: energy,
    consumptionEnergyWh: null,
    coverageBasisPoints: 0,
    measuredDays: days,
    peakGenerationPowerWatts: energy / 10,
  };
}

const span = { firstDate: "2025-01-15", lastDate: "2026-03-10" };

describe("expected days", () => {
  const dates = {
    firstMeasuredDate: "2025-01-15",
    lastMeasuredDate: "2026-03-08",
  };

  it("does not expect a value for the running day before one arrived", () => {
    expect(measuredSpan(dates, TODAY, false)?.lastDate).toBe("2026-03-09");
    expect(
      measuredSpan({ ...dates, lastMeasuredDate: TODAY }, TODAY, false)
        ?.lastDate,
    ).toBe(TODAY);
  });

  it("expects nothing of an archived system after its last value", () => {
    expect(measuredSpan(dates, TODAY, true)?.lastDate).toBe("2026-03-08");
    expect(
      measuredSpan(
        { firstMeasuredDate: null, lastMeasuredDate: null },
        TODAY,
        false,
      ),
    ).toBeNull();
  });

  it("counts only days within the span, also across clock changes", () => {
    expect(expectedDays(span, "2025-01-01", "2025-01-31")).toBe(17);
    expect(expectedDays(span, "2025-03-01", "2025-03-31")).toBe(31);
    expect(expectedDays(span, "2024-01-01", "2024-12-31")).toBe(0);
  });
});

describe("statistics by calendar year", () => {
  const years = statisticsYears(
    {
      monthly: [
        month(2025, 1, 100_000, 17),
        month(2025, 2, 300_000, 28),
        month(2026, 1, 200_000, 31),
        month(2026, 3, 90_000, 9),
      ],
    },
    span,
    BERLIN,
    TODAY,
  );

  it("lists the months of the span and marks missing ones", () => {
    expect(years.map((year) => year.year)).toEqual([2026, 2025]);
    expect(years[0]?.months.map((row) => row.month)).toEqual([1, 2, 3]);
    expect(years[0]?.months[1]).toMatchObject({
      generationEnergyWh: null,
      measuredDays: 0,
      expectedDays: 28,
    });
    expect(years[0]?.months[2]?.running).toBe(true);
    expect(years[0]).toMatchObject({
      generationEnergyWh: 290_000,
      consumptionEnergyWh: null,
      peakGenerationPowerWatts: 20_000,
      measuredDays: 40,
      expectedDays: 69,
      running: true,
    });
  });

  it("measures coverage by days", () => {
    expect(dayCoverage({ measuredDays: 40, expectedDays: 80 })).toBe(0.5);
    expect(dayCoverage({ measuredDays: 0, expectedDays: 0 })).toBeNull();
  });

  it("compares only months measured in both years and part of the running one", () => {
    const comparison = comparePriorYear(
      years[0]?.months ?? [],
      years[1]?.months ?? [],
      60_000,
    );
    expect([...comparison.energyByMonth]).toEqual([
      [1, 100_000],
      [2, 300_000],
      [3, 60_000],
    ]);
    // 200 + 90 against 100 + 60; February has no value this year.
    expect(comparison.change).toBeCloseTo(290 / 160 - 1);
    expect(
      comparePriorYear(years[1]?.months ?? [], [], null).change,
    ).toBeNull();
  });

  it("does not call the running year the best one", () => {
    expect(bestCompletedYear(years)?.year).toBe(2025);
  });

  it("exports readable periods with numbers of the language", () => {
    const header = {
      period: "Zeitraum",
      generation: "Erzeugung (kWh)",
      consumption: "Verbrauch (kWh)",
      peak: "Spitze (kW)",
      coverage: "Abdeckung (%)",
    };
    const german = statisticsCsv(
      years[1]?.months.slice(0, 1) ?? [],
      header,
      "de",
    );
    expect(german).toBe(
      "\uFEFFZeitraum;Erzeugung (kWh);Verbrauch (kWh);Spitze (kW);Abdeckung (%)\r\n2025-01;100;;10;100\r\n",
    );
    const english = statisticsCsv(
      [{ ...years[0]!, generationEnergyWh: 1_234_560 }],
      header,
      "en",
    );
    expect(english).toContain("\r\n2026,1234.56,,20,58\r\n");
  });
});

describe("seasonal comparison", () => {
  const report = {
    months: [
      { year: 2025, month: 2, generationEnergyWh: 28_000, measuredDays: 28 },
      { year: 2025, month: 6, generationEnergyWh: 600_000, measuredDays: 30 },
      { year: 2026, month: 2, generationEnergyWh: 42_000, measuredDays: 14 },
    ],
  };

  it("sums months over the chosen years only", () => {
    const all = monthTotals(report, span, [2025, 2026]);
    expect(all[1]).toMatchObject({
      energyWh: 70_000,
      measuredDays: 42,
      expectedDays: 56,
    });
    expect(monthTotals(report, span, [2026])[5]).toMatchObject({
      measuredDays: 0,
      expectedDays: 0,
    });
  });

  it("averages over measured days and leaves out empty seasons", () => {
    const seasons = seasonTotals(monthTotals(report, span, [2025, 2026]));
    expect(seasons.map((season) => energyValue(season, "average"))).toEqual([
      70_000 / 42,
      null,
      20_000,
      null,
    ]);
    expect(bestByAverage(seasons)?.season).toBe("summer");
    expect(
      bestByAverage(seasonTotals(monthTotals(report, span, []))),
    ).toBeNull();
  });
});

describe("weather days", () => {
  const hour = (at: number, cloud: number | null, irradiance: number) => ({
    intervalStartEpochMillis: at,
    intervalEndEpochMillis: at + 3_600_000,
    irradianceWattsPerSquareMetre: irradiance,
    ambientTemperatureMillicelsius: cloud === null ? null : cloud,
    windSpeedMillimetresPerSecond: null,
    cloudCoverBasisPoints: cloud,
    predictedEnergyWh: irradiance === 0 ? null : 500,
  });

  it("groups hours by the day of the system, not of the browser", () => {
    const lateEvening = Date.UTC(2026, 2, 9, 23, 30);
    expect(
      weatherDays([hour(lateEvening, 1000, 0)], BERLIN).map((day) => day.date),
    ).toEqual(["2026-03-10"]);
    expect(
      weatherDays([hour(lateEvening, 1000, 0)], "UTC").map((day) => day.date),
    ).toEqual(["2026-03-09"]);
  });

  it("derives the condition from the clouds in daylight", () => {
    const noon = Date.UTC(2026, 2, 9, 11);
    const [day] = weatherDays(
      [
        hour(noon, 1000, 600),
        hour(noon + 3_600_000, 2000, 500),
        hour(noon + 9 * 3_600_000, 10_000, 0),
      ],
      BERLIN,
    );
    expect(day).toMatchObject({
      condition: "sunny",
      highestCelsius: 10,
      lowestCelsius: 1,
      energyWh: 1000,
    });
    expect(day?.cloudCover).toBeCloseTo(0.15);
  });

  it("distinguishes clear, broken and closed skies", () => {
    expect([0.1, 0.4, 0.7, 0.95, null].map(weatherCondition)).toEqual([
      "sunny",
      "partlyCloudy",
      "cloudy",
      "overcast",
      "unknown",
    ]);
  });
});
