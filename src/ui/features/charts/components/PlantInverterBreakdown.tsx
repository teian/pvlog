import type { usePlantYield } from "@/features/charts/hooks/usePlantYield";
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
import { formatPercent, formatQuantity } from "@/shared/lib/format";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

/** Actual measured yield by inverter for the same selected period. */
export function PlantInverterBreakdown({
  systemId,
  date,
  title,
  data,
  day,
}: {
  systemId: string;
  date: string;
  title: string;
  data: ReturnType<typeof usePlantYield>;
  day: boolean;
}) {
  const { t, i18n } = useTranslation();
  const fmt = (value: number | null, unit: string, digits = 2) =>
    formatQuantity(value, unit, i18n.language, digits);
  const total = data.summary.energy;
  // The inverters are measured on the DC side and the system on the AC side.
  // Shares therefore refer to the inverters among themselves.
  const energies = data.breakdown.map((device) => device.energy);
  const measured = energies.every((energy) => energy !== null)
    ? energies.reduce<number>((sum, energy) => sum + (energy ?? 0), 0)
    : null;
  const share = (energy: number | null) =>
    formatPercent(
      measured !== null && measured > 0 && energy !== null
        ? energy / measured
        : null,
      i18n.language,
    );
  return (
    <section className="flex flex-col gap-2">
      <div>
        <h2 className="text-base font-semibold">
          {t("fleet.inverterBreakdown")}
        </h2>
        <p className="text-xs text-muted-foreground">
          {title} · {t("plantData.breakdownBasis")}
        </p>
      </div>
      <ViewerPanel flush>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("system.tabs.inverters")}</TableHead>
              <TableHead>{t("reporting.statistics.peak")}</TableHead>
              <TableHead>{t("fleet.energy")}</TableHead>
              <TableHead>{t("plantData.share")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.breakdown.map((device) => (
              <TableRow key={device.id}>
                <TableCell>
                  <Button asChild className="px-0" size="sm" variant="link">
                    <Link
                      to={`/systems/${systemId}/inverters?device=${device.id}&date=${date}`}
                    >
                      {device.name}
                      <ChevronRightIcon data-icon="inline-end" />
                    </Link>
                  </Button>
                </TableCell>
                <TableCell>{fmt(day ? device.peak : null, "W", 0)}</TableCell>
                <TableCell>{fmt(device.energy, "kWh")}</TableCell>
                <TableCell>{share(device.energy)}</TableCell>
              </TableRow>
            ))}
            {data.breakdown.length > 1 ? (
              <TableRow>
                <TableCell className="font-semibold">
                  {t("plantData.total")}
                </TableCell>
                <TableCell>
                  {fmt(day ? data.summary.peak : null, "W", 0)}
                </TableCell>
                <TableCell className="font-semibold">
                  {fmt(total, "kWh")}
                </TableCell>
                <TableCell>{share(measured)}</TableCell>
              </TableRow>
            ) : null}
            {!data.breakdown.length ? (
              <TableRow>
                <TableCell colSpan={4}>
                  {t("equipment.empty.description")}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </ViewerPanel>
    </section>
  );
}
