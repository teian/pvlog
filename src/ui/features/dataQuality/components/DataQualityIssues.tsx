import { useDataSources } from "@/entities/dataSource";
import {
  dataQualityKindSchema,
  type DataQualityIssue,
} from "@/features/dataQuality/api/dataQualityApi";
import { DataQualityTable } from "@/features/dataQuality/components/DataQualityTable";
import { Button, SelectInput, ViewerPanel } from "@/shared/components";
import { formatNumber } from "@/shared/lib/format";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** Findings listed at once; a month of short gaps can hold hundreds. */
const PAGE_SIZE = 25;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

/**
 * Lists the findings of the selected period by kind and page.
 *
 * @param props - Component properties.
 * @param props.expectedIntervalMillis - Distance between two expected readings.
 * @param props.issues - Findings of the period.
 * @param props.onReview - Opens the correction of a finding; omitted without the permission.
 * @param props.state - Whether the findings are loading, failed or available.
 * @param props.systemId - System whose data sources are named.
 * @param props.timezone - IANA timezone of the system.
 * @returns The panel with filter, table and paging.
 */
export function DataQualityIssues({
  expectedIntervalMillis,
  issues,
  onReview,
  state,
  systemId,
  timezone,
}: {
  expectedIntervalMillis?: number | undefined;
  issues: DataQualityIssue[];
  onReview?: ((issue: DataQualityIssue) => void) | undefined;
  state: "error" | "pending" | "success";
  systemId: string;
  timezone: string;
}) {
  const { t, i18n } = useTranslation();
  const sources = useDataSources(systemId);
  const [filter, setFilter] = useState("all");
  const [requestedPage, setPage] = useState(0);
  const filtered = issues.filter(
    (issue) => filter === "all" || issue.kind === filter,
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pages - 1);
  const sourceName = (reference: string) =>
    sources.data?.find((source) => source.id === reference)?.name ??
    (UUID.test(reference) ? t("dataQuality.table.unknownSource") : reference);
  return (
    <ViewerPanel
      actions={
        <label className="flex items-center gap-2 text-xs">
          {t("dataQuality.table.kind")}
          <SelectInput
            className="h-8 w-auto"
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(0);
            }}
            value={filter}
          >
            <option value="all">{t("tabsDesign.allIssues")}</option>
            {dataQualityKindSchema.options.map((kind) => (
              <option key={kind} value={kind}>
                {t(`dataQuality.kind.${kind}`)}
              </option>
            ))}
          </SelectInput>
        </label>
      }
      description={t("tabsDesign.issueCount", {
        count: filtered.length,
        value: formatNumber(filtered.length, i18n.language),
      })}
      flush
      title={t("tabsDesign.flaggedReadings")}
    >
      {state === "error" ? (
        <p className="p-4 text-sm text-destructive" role="alert">
          {t("dataQuality.loadErrorDescription")}
        </p>
      ) : state === "pending" ? (
        <p className="p-4 text-sm text-muted-foreground">
          {t("reporting.loading")}
        </p>
      ) : (
        <DataQualityTable
          expectedIntervalMillis={expectedIntervalMillis}
          issues={filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)}
          locale={i18n.language}
          onReview={onReview}
          sourceName={sourceName}
          timezone={timezone}
        />
      )}
      {pages > 1 ? (
        <nav
          aria-label={t("dataQuality.paging.label")}
          className="flex items-center justify-end gap-2 border-t px-4 py-3 sm:px-5"
        >
          <span aria-live="polite" className="text-xs text-muted-foreground">
            {t("dataQuality.paging.position", { page: page + 1, pages })}
          </span>
          <Button
            disabled={page === 0}
            onClick={() => {
              setPage(page - 1);
            }}
            size="sm"
            variant="outline"
          >
            {t("dataQuality.paging.previous")}
          </Button>
          <Button
            disabled={page === pages - 1}
            onClick={() => {
              setPage(page + 1);
            }}
            size="sm"
            variant="outline"
          >
            {t("dataQuality.paging.next")}
          </Button>
        </nav>
      ) : null}
    </ViewerPanel>
  );
}
