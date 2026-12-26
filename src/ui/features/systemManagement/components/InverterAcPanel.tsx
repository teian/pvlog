import type { InverterChannel } from "@/features/systemManagement/hooks/useInverterMeasurements";
import {
  acEnergy,
  acPower,
  channelEnding,
  measurementValue,
} from "@/features/systemManagement/utils/inverterMeasurements";
import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ViewerPanel,
} from "@/shared/components";
import { formatQuantity, MISSING_VALUE } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/** AC power and phase measurements for the selected measurement time. */
export function InverterAcPanel({
  channels,
  timestamp,
}: {
  channels: InverterChannel[];
  timestamp: number | undefined;
}) {
  const { t, i18n } = useTranslation();
  const fmt = (value: number | null, unit: string) =>
    formatQuantity(value, unit, i18n.language, 2);
  const power = timestamp === undefined ? null : acPower(channels, timestamp);
  const relay = measurementValue(
    channelEnding(channels, ".grid_relay"),
    timestamp,
  );
  const gridImport = measurementValue(
    channelEnding(channels, ".grid.import_power"),
    timestamp,
  );
  const gridExport = measurementValue(
    channelEnding(channels, ".grid.export_power"),
    timestamp,
  );
  return (
    <ViewerPanel
      title={t("tabsDesign.acTitle")}
      description={t("tabsDesign.acDescription")}
      actions={
        relay === 51 ? (
          <Badge variant="success">{t("tabsDesign.gridConnected")}</Badge>
        ) : relay === 311 ? (
          <Badge variant="warning">{t("tabsDesign.relayOpen")}</Badge>
        ) : null
      }
    >
      <div className="mb-3 flex flex-wrap gap-5">
        <div>
          <span className="text-xs text-muted-foreground">
            {t("tabsDesign.acPower")}
          </span>
          <strong className="block text-xl">{fmt(power, "W")}</strong>
        </div>
        <div>
          <span className="text-xs text-muted-foreground">
            {t("tabsDesign.energyOfDay")}
          </span>
          <strong className="block text-xl">
            {fmt(
              timestamp === undefined ? null : acEnergy(channels, timestamp),
              "kWh",
            )}
          </strong>
        </div>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("tabsDesign.phase")}</TableHead>
            <TableHead>{t("tabsDesign.power")}</TableHead>
            <TableHead>{t("tabsDesign.voltage")}</TableHead>
            <TableHead>{t("tabsDesign.current")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {[1, 2, 3].map((phase) => (
            <TableRow key={phase}>
              <TableCell>{`L${phase}`}</TableCell>
              {["power", "voltage", "current"].map((quantity, index) => (
                <TableCell key={quantity}>
                  {fmt(
                    measurementValue(
                      channelEnding(channels, `.ac.l${phase}.${quantity}`),
                      timestamp,
                    ),
                    ["W", "V", "A"][index]!,
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="mt-2 flex justify-between border-b py-2 text-xs">
        <span>{t("tabsDesign.frequency")}</span>
        <strong>
          {fmt(
            measurementValue(
              channelEnding(channels, ".grid.frequency", ".ac.frequency"),
              timestamp,
            ),
            "Hz",
          )}
        </strong>
      </div>
      <div className="flex justify-between py-2 text-xs">
        <span>{t("tabsDesign.gridFlow")}</span>
        <span className="font-semibold">
          {gridImport === null && gridExport === null
            ? MISSING_VALUE
            : `${fmt(gridImport, "W")} / ${fmt(gridExport, "W")}`}
        </span>
      </div>
    </ViewerPanel>
  );
}
