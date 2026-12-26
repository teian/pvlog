import type { Tariff } from "@/features/tariffs/tariffs.types";
import { useSaveTariff } from "@/features/tariffs/useTariffs";
import {
  Button,
  Field,
  FieldGrid,
  FieldLabel,
  Input,
} from "@/shared/components";
import { useState } from "react";
import { useTranslation } from "react-i18next";

const dateOf = (value: number) => new Date(value).toISOString().slice(0, 10);

/** Edits the active EUR import and export tariffs using their effective-dated records. */
export function CurrentTariffForm({
  systemId,
  tariffs,
  readOnly,
}: {
  systemId: string;
  tariffs: Tariff[];
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const save = useSaveTariff(systemId);
  const now = Date.now();
  const active = tariffs.filter(
    (tariff) =>
      tariff.currencyCode === "EUR" &&
      tariff.effectiveFromEpochMillis <= now &&
      (tariff.effectiveToEpochMillis === null ||
        tariff.effectiveToEpochMillis > now),
  );
  const feedIn = active.find((tariff) => tariff.direction === "export");
  const consumption = active.find((tariff) => tariff.direction === "import");
  const [feed, setFeed] = useState(
    feedIn ? String(feedIn.minorUnitsPerKwh / 100) : "",
  );
  const [cost, setCost] = useState(
    consumption ? String(consumption.minorUnitsPerKwh / 100) : "",
  );
  const [date, setDate] = useState(
    feedIn &&
      consumption &&
      feedIn.effectiveFromEpochMillis !== consumption.effectiveFromEpochMillis
      ? ""
      : dateOf(
          feedIn?.effectiveFromEpochMillis ??
            consumption?.effectiveFromEpochMillis ??
            now,
        ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);

  async function submit() {
    setBusy(true);
    setError(false);
    setSaved(false);
    try {
      const effectiveFromEpochMillis = Date.parse(date);
      for (const [direction, price, existing] of [
        [
          "export",
          feed,
          tariffs.find(
            (tariff) =>
              tariff.direction === "export" &&
              tariff.currencyCode === "EUR" &&
              tariff.effectiveFromEpochMillis === effectiveFromEpochMillis,
          ) ?? feedIn,
        ],
        [
          "import",
          cost,
          tariffs.find(
            (tariff) =>
              tariff.direction === "import" &&
              tariff.currencyCode === "EUR" &&
              tariff.effectiveFromEpochMillis === effectiveFromEpochMillis,
          ) ?? consumption,
        ],
      ] as const) {
        if (price === "") continue;
        const minorUnitsPerKwh = Math.round(Number(price) * 100);
        if (
          existing?.minorUnitsPerKwh === minorUnitsPerKwh &&
          existing.effectiveFromEpochMillis === effectiveFromEpochMillis
        )
          continue;
        await save.mutateAsync({
          ...(existing ? { id: existing.id } : {}),
          input: {
            name: existing?.name ?? t(`tariffs.directions.${direction}`),
            currencyCode: "EUR",
            direction,
            minorUnitsPerKwh,
            effectiveFromEpochMillis,
            effectiveToEpochMillis: existing?.effectiveToEpochMillis ?? null,
          },
        });
      }
      setSaved(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <FieldGrid columns={3}>
        <Field>
          <FieldLabel htmlFor="current-feed-in">
            {t("tabsDesign.feedInTariff")}
          </FieldLabel>
          <Input
            id="current-feed-in"
            type="number"
            step="0.01"
            min="0"
            value={feed}
            disabled={readOnly || busy}
            onChange={(event) => setFeed(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="current-consumption">
            {t("tabsDesign.consumptionTariff")}
          </FieldLabel>
          <Input
            id="current-consumption"
            type="number"
            step="0.01"
            min="0"
            value={cost}
            disabled={readOnly || busy}
            onChange={(event) => setCost(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="current-tariff-date">
            {t("tabsDesign.tariffDate")}
          </FieldLabel>
          <Input
            required
            id="current-tariff-date"
            type="date"
            value={date}
            disabled={readOnly || busy}
            onChange={(event) => setDate(event.target.value)}
          />
        </Field>
      </FieldGrid>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t("tariffs.errors.save")}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="text-sm text-success">
          {t("tabsDesign.tariffsSaved")}
        </p>
      ) : null}
      {readOnly ? null : (
        <div className="flex justify-end">
          <Button type="submit" disabled={busy || (!feed && !cost)}>
            {t("tabsDesign.saveSettings")}
          </Button>
        </div>
      )}
    </form>
  );
}
