import type { YieldSeries } from "@/features/forecasting/types/forecast.types";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import {
  formatInstant,
  formatNumber,
  formatPercent,
  formatQuantity,
  MISSING_VALUE,
} from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/** Forward forecast table properties. */
export interface ForecastTableProps {
  /** Active locale. */ locale: string;
  /** Modeled series. */ series: YieldSeries;
  /** IANA timezone of the system. */ timezone: string;
}

/** Renders a localized, accessible forecast table preserving unavailable values. @param props - Locale, timezone and modeled series. @returns Forecast table. */
export function ForecastTable({
  locale,
  series,
  timezone,
}: ForecastTableProps) {
  const { t } = useTranslation();
  const kilowatts = (watts: number | null) =>
    formatQuantity(watts === null ? null : watts / 1000, "kW", locale, 2);
  return (
    <Table>
      <TableCaption>{t("forecasting.forward.tableCaption")}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{t("forecasting.interval")}</TableHead>
          <TableHead>{t("forecasting.forward.central")}</TableHead>
          <TableHead>{t("forecasting.forward.uncertainty")}</TableHead>
          <TableHead>{t("forecasting.coverage")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {series.points.map((point) => (
          <TableRow key={point.intervalStart}>
            <TableCell>
              {formatInstant(point.intervalStart, locale, timezone)}
            </TableCell>
            <TableCell className="tabular-nums">
              {kilowatts(point.centralPowerWatts)}
            </TableCell>
            <TableCell className="tabular-nums">
              {point.lowerPowerWatts === null || point.upperPowerWatts === null
                ? MISSING_VALUE
                : `${formatNumber(point.lowerPowerWatts / 1000, locale, 2)}–${kilowatts(point.upperPowerWatts)}`}
            </TableCell>
            <TableCell>
              {formatPercent(point.coverageBasisPoints / 10_000, locale)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
