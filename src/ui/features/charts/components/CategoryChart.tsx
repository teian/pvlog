import type {
  ResolutionParam,
  SeriesField,
} from "@/features/charts/api/chartsApi";
import {
  type ChartView,
  ChartActionsBar,
} from "@/features/charts/components/ChartActionsBar";
import { CategoryChartBody } from "@/features/charts/components/CategoryChartBody";
import { useAnalysisExport } from "@/features/charts/hooks/useAnalysisExport";
import { useCategorySeriesData } from "@/features/charts/hooks/useCategorySeriesData";
import {
  seriesUnitSymbol,
  type SeriesSummary,
} from "@/features/charts/utils/formatSeriesValue";
import type {
  ChartCategoryDefinition,
  ChartCategoryKey,
} from "@/features/charts/utils/chartCategories";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  StatsGrid,
  ToggleGroup,
  ToggleGroupItem,
  ViewerPanel,
} from "@/shared/components";
import { useReducedMotion } from "@/shared/hooks";
import { formatNumber } from "@/shared/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";

const CATEGORY_COLORS: Record<ChartCategoryKey, string> = {
  generation: "var(--chart-1)",
  consumption: "var(--chart-2)",
  grid: "var(--chart-3)",
  battery: "var(--chart-4)",
  environment: "var(--chart-5)",
  extended: "var(--chart-1)",
};

const CATEGORY_ICONS: Record<ChartCategoryKey, string> = {
  generation: "☀",
  consumption: "⌂",
  grid: "⚡",
  battery: "▮",
  environment: "°",
  extended: "＋",
};

/** Historical chart properties for one category. */
export interface CategoryChartProps {
  /** System whose telemetry is charted. */ systemId: string;
  /** Category to render. */ category: ChartCategoryDefinition;
  /** Range length ending now, in milliseconds. */ durationMillis: number;
  /** Offset of the range end from now. */ endOffsetMillis?: number;
  /** Requested resolution override. */ resolution: ResolutionParam;
  /** IANA timezone for bucket boundaries. */ timezone: string;
  /** Hard point budget per series query. */ maximumPoints: number;
}

/** Renders one category's field selector, view/compare/export actions, and resolution-aware line chart or accessible table. @param props - System, category, and shared query bounds. @returns The category chart panel. */
export function CategoryChart({
  systemId,
  category,
  durationMillis,
  endOffsetMillis = 0,
  resolution,
  timezone,
  maximumPoints,
}: CategoryChartProps) {
  const { t, i18n } = useTranslation();
  const reducedMotion = useReducedMotion();
  const [view, setView] = useState<ChartView>("chart");
  const [compareEnabled, setCompareEnabled] = useState(false);
  const [field, setField] = useState<SeriesField>(category.fields[0]);
  const {
    query,
    series,
    points,
    values,
    summary,
    previousSummary,
    previousSeries,
    previousValues,
  } = useCategorySeriesData({
    systemId,
    field,
    durationMillis,
    endOffsetMillis,
    resolution,
    timezone,
    maximumPoints,
    compareEnabled,
  });
  const exportMutation = useAnalysisExport();

  const handleExport = (format: "csv" | "json") => {
    const endEpochMillis = Date.now() - endOffsetMillis;
    exportMutation.mutate({
      systemId,
      field,
      startEpochMillis: endEpochMillis - durationMillis,
      endEpochMillis,
      resolution,
      timezone,
      maximumPoints,
      format,
    });
  };

  const data = points.map((point, index) => ({
    timestamp: point.timestampEpochMillis,
    value: values[index] ?? 0,
  }));

  const actualResolution = query.data?.actualResolution;
  const unit = series?.unit;
  const unitLabel = unit ? seriesUnitSymbol(unit) : "";

  return (
    <ViewerPanel flush>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className="flex size-9 items-center justify-center rounded-md bg-brand/10 text-brand"
          >
            {CATEGORY_ICONS[category.key]}
          </span>
          <strong className="text-sm font-semibold">
            {t(`charts.category.${category.key}`)}
          </strong>
          {category.fields.length > 1 ? (
            <ToggleGroup
              aria-label={t("charts.fieldLabel")}
              onValueChange={(value: string) => {
                if (value) setField(value as SeriesField);
              }}
              size="sm"
              type="single"
              value={field}
              variant="outline"
            >
              {category.fields.map((option) => (
                <ToggleGroupItem key={option} value={option}>
                  {t(`charts.field.${option}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
        </div>
      </div>
      {summary ? (
        <div className="border-b border-border px-4 py-4 sm:px-5">
          <StatsGrid
            items={summaryItems(t, i18n.language, summary, unitLabel)}
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
        <ChartActionsBar
          compareEnabled={compareEnabled}
          exportPending={exportMutation.isPending}
          onCompareChange={setCompareEnabled}
          onExport={handleExport}
          onViewChange={setView}
          view={view}
        />
        <CategoryChartBody
          actualResolution={actualResolution}
          color={CATEGORY_COLORS[category.key]}
          compareEnabled={compareEnabled}
          data={data}
          field={field}
          gaps={series?.gaps ?? []}
          isError={query.isError}
          isPending={query.isPending}
          locale={i18n.language}
          points={points}
          previousSummary={previousSummary}
          previous={
            compareEnabled
              ? (previousSeries?.points.map((point, index) => ({
                  timestamp: point.timestampEpochMillis + durationMillis,
                  value: previousValues[index] ?? 0,
                })) ?? [])
              : []
          }
          reducedMotion={reducedMotion}
          summary={summary}
          timezone={timezone}
          unit={unit}
          view={view}
        />
        {exportMutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>{t("charts.export.errorTitle")}</AlertTitle>
            <AlertDescription>
              {t("charts.export.errorDescription")}
            </AlertDescription>
          </Alert>
        ) : null}
        {exportMutation.data?.kind === "queued" ? (
          <p className="text-xs text-muted-foreground">
            {t("charts.export.queuedDescription", {
              jobId: exportMutation.data.jobId,
            })}
          </p>
        ) : null}
      </div>
    </ViewerPanel>
  );
}

function summaryItems(
  t: (key: string) => string,
  locale: string,
  summary: SeriesSummary,
  unit: string,
) {
  const format = (value: number) => formatNumber(value, locale);
  return [
    {
      label: t("charts.summaryStats.minimum"),
      value: format(summary.minimum),
      ...(unit ? { unit } : {}),
    },
    {
      label: t("charts.summaryStats.average"),
      value: format(summary.average),
      ...(unit ? { unit } : {}),
      accent: true,
    },
    {
      label: t("charts.summaryStats.maximum"),
      value: format(summary.maximum),
      ...(unit ? { unit } : {}),
    },
    {
      label: t("charts.summaryStats.points"),
      value: format(summary.count),
    },
  ];
}
