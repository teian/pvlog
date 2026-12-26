import {
  plantDate,
  plantWindow,
  shiftPlantPeriod,
} from "@/features/charts/utils/plantPeriod";
import { useSystemOverviews, useWeatherReport } from "@/features/reporting";
import { useSession } from "@/features/auth";
import {
  ForecastCompletenessPanel,
  ForecastSettingsForm,
  ForecastYieldPanel,
  PerformancePanel,
  useForecastCompleteness,
  useForecastSettings,
  usePerformanceSeries,
  useYieldSeries,
  type ForecastRange,
} from "@/features/forecasting";
import { SessionRequestError } from "@/shared/api/sessionRequest";
import { PageHeader, Badge } from "@/shared/components";
import { formatNumber } from "@/shared/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useOutletContext, useParams } from "react-router";

const DAY = 86_400_000;

/** Whether nothing was calculated yet, as opposed to a failed request. */
const notCalculated = (error: Error | null) =>
  error instanceof SessionRequestError && error.status === 404;

/** Renders forecast administration, forward yield, and historical performance for one system. @returns The system forecasting page. */
export function SystemForecastPage() {
  const { i18n, t } = useTranslation();
  const headingProvided = useOutletContext<{
    headingProvided: boolean;
  } | null>()?.headingProvided;
  const { systemId = "" } = useParams();
  const session = useSession();
  const accountId = session.data?.accountId ?? "";
  const [now] = useState(() => Date.now());
  const overview = useSystemOverviews(systemId ? [systemId] : [])[0]?.data;
  const weather = useWeatherReport(systemId);
  const timezone =
    overview?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const tomorrow = shiftPlantPeriod(plantDate(now, timezone), "day", 1);
  const endDay = shiftPlantPeriod(tomorrow, "day", 3);
  const forwardRange: ForecastRange = {
    startEpochMillis: plantWindow(tomorrow, "day", timezone).startEpochMillis,
    endEpochMillis: plantWindow(endDay, "day", timezone).startEpochMillis,
    resolution: "hour",
    maximumPoints: 1000,
  };
  const historyRange: ForecastRange = {
    startEpochMillis: now - 30 * DAY,
    endEpochMillis: now,
    resolution: "day",
    maximumPoints: 1000,
  };
  const settings = useForecastSettings(accountId, systemId);
  const completeness = useForecastCompleteness(accountId, systemId);
  const forecast = useYieldSeries(
    accountId,
    systemId,
    forwardRange,
    "forecast",
  );
  const performance = usePerformanceSeries(
    accountId,
    systemId,
    historyRange,
    "generation_performance",
  );
  const realization = usePerformanceSeries(
    accountId,
    systemId,
    historyRange,
    "forecast_realization",
  );
  return (
    <section
      aria-label={t("forecasting.page.title")}
      className="flex flex-col gap-3"
    >
      {!headingProvided ? (
        <div id="forecast-page-title">
          <PageHeader
            description={t("forecasting.page.description")}
            title={t("forecasting.page.title")}
          />
        </div>
      ) : null}
      <ForecastYieldPanel
        endEpochMillis={forwardRange.endEpochMillis}
        error={forecast.isError && !notCalculated(forecast.error)}
        loading={forecast.isPending}
        missingInputs={completeness.data?.reasons ?? []}
        {...(forecast.data === undefined ? {} : { series: forecast.data })}
        startEpochMillis={forwardRange.startEpochMillis}
        systemId={systemId}
        timezone={timezone}
        weatherPoints={weather.data?.points ?? []}
      />
      <PerformancePanel
        error={[performance, realization].some(
          (query) => query.isError && !notCalculated(query.error),
        )}
        loading={performance.isPending || realization.isPending}
        {...(performance.data === undefined
          ? {}
          : { performance: performance.data })}
        range={historyRange}
        {...(realization.data === undefined
          ? {}
          : { realization: realization.data })}
        systemId={systemId}
        timezone={timezone}
      />
      <details className="rounded-lg border bg-card px-4 py-3 text-sm">
        <summary className="flex cursor-pointer items-center justify-between gap-2 font-semibold">
          <span>{t("tabsDesign.modelSettings")}</span>
          {completeness.data ? (
            <Badge variant={completeness.data.complete ? "success" : "warning"}>
              {t("forecasting.capacityKwp", {
                included: formatNumber(
                  completeness.data.includedCapacityWatts / 1000,
                  i18n.language,
                  2,
                ),
                total: formatNumber(
                  completeness.data.totalEffectiveCapacityWatts / 1000,
                  i18n.language,
                  2,
                ),
              })}
            </Badge>
          ) : null}
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          {t("forecasting.settings.description")}
        </p>
        <div className="mt-3 flex flex-col gap-3">
          <ForecastCompletenessPanel
            {...(completeness.data === undefined
              ? {}
              : { completeness: completeness.data })}
            error={completeness.isError}
            loading={completeness.isPending}
            systemId={systemId}
          />
          <ForecastSettingsForm
            accountId={accountId}
            error={settings.isError}
            loading={settings.isPending}
            systemId={systemId}
            {...(settings.data === undefined
              ? {}
              : { versioned: settings.data })}
          />
        </div>
      </details>
    </section>
  );
}
