import type { DataState } from "@/entities/system";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  PageHeader,
} from "@/shared/components";
import { formatAge } from "@/shared/lib/format";
import { cn } from "@/shared/lib/utils";
import { TriangleAlertIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** Dashboard header properties. */
export interface DashboardHeaderProps {
  /** Age of the latest observation in seconds. */
  ageSeconds: number;
  /** Title of the first active alert, when present. */
  alertTitle?: string | undefined;
  /** Localized current date. */
  date: string;
  /** Whether readings exist and are current; only current data is presented as live. */
  dataState: DataState;
  /** Number of active systems in the current account scope. */
  systemCount: number;
}

/** Renders dashboard identity, freshness, and the active fault callout. @param props - Current dashboard state. @returns The dashboard header region. */
export function DashboardHeader({
  ageSeconds,
  alertTitle,
  date,
  dataState,
  systemCount,
}: DashboardHeaderProps) {
  const { i18n, t } = useTranslation();
  const age = formatAge(ageSeconds, i18n.language);
  const fresh = dataState === "current";

  return (
    <>
      <PageHeader
        title={t("dashboard.title")}
        description={t("dashboard.systemSummary", { count: systemCount, date })}
        badge={
          alertTitle ? (
            <Badge variant="fault">{t("dashboard.fault")}</Badge>
          ) : undefined
        }
      />
      {dataState === "none" ? null : (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span
            aria-hidden="true"
            className={cn(
              "size-2 rounded-full",
              fresh ? "bg-success motion-safe:animate-pulse" : "bg-warning",
            )}
          />
          {fresh ? t("dashboard.live", { age }) : t("dashboard.stale", { age })}
        </p>
      )}
      {fresh && alertTitle ? (
        <Alert variant="destructive">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>{alertTitle}</AlertTitle>
          <AlertDescription>
            {t("dashboard.activeAlertDescription")}
          </AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}
