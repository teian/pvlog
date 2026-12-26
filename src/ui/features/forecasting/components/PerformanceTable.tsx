import type { PerformanceSeries } from "@/features/forecasting/types/forecast.types";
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
  formatEnergy,
  formatInstant,
  formatPercent,
} from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/** Performance table properties. */
export interface PerformanceTableProps {
  /** Active locale. */ locale: string;
  /** Aligned series. */ series: PerformanceSeries;
  /** IANA timezone of the system. */ timezone: string;
}

/** Renders actual and modeled energy while preserving explicit unavailable values. @param props - Locale, timezone and aligned series. @returns Accessible performance table. */
export function PerformanceTable({
  locale,
  series,
  timezone,
}: PerformanceTableProps) {
  const { t } = useTranslation();
  return (
    <Table>
      <TableCaption>{t("forecasting.performance.tableCaption")}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>{t("forecasting.interval")}</TableHead>
          <TableHead>{t("forecasting.performance.actual")}</TableHead>
          <TableHead>{t("forecasting.performance.modeled")}</TableHead>
          <TableHead>{t("forecasting.performance.ratio")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {series.points.map((point) => (
          <TableRow key={point.intervalStart}>
            <TableCell>
              {formatInstant(point.intervalStart, locale, timezone, {
                dateStyle: "short",
              })}
            </TableCell>
            <TableCell>
              {formatEnergy(point.actualEnergyWattHours, locale)}
            </TableCell>
            <TableCell>
              {formatEnergy(point.modeledEnergyWattHours, locale)}
            </TableCell>
            <TableCell>
              {point.ratioBasisPoints === null
                ? t("forecasting.notAvailableReason", {
                    reason: t(
                      `forecasting.reasons.${point.unavailableReason ?? "missing_actual_telemetry"}`,
                    ),
                  })
                : formatPercent(point.ratioBasisPoints / 10_000, locale)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
