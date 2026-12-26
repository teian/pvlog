import { useWeatherFeedSettings } from "@/features/administration/hooks/useAdministration";
import { Badge, ViewerPanel } from "@/shared/components";
import { useTranslation } from "react-i18next";
import { AdministrationQueryState } from "./AdministrationQueryState";
import { WeatherFeedSettingsForm } from "./WeatherFeedSettingsForm";

/** Displays provider-neutral site weather feed settings. @returns The weather feed panel. */
export function WeatherFeedPanel() {
  const { t } = useTranslation();
  const query = useWeatherFeedSettings();
  return (
    <ViewerPanel
      actions={
        query.data ? (
          <Badge variant={query.data.enabled ? "success" : "outline"}>
            {query.data.enabled
              ? t("administration.connectors.enabled")
              : t("administration.connectors.disabled")}
          </Badge>
        ) : null
      }
      description={t("administration.weatherFeed.description")}
      title={t("administration.weatherFeed.title")}
    >
      <AdministrationQueryState query={query} />
      {query.data ? (
        <WeatherFeedSettingsForm
          initial={query.data}
          key={query.data.updatedAtEpochMillis}
        />
      ) : null}
    </ViewerPanel>
  );
}
