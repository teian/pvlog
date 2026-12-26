import type { Period } from "./time";

export interface PlantDataState {
  period: Period;
  date: Date;
  device: string;
  compare: boolean;
  weather: boolean;
  table: boolean;
}

export function defaultPlantDataState(): PlantDataState {
  return {
    period: "day",
    date: new Date(2026, 11, 19, 12),
    device: "all",
    compare: false,
    weather: true,
    table: false,
  };
}
