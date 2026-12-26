import {
  NOW,
  addDays,
  dailyEnergy,
  dailyReadings,
  type DailyReading,
} from "./time";

export type FleetPeriod = "today" | "week" | "month" | "year";
export type FleetScenario = "mixed" | "stale" | "current";
export type FleetStatus = "current" | "stale" | "none";

export interface FleetPlant {
  id: string;
  name: string;
  capacity: number;
  color: string;
  ratio: number;
}

export const FLEET_PLANTS: FleetPlant[] = [
  { id: "gehann", name: "PV Gehann", capacity: 9.9, color: "var(--brand)", ratio: 1 },
  {
    id: "sbf",
    name: "Demo SBFspot",
    capacity: 5.94,
    color: "var(--primary)",
    ratio: 0.6,
  },
  {
    id: "live",
    name: "Demo Live",
    capacity: 7.2,
    color: "var(--chart-3)",
    ratio: 0.8,
  },
];

export function fleetStatus(
  plant: FleetPlant,
  scenario: FleetScenario,
): FleetStatus {
  if (scenario === "current") return "current";
  if (scenario === "stale") return "stale";
  return plant.id === "gehann" ? "current" : plant.id === "sbf" ? "stale" : "none";
}

export function fleetEnergy(
  plant: FleetPlant,
  date: Date,
  scenario: FleetScenario,
  now = NOW,
): number | null {
  const status = fleetStatus(plant, scenario);
  if (
    status === "none" ||
    (status === "stale" && date > addDays(now, -2))
  ) {
    return null;
  }
  const base = dailyEnergy(date, now);
  return base === null ? null : base * plant.ratio;
}

export function fleetDays(period: FleetPeriod, now = NOW): Date[] {
  if (period === "year") {
    const first = new Date(now.getFullYear(), 0, 1, 12);
    const days: Date[] = [];
    for (let date = first; date <= now; date = addDays(date, 1)) days.push(date);
    return days;
  }
  const count =
    period === "month" ? now.getDate() : period === "week" ? 7 : 1;
  return Array.from({ length: count }, (_, index) =>
    addDays(now, index - count + 1),
  );
}

export function fleetTotal(
  plant: FleetPlant,
  period: FleetPeriod,
  scenario: FleetScenario,
  now = NOW,
): number | null {
  const values = fleetDays(period, now)
    .map((date) => fleetEnergy(plant, date, scenario, now))
    .filter((value): value is number => value !== null);
  return values.length
    ? values.reduce((sum, value) => sum + value, 0)
    : null;
}

export function fleetPower(
  plant: FleetPlant,
  scenario: FleetScenario,
): number | null {
  if (fleetStatus(plant, scenario) !== "current") return null;
  return plant.id === "gehann" ? 0 : plant.id === "sbf" ? 42 : 75;
}

export function fleetLast(
  plant: FleetPlant,
  scenario: FleetScenario,
): string {
  const status = fleetStatus(plant, scenario);
  return status === "current"
    ? "Heute, 16:05 Uhr"
    : status === "stale"
      ? "17.12., 15:50 Uhr"
      : "Noch keine Daten";
}

export function fleetYearValues(
  plant: FleetPlant,
  dates: Date[],
  scenario: FleetScenario,
  now = NOW,
): { label: string; value: number | null }[] {
  return Array.from({ length: 12 }, (_, month) => {
    const measured = dates
      .filter((date) => date.getMonth() === month)
      .map((date) => fleetEnergy(plant, date, scenario, now))
      .filter((value): value is number => value !== null);
    return {
      label: new Date(now.getFullYear(), month, 1, 12)
        .toLocaleDateString("de-DE", { month: "short" })
        .replace(".", ""),
      value: measured.length
        ? measured.reduce((sum, value) => sum + value, 0)
        : null,
    };
  });
}

export type SeasonKey = "winter" | "spring" | "summer" | "autumn";
export type SeasonMode = "average" | "total";

export interface SeasonDefinition {
  key: SeasonKey;
  name: string;
  months: number[];
  caption: string;
  color: string;
  icon: string;
}

export const SEASONS: SeasonDefinition[] = [
  {
    key: "winter",
    name: "Winter",
    months: [11, 0, 1],
    caption: "Dez · Jan · Feb",
    color: "var(--chart-1)",
    icon: "❄️",
  },
  {
    key: "spring",
    name: "Frühling",
    months: [2, 3, 4],
    caption: "Mär · Apr · Mai",
    color: "var(--success)",
    icon: "🌱",
  },
  {
    key: "summer",
    name: "Sommer",
    months: [5, 6, 7],
    caption: "Jun · Jul · Aug",
    color: "var(--brand)",
    icon: "☀️",
  },
  {
    key: "autumn",
    name: "Herbst",
    months: [8, 9, 10],
    caption: "Sep · Okt · Nov",
    color: "var(--warning)",
    icon: "🍂",
  },
];

export const SEASON_YEARS = [2026, 2025, 2024, 2023, 2022];

export interface MonthStats {
  month: number;
  energy: number;
  days: number;
  expected: number;
}

export function seasonMonthStats(
  plant: FleetPlant,
  years: number[],
  scenario: FleetScenario,
  now = NOW,
): MonthStats[] {
  return Array.from({ length: 12 }, (_, month) => {
    let energy = 0;
    let days = 0;
    let expected = 0;
    for (const year of years) {
      const count = new Date(year, month + 1, 0).getDate();
      for (let day = 1; day <= count; day += 1) {
        const date = new Date(year, month, day, 12);
        if (date > now) continue;
        expected += 1;
        const value = fleetEnergy(plant, date, scenario, now);
        if (value === null) continue;
        energy += value;
        days += 1;
      }
    }
    return { month, energy, days, expected };
  });
}

export interface SummaryStats {
  energy: number;
  days: number;
  expected: number;
}

export function seasonSummary(months: MonthStats[]): SummaryStats {
  return months.reduce(
    (sum, month) => ({
      energy: sum.energy + month.energy,
      days: sum.days + month.days,
      expected: sum.expected + month.expected,
    }),
    { energy: 0, days: 0, expected: 0 },
  );
}

export interface SeasonStats extends SeasonDefinition, SummaryStats {}

export function seasonalStats(months: MonthStats[]): SeasonStats[] {
  return SEASONS.map((season) => ({
    ...season,
    ...seasonSummary(months.filter((month) => season.months.includes(month.month))),
  }));
}

export function seasonValue(
  stats: SummaryStats,
  mode: SeasonMode,
): number | null {
  if (!stats.days) return null;
  return mode === "average" ? stats.energy / stats.days : stats.energy;
}

export interface StatisticsRow {
  year: number;
  month: number;
  energy: number | null;
  consumption: number | null;
  days: number;
  expected: number;
  peak: number | null;
}

export function statisticsMonths(
  plant: FleetPlant,
  year: number,
  scenario: FleetScenario,
  now = NOW,
  limitDate: Date = now,
): StatisticsRow[] {
  return Array.from({ length: 12 }, (_, month) => {
    const row = {
      year,
      month,
      energy: 0,
      days: 0,
      expected: 0,
      peak: 0,
    };
    let consumption: number | null = plant.id === "sbf" ? 0 : null;
    const count = new Date(year, month + 1, 0).getDate();
    for (let day = 1; day <= count; day += 1) {
      const date = new Date(year, month, day, 12);
      if (date > limitDate) continue;
      row.expected += 1;
      const value = fleetEnergy(plant, date, scenario, now);
      if (value === null) continue;
      row.days += 1;
      row.energy += value;
      if (consumption !== null) {
        consumption +=
          1.4 +
          0.7 * Math.cos(((month + 0.5) * Math.PI) / 6) +
          0.35 * Math.abs(Math.sin(date.getDate() * 1.7));
      }
      const power =
        Math.max(
          ...dailyReadings(date, 1, now).map((reading) => reading.power),
        ) * plant.ratio;
      row.peak = Math.max(row.peak, power);
    }
    return {
      year,
      month,
      energy: row.days ? row.energy : null,
      consumption: row.days ? consumption : null,
      days: row.days,
      expected: row.expected,
      peak: row.days ? row.peak : null,
    };
  });
}

export interface StatisticTotals {
  energy: number | null;
  consumption: number | null;
  days: number;
  expected: number;
  peak: number | null;
}

export interface StatisticFields {
  energy: number | null;
  consumption: number | null;
  days: number;
  expected: number;
  peak: number | null;
}

export function statisticsSum(rows: StatisticFields[]): StatisticTotals {
  const available = rows.filter((row) => row.days > 0);
  const withConsumption = available.filter(
    (row) => row.consumption !== null,
  );
  return {
    energy: available.length
      ? available.reduce((sum, row) => sum + (row.energy ?? 0), 0)
      : null,
    consumption: withConsumption.length
      ? withConsumption.reduce((sum, row) => sum + (row.consumption ?? 0), 0)
      : null,
    days: rows.reduce((sum, row) => sum + row.days, 0),
    expected: rows.reduce((sum, row) => sum + row.expected, 0),
    peak: available.length
      ? Math.max(...available.map((row) => row.peak ?? 0))
      : null,
  };
}

export interface YearStatistics extends StatisticTotals {
  year: number;
  months: StatisticsRow[];
}

export function statisticsYears(
  plant: FleetPlant,
  scenario: FleetScenario,
  now = NOW,
): YearStatistics[] {
  return SEASON_YEARS.map((year) => {
    const months = statisticsMonths(plant, year, scenario, now);
    return { year, months, ...statisticsSum(months) };
  });
}

export function statisticsCoverage(row: {
  days: number;
  expected: number;
}): number | null {
  return row.expected ? (100 * row.days) / row.expected : null;
}

export function readingTotal(rows: DailyReading[]): number {
  return rows.reduce((sum, row) => sum + (row.energy ?? 0), 0);
}

export type IssueKind = "gap" | "suspect" | "conflict" | "reset" | "rejected" | "lag";

export interface QualityIssue {
  kind: IssueKind;
  label: string;
  date: number;
  time: string;
  source: string;
  detail: string;
  id?: string;
  corrected?: boolean;
}

export const INITIAL_ISSUES: QualityIssue[] = [
  {
    kind: "suspect",
    label: "Verdächtiger Messwert",
    date: 16,
    time: "16:30",
    source: "SolarGehannWR2",
    detail: "208.418.356 W · unplausible Leistung",
    id: "obs-1612",
  },
  {
    kind: "gap",
    label: "Messlücke",
    date: 15,
    time: "12:00–12:15",
    source: "SolarGehannWR1",
    detail: "3 fehlende Intervalle",
  },
  {
    kind: "suspect",
    label: "Verdächtiger Messwert",
    date: 14,
    time: "15:45",
    source: "SolarGehannWR2",
    detail: "207.901.200 W · unplausible Leistung",
    id: "obs-1412",
  },
  {
    kind: "gap",
    label: "Messlücke",
    date: 19,
    time: "09:15–09:25",
    source: "SolarGehannWR1",
    detail: "2 fehlende Intervalle",
  },
  {
    kind: "reset",
    label: "Zähler zurückgesetzt",
    date: 8,
    time: "10:00",
    source: "SolarGehannWR2",
    detail: "Zählerstand zurückgesetzt",
  },
];
