export type Period = "day" | "week" | "month" | "year";

export const NOW = new Date(2026, 11, 19, 12);

export const PERIOD_NAMES: Record<Period, string> = {
  day: "Tag",
  week: "Woche",
  month: "Monat",
  year: "Jahr",
};

export function de(value: number, digits = 2): string {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function dateString(date: Date): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function longDate(date: Date): string {
  return date.toLocaleDateString("de-DE", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function shortDate(date: Date): string {
  return date.toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
  });
}

export function sameDay(a: Date, b: Date): boolean {
  return dateString(a) === dateString(b);
}

export function addDays(date: Date, days: number): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + days,
    12,
  );
}

export function startOf(date: Date, period: Period): Date {
  let next = new Date(date);
  next.setHours(12, 0, 0, 0);
  if (period === "week") next = addDays(next, -((next.getDay() + 6) % 7));
  if (period === "month") next.setDate(1);
  if (period === "year") next = new Date(next.getFullYear(), 0, 1, 12);
  return next;
}

export function shiftPeriod(date: Date, amount: number, period: Period): Date {
  const start = startOf(date, period);
  if (period === "day") return addDays(start, amount);
  if (period === "week") return addDays(start, amount * 7);
  if (period === "month")
    return new Date(start.getFullYear(), start.getMonth() + amount, 1, 12);
  return new Date(start.getFullYear() + amount, 0, 1, 12);
}

/** Deterministic illustrative daily yield in kWh. */
export function dailyEnergy(date: Date, now = NOW): number | null {
  if (date > now) return null;
  if (sameDay(date, now)) return 0.919;
  if (sameDay(date, addDays(now, -1))) return 2.832;
  const seed =
    date.getDate() * 13 + date.getMonth() * 29 + date.getFullYear();
  const season =
    0.8 + 3.1 * Math.pow(Math.sin((Math.PI * (date.getMonth() + 0.5)) / 12), 2);
  return season * (0.35 + Math.abs(Math.sin(seed * 1.73)) * 1.6);
}

export const WEATHER_KINDS = [
  { icon: "☀️", label: "Sonnig" },
  { icon: "🌤️", label: "Heiter" },
  { icon: "☁️", label: "Bewölkt" },
  { icon: "🌧️", label: "Regen" },
] as const;

export interface WeatherInfo {
  icon: string;
  label: string;
  condition?: number;
  temperature: number;
  days?: number;
  sunnyDays?: number;
}

export function dailyWeather(date: Date, hour = 12): WeatherInfo {
  const seed =
    date.getFullYear() * 365 + date.getMonth() * 31 + date.getDate();
  const variation = Math.sin(seed * 1.73);
  const cloud = Math.abs(
    Math.sin(seed * 2.13 + Math.floor(hour / 3) * 0.8),
  );
  const condition: 0 | 1 | 2 | 3 =
    cloud < 0.3 ? 0 : cloud < 0.55 ? 1 : cloud < 0.85 ? 2 : 3;
  const temperature = Math.round(
    3 +
      19 * Math.sin((Math.PI * (date.getMonth() + 0.5)) / 12) ** 2 +
      variation * 3 +
      2 * Math.cos(((hour - 14) * Math.PI) / 12),
  );
  const kind = WEATHER_KINDS[condition];
  return { ...kind, condition, temperature };
}

export function monthlyWeather(date: Date, now = NOW): WeatherInfo {
  const days = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const samples = Array.from({ length: days }, (_, index) =>
    addDays(date, index),
  )
    .filter((day) => day <= now)
    .map((day) => dailyWeather(day));
  const counts = WEATHER_KINDS.map(
    (_, index) => samples.filter((weather) => weather.condition === index).length,
  );
  let dominantIndex = 0;
  for (let index = 1; index < counts.length; index += 1) {
    if ((counts[index] ?? 0) > (counts[dominantIndex] ?? 0)) dominantIndex = index;
  }
  const dominant = WEATHER_KINDS[dominantIndex] ?? WEATHER_KINDS[0];
  return {
    ...dominant,
    temperature: Math.round(
      samples.reduce((sum, weather) => sum + weather.temperature, 0) /
        Math.max(samples.length, 1),
    ),
    label: "Überwiegend " + dominant.label.toLowerCase(),
    sunnyDays: (counts[0] ?? 0) + (counts[1] ?? 0),
    days: samples.length,
  };
}

export function weatherForRow(
  row: { date: Date; energy: number | null },
  period: Period,
  index: number,
  now = NOW,
): WeatherInfo | null {
  if (row.energy === null) return null;
  if (period === "year") return monthlyWeather(row.date, now);
  return dailyWeather(row.date, period === "day" ? 9 + index / 12 : 12);
}

export function weatherText(weather: WeatherInfo): string {
  return `${weather.label}, ${weather.days ? "Ø " : ""}${weather.temperature} °C`;
}

export function dailyReadings(
  date: Date,
  deviceFactor = 1,
  now = NOW,
): { date: Date; label: string; power: number; energy: number; cumulative: number }[] {
  const anchors = [
    0, 0, 0, 45, 20, 80, 95, 85, 110, 80, 125, 100, 95, 180, 120, 110, 220,
    170, 195, 280, 300, 460, 636, 310, 250, 155, 205, 190, 240, 110, 95, 180,
    145, 120, 90, 170, 170, 170, 100, 125, 145, 60, 55, 40, 65, 90, 90, 240,
    160, 130, 110, 0, 0, 0, 15, 0, 90, 20, 70, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0,
  ];
  const total = dailyEnergy(date, now) ?? 0;
  anchors.push(...Array<number>(11).fill(0));
  const raw = anchors.map(
    (value, index) =>
      value *
      Math.max(
        0,
        1 + 0.12 * Math.sin(index * 2.7 + (sameDay(date, now) ? 0 : date.getDate())),
      ),
  );
  const rawEnergy = raw.reduce((sum, value) => sum + value, 0) / 12 / 1000;
  let cumulative = 0;
  return raw.map((value, index) => {
    const power = rawEnergy === 0 ? 0 : (value * total) / rawEnergy;
    const energy = power / 12 / 1000;
    cumulative += energy;
    return {
      date: new Date(date),
      label: `${String(9 + Math.floor(index / 12)).padStart(2, "0")}:${String((index % 12) * 5).padStart(2, "0")}`,
      power: power * deviceFactor,
      energy: energy * deviceFactor,
      cumulative: cumulative * deviceFactor,
    };
  });
}

export interface DailyReading {
  date: Date;
  label: string;
  power?: number;
  energy: number | null;
  cumulative?: number;
}

export function readings(
  date: Date,
  period: Period,
  deviceFactor = 1,
  now = NOW,
): DailyReading[] {
  if (period === "day") return dailyReadings(date, deviceFactor, now);
  const start = startOf(date, period);
  const count =
    period === "week"
      ? 7
      : period === "month"
        ? new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
        : 12;
  return Array.from({ length: count }, (_, index) => {
    const rowDate =
      period === "year"
        ? new Date(start.getFullYear(), index, 1, 12)
        : addDays(start, index);
    let energy = dailyEnergy(rowDate, now);
    if (period === "year") {
      energy = null;
      const daysInMonth = new Date(rowDate.getFullYear(), index + 1, 0).getDate();
      for (let day = 1; day <= daysInMonth; day += 1) {
        const value = dailyEnergy(
          new Date(rowDate.getFullYear(), index, day, 12),
          now,
        );
        if (value !== null) energy = (energy ?? 0) + value;
      }
    }
    return {
      date: rowDate,
      label:
        period === "week"
          ? rowDate.toLocaleDateString("de-DE", { weekday: "short" })
          : period === "month"
            ? String(index + 1)
            : rowDate.toLocaleDateString("de-DE", { month: "short" }),
      energy: energy === null ? null : energy * deviceFactor,
    };
  });
}

export interface ForecastDay {
  label: string;
  icon: string;
  weather: string;
  energy: number;
}

export const FORECAST_DAYS: ForecastDay[] = [
  { label: "So., 20. Dez.", icon: "🌤️", weather: "Heiter · 4 °C", energy: 3.8 },
  { label: "Mo., 21. Dez.", icon: "☁️", weather: "Bewölkt · 3 °C", energy: 1.9 },
  { label: "Di., 22. Dez.", icon: "☀️", weather: "Sonnig · 5 °C", energy: 5.2 },
];

export function forecastValues(dayIndex: number, scale = 1): number[] {
  const weights = Array.from({ length: 24 }, (_, hour) =>
    Math.max(0, Math.sin(((hour - 8) * Math.PI) / 8)) *
      (hour >= 8 && hour <= 16 ? 1 : 0),
  );
  const sum = weights.reduce((total, value) => total + value, 0);
  const energy = FORECAST_DAYS[dayIndex]?.energy ?? 0;
  return weights.map((weight) => (weight / sum) * energy * scale);
}

export interface WeatherHour {
  hour: number;
  temp: number;
  cloud: number;
  irradiance: number;
  energy: number;
}

export function weatherHours(
  day: number,
  plantRatio: number,
  forecastScale = 1,
): WeatherHour[] {
  const weather = [
    { min: 1, max: 6, cloud: 42, irradiance: 210 },
    { min: 1, max: 5, cloud: 85, irradiance: 110 },
    { min: -1, max: 7, cloud: 12, irradiance: 320 },
  ][day] ?? { min: 1, max: 6, cloud: 42, irradiance: 210 };
  const weights = Array.from({ length: 24 }, (_, hour) =>
    hour >= 8 && hour <= 16
      ? Math.max(0, Math.sin(((hour - 8) * Math.PI) / 8))
      : 0,
  );
  const sum = weights.reduce((total, value) => total + value, 0);
  const energy = FORECAST_DAYS[day]?.energy ?? 0;
  return weights.map((weight, hour) => ({
    hour,
    temp:
      weather.min +
      ((weather.max - weather.min) *
        (1 + Math.cos(((hour - 14) * Math.PI) / 12))) /
        2,
    cloud: Math.round(
      Math.max(
        0,
        Math.min(100, weather.cloud + 12 * Math.sin(hour * 0.55 + day)),
      ),
    ),
    irradiance: Math.round(weight * weather.irradiance),
    energy: (weight / sum) * energy * plantRatio * forecastScale,
  }));
}
