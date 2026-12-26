import { useInverters } from "@/features/systemManagement/hooks/useSystemManagement";
import { sessionJsonRequest } from "@/shared/api/sessionRequest";
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ViewerPanel,
} from "@/shared/components";
import { useQueries } from "@tanstack/react-query";
import { formatEnergy, formatPower } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { z } from "zod";

const summary = z.object({
  generationEnergyWh: z.number(),
  averageBucketEnergyWh: z.number().nullable().optional(),
  peakPowerWatts: z.number().nullable().optional(),
});

/** Lists the current day's measured yield for each inverter. */
export function InverterBreakdown({ systemId }: { systemId: string }) {
  const { t, i18n } = useTranslation();
  const inverters = useInverters(systemId);
  const devices = inverters.data ?? [];
  const queries = useQueries({
    queries: devices.map((device) => ({
      queryKey: ["inverter-yield", systemId, device.id],
      queryFn: async () =>
        summary.parse(
          await sessionJsonRequest(
            `/api/v1/systems/${systemId}/range-summary?range=day&scope=inverter&scopeId=${device.id}`,
          ),
        ),
      staleTime: 30_000,
    })),
  });
  if (!devices.length) return null;
  return (
    <ViewerPanel
      flush
      title={t("fleet.inverterBreakdown")}
      description={t("fleet.period.day")}
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("system.tabs.inverters")}</TableHead>
            <TableHead>{t("fleet.energy")}</TableHead>
            <TableHead>{t("reporting.statistics.peak")}</TableHead>
            <TableHead>{t("fleet.trackers")}</TableHead>
            <TableHead>{t("fleet.details")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {devices.map((device, index) => {
            const data = queries[index]?.data;
            return (
              <TableRow key={device.id}>
                <TableCell className="font-semibold">{device.name}</TableCell>
                <TableCell>
                  {formatEnergy(
                    data?.averageBucketEnergyWh == null
                      ? null
                      : data.generationEnergyWh,
                    i18n.language,
                  )}
                </TableCell>
                <TableCell>
                  {formatPower(data?.peakPowerWatts, i18n.language)}
                </TableCell>
                <TableCell>{device.trackers.length}</TableCell>
                <TableCell>
                  <Button asChild size="sm" variant="outline">
                    <Link
                      to={`/systems/${systemId}/inverters?device=${device.id}`}
                    >
                      {t("fleet.details")}
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </ViewerPanel>
  );
}
