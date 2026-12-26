import type {
  DataQualityIssue,
  DataQualityKind,
} from "@/features/dataQuality/api/dataQualityApi";
import {
  Badge,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import {
  formatInstant,
  formatNumber,
  formatQuantity,
  MISSING_VALUE,
} from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

const SEVERE_KINDS = new Set<DataQualityKind>([
  "suspect_observation",
  "source_conflict",
  "rejected_ingestion",
]);

/** Data quality table properties. */
export interface DataQualityTableProps {
  /** Issues to list, ordered by start time. */ issues: DataQualityIssue[];
  /** IANA timezone used to format the listed interval boundaries. */
  timezone: string;
  /** Active i18next locale. */ locale: string;
  /** Names the data source behind a stored reference. */
  sourceName: (reference: string) => string;
  /** Opens the correction of an issue; omitted without the permission. */
  onReview?: ((issue: DataQualityIssue) => void) | undefined;
  /** Distance between two expected readings. */
  expectedIntervalMillis?: number | undefined;
}

/** Lists data-quality issues in an accessible table, using badge text (not color alone) to convey severity. @param props - Issues and formatting context. @returns The data-quality table. */
export function DataQualityTable({
  issues,
  timezone,
  locale,
  sourceName,
  onReview,
  expectedIntervalMillis,
}: DataQualityTableProps) {
  const { t } = useTranslation();
  const instant = (time: number) => formatInstant(time, locale, timezone);
  const missingIntervals = (intervals: number) => {
    const count = Math.max(1, Math.round(intervals));
    return t("tabsDesign.missingIntervals", {
      count,
      value: formatNumber(count, locale),
    });
  };
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("dataQuality.table.kind")}</TableHead>
          <TableHead>{t("dataQuality.table.range")}</TableHead>
          <TableHead>{t("dataQuality.table.sources")}</TableHead>
          <TableHead>{t("dataQuality.table.reason")}</TableHead>
          <TableHead>{t("tabsDesign.action")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {!issues.length ? (
          <TableRow>
            <TableCell colSpan={5}>{t("dataQuality.noIssues")}</TableCell>
          </TableRow>
        ) : null}
        {issues.map((issue) => (
          <TableRow
            key={`${String(issue.startEpochMillis)}-${issue.kind}-${issue.sourceReferences.join(",")}`}
          >
            <TableCell>
              <Badge
                variant={SEVERE_KINDS.has(issue.kind) ? "fault" : "warning"}
              >
                {t(`dataQuality.kind.${issue.kind}`)}
              </Badge>
            </TableCell>
            <TableCell>
              {issue.endEpochMillis - issue.startEpochMillis <= 1
                ? instant(issue.startEpochMillis)
                : t("dataQuality.table.rangeValue", {
                    start: instant(issue.startEpochMillis),
                    end: instant(issue.endEpochMillis),
                  })}
            </TableCell>
            <TableCell>
              {issue.sourceReferences.length > 0
                ? issue.sourceReferences.map(sourceName).join(", ")
                : MISSING_VALUE}
            </TableCell>
            <TableCell>
              {issue.generationPowerWatts != null ? (
                <>
                  {formatQuantity(issue.generationPowerWatts, "W", locale, 0)}{" "}
                  ·{" "}
                </>
              ) : null}
              {issue.kind === "missing_interval" && expectedIntervalMillis
                ? missingIntervals(
                    (issue.endEpochMillis - issue.startEpochMillis) /
                      expectedIntervalMillis,
                  )
                : issue.reasonCode
                  ? t(`tabsDesign.qualityReasons.${issue.reasonCode}`, {
                      defaultValue: issue.reasonCode,
                    })
                  : t(`dataQuality.kind.${issue.kind}`)}
            </TableCell>
            <TableCell>
              {onReview &&
              (issue.kind === "suspect_observation" ||
                issue.kind === "source_conflict" ||
                issue.kind === "counter_reset") ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onReview(issue)}
                >
                  {t("tabsDesign.review")}
                </Button>
              ) : (
                MISSING_VALUE
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
