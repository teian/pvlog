import { SessionRequestError } from "@/shared/api/sessionRequest";
import { Skeleton } from "@/shared/components";
import { cn } from "@/shared/lib/utils";
import { useTranslation } from "react-i18next";

/** The parts of a query that decide what a panel shows instead of its content. */
export interface AdministrationQuery {
  /** Failure of the last request, if any. */
  error: unknown;
  /** Whether the last request failed. */
  isError: boolean;
  /** Whether the first request is still running. */
  isLoading: boolean;
}

/**
 * Says why an administration panel has no content yet.
 *
 * A refusal names the role as the reason. Any other failure is reported as
 * such, so that an outage does not read like a missing permission.
 *
 * @param props - Component properties.
 * @param props.className - Spacing for panels whose content touches the border.
 * @param props.missingAccount - Whether the panel needs an account the session lacks.
 * @param props.query - State of the query that fills the panel.
 * @returns A placeholder or the reason, or nothing once the content is there.
 */
export function AdministrationQueryState({
  className,
  missingAccount = false,
  query,
}: {
  className?: string;
  missingAccount?: boolean;
  query: AdministrationQuery;
}) {
  const { t } = useTranslation();
  if (query.isLoading)
    return (
      <div className={className}>
        <Skeleton className="h-24 w-full" />
      </div>
    );
  if (!query.isError && !missingAccount) return null;
  const refused =
    query.error instanceof SessionRequestError && query.error.status === 403;
  return (
    <p className={cn("text-sm text-muted-foreground", className)}>
      {missingAccount
        ? t("administration.noAccount")
        : refused
          ? t("administration.restricted")
          : t("administration.loadError")}
    </p>
  );
}
