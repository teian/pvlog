import {
  plantDate,
  plantWindow,
  shiftPlantPeriod,
} from "@/features/charts/utils/plantPeriod";
import { useSystemOverviews } from "@/features/reporting";
import { useSession } from "@/features/auth";
import {
  fetchQualityReview,
  type DataQualityIssue,
} from "@/features/dataQuality/api/dataQualityApi";
import { CorrectionForm } from "@/features/dataQuality/components/CorrectionForm";
import { DataQualityIssues } from "@/features/dataQuality/components/DataQualityIssues";
import { useDataQuality } from "@/features/dataQuality/hooks/useDataQuality";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  SelectInput,
  StatsGrid,
  ViewerPanel,
} from "@/shared/components";
import {
  formatInstant,
  formatNumber,
  formatPercent,
  formatQuantity,
  MISSING_VALUE,
} from "@/shared/lib/format";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

/** Data quality overview, day status grid, issue filters and audited correction workflow. */
export function DataQualityView({ systemId }: { systemId: string }) {
  const { t, i18n } = useTranslation();
  const canCorrect =
    useSession().data?.permissions.includes("telemetry_write") ?? false;
  const overview = useSystemOverviews([systemId])[0]?.data;
  const timezone =
    overview?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [range, setRange] = useState(7);
  const [reconciling, setReconciling] = useState(false);
  const [reviewIssue, setReviewIssue] = useState<DataQualityIssue>();
  const [open, setOpen] = useState(false);
  const today = plantDate(Date.now(), timezone);
  const start = plantWindow(
    shiftPlantPeriod(today, "day", 1 - range),
    "day",
    timezone,
  ).startEpochMillis;
  const query = useDataQuality(systemId, start, reconciling ? 3000 : undefined);
  const coverage = useQuery({
    queryKey: ["quality-coverage", systemId, start],
    queryFn: ({ signal }) => {
      const end = Math.max(start + 1, Date.now());
      return fetchQualityReview(systemId, start, end, signal);
    },
    refetchInterval: reconciling ? 3000 : false,
  });
  const review = useQuery({
    queryKey: [
      "quality-review",
      systemId,
      reviewIssue?.startEpochMillis,
      reviewIssue?.endEpochMillis,
    ],
    queryFn: ({ signal }) =>
      fetchQualityReview(
        systemId,
        reviewIssue!.startEpochMillis,
        reviewIssue!.endEpochMillis,
        signal,
      ),
    enabled: reviewIssue !== undefined,
  });
  const [chosen, setChosen] = useState<string>();
  const observation =
    review.data?.observations.find((item) => item.id === chosen) ??
    (review.data?.observations.length === 1
      ? review.data.observations[0]
      : undefined);
  useEffect(() => {
    if (!reconciling) return;
    const timeout = setTimeout(() => setReconciling(false), 15000);
    return () => clearTimeout(timeout);
  }, [reconciling]);
  const issues = query.data ?? [];
  const gaps = issues.filter((issue) => issue.kind === "missing_interval");
  const suspects = issues.filter(
    (issue) => issue.kind === "suspect_observation",
  );
  const share = coverage.data
    ? coverage.data.measuredIntervals / coverage.data.expectedIntervals
    : null;
  const missing = coverage.data
    ? coverage.data.expectedIntervals - coverage.data.measuredIntervals
    : 0;
  const count = (value: number) =>
    query.isSuccess ? formatNumber(value, i18n.language) : MISSING_VALUE;
  const days = Array.from({ length: range }, (_, index) =>
    plantWindow(
      shiftPlantPeriod(today, "day", index - range + 1),
      "day",
      timezone,
    ),
  );
  return (
    <div className="flex flex-col gap-3">
      <ViewerPanel
        title={t("fleet.quality")}
        description={t("tabsDesign.qualityDescription")}
        actions={
          <label className="flex items-center gap-2 text-xs">
            {t("dataQuality.rangeLabel")}
            <SelectInput
              className="h-8 w-auto"
              value={String(range)}
              onChange={(event) => setRange(Number(event.target.value))}
            >
              <option value="7">{t("tabsDesign.lastWeek")}</option>
              <option value="1">{t("plantData.current.day")}</option>
              <option value="30">{t("tabsDesign.lastMonth")}</option>
            </SelectInput>
          </label>
        }
      >
        <div className="flex flex-col gap-4">
          <StatsGrid
            items={[
              {
                label: t("tabsDesign.recordedIntervals"),
                value: formatPercent(share, i18n.language),
                detail: coverage.data
                  ? t("tabsDesign.missingIntervals", {
                      count: missing,
                      value: formatNumber(missing, i18n.language),
                    })
                  : undefined,
                valueClassName:
                  share === null
                    ? undefined
                    : share >= 0.95
                      ? "text-success"
                      : "text-warning",
              },
              {
                label: t("tabsDesign.gaps"),
                value: count(gaps.length),
                detail: t("tabsDesign.gapDetail"),
              },
              {
                label: t("tabsDesign.suspects"),
                value: count(suspects.length),
                detail: t("tabsDesign.reviewDetail"),
                valueClassName: suspects.length
                  ? "text-destructive"
                  : undefined,
              },
            ]}
          />
          <div>
            <h3 className="text-sm font-semibold">
              {t("tabsDesign.qualityTimeline")}
            </h3>
            <div
              className={
                range > 7
                  ? "mt-2 grid grid-cols-10 gap-1"
                  : "mt-2 flex flex-wrap gap-1.5"
              }
            >
              {days.map((date) => {
                const matches = issues.filter(
                  (issue) =>
                    issue.startEpochMillis < date.endEpochMillis &&
                    issue.endEpochMillis > date.startEpochMillis,
                );
                const status = !query.isSuccess
                  ? "bg-muted text-muted-foreground"
                  : matches.some(
                        (issue) => issue.kind === "suspect_observation",
                      )
                    ? "bg-destructive/15 text-destructive border-destructive/40"
                    : matches.length
                      ? "bg-warning/15 text-warning border-warning/40"
                      : "bg-success/15 text-success border-success/40";
                return (
                  <Link
                    key={date.startDate}
                    aria-label={new Intl.DateTimeFormat(i18n.language, {
                      dateStyle: "full",
                      timeZone: timezone,
                    }).format(date.startEpochMillis)}
                    className={`inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border px-2 text-xs font-medium ${status}`}
                    to={`/systems/${systemId}?date=${date.startDate}`}
                  >
                    {Number(date.startDate.slice(-2))}
                  </Link>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <i className="size-2.5 rounded-full bg-success" />
                {t("tabsDesign.noIssues")}
              </span>
              <span className="flex items-center gap-1.5">
                <i className="size-2.5 rounded-full bg-warning" />
                {t("dataQuality.kind.missing_interval")}
              </span>
              <span className="flex items-center gap-1.5">
                <i className="size-2.5 rounded-full bg-destructive" />
                {t("dataQuality.kind.suspect_observation")}
              </span>
            </div>
          </div>
        </div>
      </ViewerPanel>
      {reconciling ? (
        <Alert>
          <AlertTitle>{t("dataQuality.reconcilingTitle")}</AlertTitle>
          <AlertDescription>
            {t("dataQuality.reconcilingDescription")}
          </AlertDescription>
        </Alert>
      ) : null}
      <DataQualityIssues
        expectedIntervalMillis={coverage.data?.expectedIntervalMillis}
        issues={issues}
        key={range}
        onReview={
          canCorrect
            ? (issue) => {
                setReviewIssue(issue);
                setChosen(undefined);
                setOpen(true);
              }
            : undefined
        }
        state={query.status}
        systemId={systemId}
        timezone={timezone}
      />
      {canCorrect ? (
        <details
          className="rounded-lg border border-border bg-card px-4 py-3 text-sm"
          open={open}
          onToggle={(event) => setOpen(event.currentTarget.open)}
        >
          <summary className="cursor-pointer font-semibold">
            {t("dataQuality.correction.title")}
          </summary>
          <p className="mt-2 text-xs text-muted-foreground">
            {t("dataQuality.correction.description")}
          </p>
          {reviewIssue && review.data && review.data.observations.length > 1 ? (
            <label className="mt-3 flex flex-col gap-1 text-xs">
              {t("tabsDesign.selectReading")}
              <SelectInput
                value={chosen ?? ""}
                onChange={(event) => setChosen(event.target.value)}
              >
                <option value="">{t("tabsDesign.selectReading")}</option>
                {review.data.observations.map((item) => (
                  <option key={item.id} value={item.id}>
                    {`${formatInstant(item.measuredAtEpochMillis, i18n.language, timezone)} · ${formatQuantity(item.generationPowerWatts, "W", i18n.language, 0)}`}
                  </option>
                ))}
              </SelectInput>
            </label>
          ) : null}
          {reviewIssue && review.isPending ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {t("reporting.loading")}
            </p>
          ) : null}
          {reviewIssue && review.isError ? (
            <p className="mt-2 text-xs text-destructive" role="alert">
              {t("dataQuality.loadErrorDescription")}
            </p>
          ) : null}
          <CorrectionForm
            key={observation?.id ?? "manual"}
            systemId={systemId}
            initial={observation}
            onSubmitted={() => {
              setReconciling(true);
              void coverage.refetch();
              if (reviewIssue) void review.refetch();
            }}
          />
        </details>
      ) : null}
    </div>
  );
}
