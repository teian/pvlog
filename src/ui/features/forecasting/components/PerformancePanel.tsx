import { PerformanceMetricCard } from "@/features/forecasting/components/PerformanceMetricCard";
import type {
  ForecastRange,
  PerformanceSeries,
} from "@/features/forecasting/types/forecast.types";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Skeleton,
  ViewerPanel,
} from "@/shared/components";
import { useTranslation } from "react-i18next";

/** Performance panel properties. */
export interface PerformancePanelProps {
  /** Active system. */ systemId: string;
  /** Expected-generation comparison. */ performance?: PerformanceSeries;
  /** Issued-forecast comparison. */ realization?: PerformanceSeries;
  /** Shared bounded range. */ range: ForecastRange;
  /** IANA timezone of the system. */ timezone: string;
  /** Whether either query is loading. */ loading: boolean;
  /** Whether either query failed. */ error: boolean;
}

/** Separately presents generation performance and forecast realization without labeling either as inverter efficiency. @param props - Query state and aligned modeled/measured series. @returns Two explicit comparison views. */
export function PerformancePanel({
  systemId,
  performance,
  realization,
  range,
  timezone,
  loading,
  error,
}: PerformancePanelProps) {
  const { t } = useTranslation();
  if (loading) return <Skeleton className="h-96 w-full" />;
  if (error)
    return (
      <ViewerPanel
        description={t("tabsDesign.modelComparisonDescription")}
        title={t("tabsDesign.modelComparison")}
      >
        <Alert variant="destructive">
          <AlertTitle>{t("forecasting.performance.errorTitle")}</AlertTitle>
          <AlertDescription>
            {t("forecasting.performance.errorDescription")}
          </AlertDescription>
        </Alert>
      </ViewerPanel>
    );
  return (
    <div className="flex flex-col gap-3">
      <PerformanceMetricCard
        range={range}
        {...(performance === undefined ? {} : { series: performance })}
        systemId={systemId}
        timezone={timezone}
        type="generation_performance"
      />
      <details className="rounded-lg border bg-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-semibold">
          {t("forecasting.performance.forecast_realization.title")}
        </summary>
        <div className="mt-3">
          <PerformanceMetricCard
            range={range}
            {...(realization === undefined ? {} : { series: realization })}
            systemId={systemId}
            timezone={timezone}
            type="forecast_realization"
          />
        </div>
      </details>
    </div>
  );
}
