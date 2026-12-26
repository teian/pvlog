import type { VerifiedReading } from "@/entities/system";
import { formatInstant, formatQuantity } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/** Shows a received reading in normalized form with where it came from. @param props - The reading to show and the timezone of its system. @returns A definition list of the reading's time, source and values. */
export function SetupReadingSummary({
  reading,
  timezone,
}: {
  reading: VerifiedReading;
  timezone: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const values = [
    ["generationPower", reading.generationPowerWatts, "W"],
    ["generationEnergy", reading.generationEnergyWh, "Wh"],
    ["consumptionPower", reading.consumptionPowerWatts, "W"],
    ["consumptionEnergy", reading.consumptionEnergyWh, "Wh"],
  ] as const;
  return (
    <dl className="grid gap-x-6 gap-y-2 rounded-md border bg-muted/30 p-4 text-sm sm:grid-cols-2">
      <div>
        <dt className="text-muted-foreground">
          {t("setup.verify.measuredAt")}
        </dt>
        <dd>
          {formatInstant(
            reading.measuredAtEpochMillis,
            i18n.language,
            timezone,
            { dateStyle: "medium", timeStyle: "medium" },
          )}
        </dd>
      </div>
      <div>
        <dt className="text-muted-foreground">{t("setup.verify.source")}</dt>
        <dd>{reading.dataSourceName ?? t("setup.verify.sourceUnknown")}</dd>
      </div>
      {values.map(([key, value, unit]) =>
        value === null ? null : (
          <div key={key}>
            <dt className="text-muted-foreground">
              {t(`setup.verify.${key}`)}
            </dt>
            <dd className="font-mono">
              {formatQuantity(value, unit, i18n.language)}
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}
