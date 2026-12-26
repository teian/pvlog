import {
  formatCalendarDate,
  formatCapacity,
  formatChange,
  formatEnergy,
  formatInstant,
  formatMonth,
  formatNumber,
  formatPercent,
  formatPower,
  formatQuantity,
  localDate,
} from "@/shared/lib/format";
import { describe, expect, it } from "vitest";

/** Makes the no-break spaces of formatted values readable in expectations. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/gu, " ");

describe("value formats", () => {
  it.each([
    ["de", "99,4 %"],
    ["en", "99.4%"],
  ])("writes a percentage in %s", (locale, expected) => {
    expect(plain(formatPercent(0.994, locale))).toBe(expected);
  });

  it.each([
    ["de", 0.125, "+12,5 %"],
    ["de", -1, "−100 %"],
    ["en", -0.031, "−3.1%"],
    ["en", 0, "0%"],
  ])("writes a change with its sign in %s", (locale, change, expected) => {
    expect(plain(formatChange(change, locale))).toBe(expected);
  });

  it("changes the unit of energy and power with their size", () => {
    expect(plain(formatEnergy(845_240, "de"))).toBe("845,2 kWh");
    expect(plain(formatEnergy(9_354_000, "de"))).toBe("9,35 MWh");
    expect(plain(formatEnergy(0, "de"))).toBe("0 kWh");
    expect(plain(formatPower(850, "en"))).toBe("850 W");
    expect(plain(formatPower(7_420, "en"))).toBe("7.42 kW");
  });

  it("shows a missing value as a dash and never as zero", () => {
    for (const text of [
      formatNumber(null, "de"),
      formatQuantity(undefined, "W", "de"),
      formatPercent(Number.NaN, "de"),
      formatChange(null, "de"),
      formatEnergy(null, "de"),
      formatPower(undefined, "de"),
      formatInstant(null, "de"),
      formatCalendarDate(undefined, "de"),
    ])
      expect(text).toBe("—");
  });

  it("treats a capacity of zero as unknown", () => {
    expect(formatCapacity(0, "de")).toBe("—");
    expect(formatCapacity(null, "de")).toBe("—");
    expect(plain(formatCapacity(19_520, "de"))).toBe("19,52 kWp");
  });

  it("does not turn a rounded negative number into minus zero", () => {
    expect(formatNumber(-0.01, "de")).toBe("0");
    expect(formatNumber(-2.5, "de")).toBe("−2,5");
  });
});

describe("date formats", () => {
  const lateEvening = Date.UTC(2026, 5, 30, 22, 30);

  it("gives a time in the timezone of the system", () => {
    expect(formatInstant(lateEvening, "de", "Europe/Berlin")).toBe(
      "01.07.26, 00:30",
    );
    expect(formatInstant(lateEvening, "de", "America/New_York")).toBe(
      "30.06.26, 18:30",
    );
  });

  it("assigns an instant to the local date", () => {
    expect(localDate(lateEvening, "Europe/Berlin")).toBe("2026-07-01");
    expect(localDate(lateEvening, "UTC")).toBe("2026-06-30");
  });

  it("names calendar dates and months independently of the browser", () => {
    expect(formatCalendarDate("2026-01-01", "de")).toBe("01.01.2026");
    expect(formatMonth(3, "de")).toBe("März");
    expect(formatMonth(12, "en", "short")).toBe("Dec");
  });
});
