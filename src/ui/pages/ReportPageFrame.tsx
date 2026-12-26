import { NoDataNotice, NoSystemNotice } from "@/entities/system";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  PageHeader,
} from "@/shared/components";
import { AppShell } from "@/widgets";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ReportPageContext } from "./useReportPage";

/**
 * Frames a report page: header, toolbar and the states without a report.
 *
 * @param props - Component properties.
 * @param props.children - The report; rendered once it can be shown.
 * @param props.context - Selected system.
 * @param props.description - Localized page description.
 * @param props.needsReadings - Whether the report is empty without readings.
 * @param props.query - State of the report's request.
 * @param props.title - Localized page title.
 * @param props.toolbar - Selections between header and report.
 * @returns The page.
 */
export function ReportPageFrame({
  children,
  context,
  description,
  needsReadings = true,
  query,
  title,
  toolbar,
}: {
  children: ReactNode;
  context: ReportPageContext;
  description: string;
  needsReadings?: boolean;
  query: { isError: boolean; isPending: boolean };
  title: string;
  toolbar: ReactNode;
}) {
  const { t } = useTranslation();
  const content = () => {
    if (!context.systemId)
      return <NoSystemNotice canManage={context.canManage} />;
    if (query.isError)
      return (
        <Alert variant="destructive">
          <AlertTitle>{t("reporting.errorTitle")}</AlertTitle>
          <AlertDescription>{t("reporting.errorDescription")}</AlertDescription>
        </Alert>
      );
    if (needsReadings && context.system?.dataState === "none")
      return <NoDataNotice systemId={context.systemId} />;
    if (query.isPending || !context.system)
      return (
        <p className="text-sm text-muted-foreground">
          {t("reporting.loading")}
        </p>
      );
    return children;
  };
  return (
    <AppShell systemIds={context.systemIds}>
      <PageHeader description={description} title={title} />
      {context.systemId ? toolbar : null}
      {content()}
    </AppShell>
  );
}
