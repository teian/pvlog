import type { YieldRow } from "@/features/charts/hooks/usePlantYield";
import type { PlantPeriod } from "@/features/charts/utils/plantPeriod";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { formatNumber } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/** Accessible alternative containing the same measurement rows as the chart. */
export function PlantYieldTable({
  rows,
  period,
  timezone,
}: {
  rows: YieldRow[];
  period: PlantPeriod;
  timezone: string;
}) {
  const { t, i18n } = useTranslation();
  const day = period === "day";
  const format = (value: number | null, digits: number) =>
    formatNumber(value, i18n.language, digits);
  const date = new Intl.DateTimeFormat(i18n.language, {
    timeZone: timezone,
    ...(day
      ? { hour: "2-digit", minute: "2-digit" }
      : period === "year"
        ? { month: "long", year: "numeric" }
        : { dateStyle: "medium" }),
  });
  const measurements = rows.filter(
    (row) => row.energy !== null || row.power !== null,
  );
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>
            {day ? t("plantData.time") : t("reporting.period")}
          </TableHead>
          {day ? <TableHead>{t("plantData.powerAxis")}</TableHead> : null}
          <TableHead>
            {day ? t("plantData.cumulativeAxis") : t("plantData.energyAxis")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {measurements.length ? (
          measurements.map((row) => (
            <TableRow key={row.timestamp}>
              <TableCell>{date.format(row.timestamp)}</TableCell>
              {day ? <TableCell>{format(row.power, 0)}</TableCell> : null}
              <TableCell>
                {format(day ? row.cumulative : row.energy, 3)}
              </TableCell>
            </TableRow>
          ))
        ) : (
          <TableRow>
            <TableCell colSpan={day ? 3 : 2}>{t("charts.noData")}</TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}
