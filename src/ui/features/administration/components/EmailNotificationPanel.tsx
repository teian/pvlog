import { useEmailNotificationSettings } from "@/features/administration/hooks/useAdministration";
import { ViewerPanel } from "@/shared/components";
import { useTranslation } from "react-i18next";
import { AdministrationQueryState } from "./AdministrationQueryState";
import { EmailNotificationSettingsForm } from "./EmailNotificationSettingsForm";

/** Displays deployment-safe email delivery settings. @returns The email panel. */
export function EmailNotificationPanel() {
  const { t } = useTranslation();
  const query = useEmailNotificationSettings();
  return (
    <ViewerPanel
      description={t("administration.email.description")}
      title={t("administration.email.title")}
    >
      <AdministrationQueryState query={query} />
      {query.data ? (
        <EmailNotificationSettingsForm
          initial={query.data}
          key={query.data.updatedAtEpochMillis}
        />
      ) : null}
    </ViewerPanel>
  );
}
