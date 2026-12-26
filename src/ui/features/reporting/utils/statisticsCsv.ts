import { dayCoverage, type StatisticsRow } from "./statisticsPeriods";

/** Localized column names of the statistics export. */
export interface StatisticsCsvHeader {
  period: string;
  generation: string;
  consumption: string;
  peak: string;
  coverage: string;
}

const periodKey = ({ month, year }: StatisticsRow) =>
  month === null
    ? String(year)
    : `${String(year)}-${String(month).padStart(2, "0")}`;

/**
 * Writes the shown periods as CSV that a spreadsheet of the language opens.
 *
 * Languages with a decimal comma separate the columns by a semicolon. A
 * missing value stays an empty field, never zero.
 *
 * @param rows - Periods in table order.
 * @param header - Localized column names.
 * @param locale - Active interface language.
 * @returns The file's text with a byte order mark, which spreadsheets need for umlauts.
 */
export function statisticsCsv(
  rows: StatisticsRow[],
  header: StatisticsCsvHeader,
  locale: string,
): string {
  const decimalComma = new Intl.NumberFormat(locale).format(1.5).includes(",");
  const separator = decimalComma ? ";" : ",";
  const number = (value: number | null, divisor: number, digits: number) =>
    value === null
      ? ""
      : new Intl.NumberFormat(locale, {
          maximumFractionDigits: digits,
          useGrouping: false,
        }).format(value / divisor);
  const lines = rows.map((row) => [
    periodKey(row),
    number(row.generationEnergyWh, 1000, 3),
    number(row.consumptionEnergyWh, 1000, 3),
    number(row.peakGenerationPowerWatts, 1000, 3),
    number(dayCoverage(row), 0.01, 1),
  ]);
  const columns = [
    header.period,
    header.generation,
    header.consumption,
    header.peak,
    header.coverage,
  ];
  return `\uFEFF${[columns, ...lines].map((line) => line.join(separator)).join("\r\n")}\r\n`;
}
