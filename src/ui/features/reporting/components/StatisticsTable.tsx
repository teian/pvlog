import {
  dayCoverage,
  type StatisticsRow,
  type StatisticsTotals,
} from "@/features/reporting/utils/statisticsPeriods";
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { formatEnergy, formatMonth, formatPercent } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/**
 * Lists the months of a year or all years with a row of totals.
 *
 * @param props - Component properties.
 * @param props.onSelectYear - Opens a year from the list of all years.
 * @param props.rows - Months or years in chronological order.
 * @param props.totals - Totals over all rows.
 * @returns The table.
 */
export function StatisticsTable({
  onSelectYear,
  rows,
  totals,
}: {
  onSelectYear: (year: number) => void;
  rows: StatisticsRow[];
  totals: StatisticsTotals;
}) {
  const { i18n, t } = useTranslation();
  const locale = i18n.language;
  const label = (row: StatisticsRow) => {
    const period =
      row.month === null ? String(row.year) : formatMonth(row.month, locale);
    return row.running ? t("reporting.running", { period }) : period;
  };
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("reporting.period")}</TableHead>
          <TableHead>{t("reporting.generation")}</TableHead>
          <TableHead>{t("reporting.consumption")}</TableHead>
          <TableHead>{t("reporting.coverage")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={`${String(row.year)}-${String(row.month)}`}>
            <TableCell>
              {row.month === null ? (
                <Button
                  onClick={() => {
                    onSelectYear(row.year);
                  }}
                  size="sm"
                  variant="outline"
                >
                  {label(row)}
                </Button>
              ) : (
                label(row)
              )}
            </TableCell>
            <TableCell className="tabular-nums">
              {formatEnergy(row.generationEnergyWh, locale)}
            </TableCell>
            <TableCell className="tabular-nums">
              {formatEnergy(row.consumptionEnergyWh, locale)}
            </TableCell>
            <TableCell className="tabular-nums">
              {formatPercent(dayCoverage(row), locale)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      <tfoot className="border-t bg-muted/50 font-semibold tabular-nums">
        <TableRow>
          <TableCell>{t("reporting.total")}</TableCell>
          <TableCell>
            {formatEnergy(totals.generationEnergyWh, locale)}
          </TableCell>
          <TableCell>
            {formatEnergy(totals.consumptionEnergyWh, locale)}
          </TableCell>
          <TableCell>{formatPercent(dayCoverage(totals), locale)}</TableCell>
        </TableRow>
      </tfoot>
    </Table>
  );
}
