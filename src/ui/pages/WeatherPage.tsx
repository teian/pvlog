import {
  ReportToolbar,
  useWeatherReport,
  WeatherReportView,
} from "@/features/reporting";
import { Button, ViewerPanel } from "@/shared/components";
import { formatInstant } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ReportPageFrame } from "./ReportPageFrame";
import { useReportPage } from "./useReportPage";

/** Shows the weather forecast at a system and the expected yield. @returns The weather page. */
export function WeatherPage() {
  const { i18n, t } = useTranslation();
  const context = useReportPage();
  const report = useWeatherReport(context.systemId);
  const issuedAt = report.data?.issuedAtEpochMillis ?? null;
  return (
    <ReportPageFrame
      context={context}
      description={t("reporting.weather.description")}
      needsReadings={false}
      query={report}
      title={t("reporting.weather.title")}
      toolbar={
        <ReportToolbar
          onSelectSystem={context.selectSystem}
          summary={
            issuedAt === null
              ? undefined
              : t("reporting.weather.issuedAt", {
                  time: formatInstant(
                    issuedAt,
                    i18n.language,
                    context.system?.timezone,
                  ),
                })
          }
          systemId={context.systemId}
          systemIds={context.systemIds}
        />
      }
    >
      {report.data?.points.length && context.system ? (
        <WeatherReportView
          report={report.data}
          timezone={context.system.timezone}
        />
      ) : (
        <ViewerPanel title={t("reporting.weather.noForecastTitle")}>
          <p className="max-w-2xl text-sm text-muted-foreground">
            {t("reporting.weather.noForecast")}
          </p>
          {context.canManage ? (
            <Button asChild className="mt-4" size="sm">
              <Link to={`/systems/${context.systemId}/settings/general`}>
                {t("reporting.weather.checkLocation")}
              </Link>
            </Button>
          ) : null}
        </ViewerPanel>
      )}
    </ReportPageFrame>
  );
}
