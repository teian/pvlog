import { useRetentionBackupSettings } from "@/features/administration/hooks/useAdministration";
import { scheduleSummary } from "@/features/administration/utils/backupSchedule";
import { ViewerPanel } from "@/shared/components";
import { useTranslation } from "react-i18next";
import { AdministrationQueryState } from "./AdministrationQueryState";
import { OperationsPanel } from "./OperationsPanel";
import { RetentionBackupSettingsForm } from "./RetentionBackupSettingsForm";
import { RetentionOperationalPanel } from "./RetentionOperationalPanel";

/**
 * Displays retention and backup settings, followed by the operational state
 * with the saved schedule.
 *
 * @param props - Component properties.
 * @param props.accountId - Active account identifier.
 * @returns The panels of the retention and backup section.
 */
export function RetentionBackupPanel({
  accountId,
}: {
  accountId: string | null | undefined;
}) {
  const { t } = useTranslation();
  const query = useRetentionBackupSettings();
  return (
    <>
      <ViewerPanel
        description={t("administration.retention.description")}
        title={t("administration.retention.title")}
      >
        <AdministrationQueryState query={query} />
        {query.data ? (
          <RetentionBackupSettingsForm
            initial={query.data}
            key={query.data.updatedAtEpochMillis}
          />
        ) : null}
      </ViewerPanel>
      {query.data ? (
        <RetentionOperationalPanel
          accountId={accountId}
          automaticBackupsEnabled={query.data.automaticBackupsEnabled}
          summary={scheduleSummary(query.data, t)}
        />
      ) : (
        <OperationsPanel accountId={accountId} />
      )}
    </>
  );
}
