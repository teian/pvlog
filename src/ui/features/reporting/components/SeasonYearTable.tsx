import type { SeasonalReport } from "@/features/reporting/api/reportingApi";
import type { MeasuredSpan } from "@/features/reporting/utils/measuredSpan";
import {
  bestByAverage,
  energyValue,
  monthTotals,
  SEASONS,
  seasonTotals,
  sumEnergyDays,
  type SeasonMode,
} from "@/features/reporting/utils/seasonalPeriods";
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { formatEnergy, formatNumber } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/**
 * Compares the seasons of all years; the best season of a year stands out.
 *
 * @param props - Component properties.
 * @param props.mode - Average per measured day or sum.
 * @param props.onSelectYear - Opens a year.
 * @param props.report - Seasonal report of the system.
 * @param props.runningYear - Current calendar year of the system.
 * @param props.span - Span of expected values.
 * @param props.years - Calendar years, newest first.
 * @returns The table.
 */
export function SeasonYearTable({
  mode,
  onSelectYear,
  report,
  runningYear,
  span,
  years,
}: {
  mode: SeasonMode;
  onSelectYear: (year: number) => void;
  report: SeasonalReport;
  runningYear: number;
  span: MeasuredSpan;
  years: number[];
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("reporting.year")}</TableHead>
          {SEASONS.map((season) => (
            <TableHead key={season.key}>
              {t(`reporting.seasonal.seasons.${season.key}`)}
            </TableHead>
          ))}
          <TableHead>{t(`reporting.seasonal.mode.${mode}`)}</TableHead>
          <TableHead>{t("reporting.measuredDaysLabel")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {years.map((year) => {
          const seasons = seasonTotals(monthTotals(report, span, [year]));
          const total = sumEnergyDays(seasons);
          const best = bestByAverage(seasons)?.season;
          return (
            <TableRow key={year}>
              <TableCell>
                <Button
                  onClick={() => {
                    onSelectYear(year);
                  }}
                  size="sm"
                  variant="outline"
                >
                  {year === runningYear
                    ? t("reporting.running", { period: year })
                    : year}
                </Button>
              </TableCell>
              {seasons.map((season) => (
                <TableCell
                  className={
                    season.season === best
                      ? "font-semibold tabular-nums"
                      : "tabular-nums"
                  }
                  key={season.season}
                >
                  {formatEnergy(energyValue(season, mode), locale)}
                </TableCell>
              ))}
              <TableCell className="font-semibold tabular-nums">
                {formatEnergy(energyValue(total, mode), locale)}
              </TableCell>
              <TableCell className="tabular-nums">
                {t("reporting.ofDays", {
                  measured: formatNumber(total.measuredDays, locale),
                  expected: formatNumber(total.expectedDays, locale),
                })}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
