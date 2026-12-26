import { OperationsPanel } from "./OperationsPanel";

/**
 * Combines the backup cadence summary with server-backed operational availability.
 *
 * @param props - Session context and current backup schedule state.
 * @param props.accountId - Active account identifier, when available.
 * @param props.automaticBackupsEnabled - Whether automatic backups are enabled.
 * @param props.summary - Localized cadence summary.
 * @returns Operations card showing the backup state.
 */
export function RetentionOperationalPanel({
  accountId,
  automaticBackupsEnabled,
  summary,
}: {
  accountId: string | null | undefined;
  automaticBackupsEnabled: boolean;
  summary: string;
}) {
  return (
    <OperationsPanel
      accountId={accountId}
      automaticBackupsEnabled={automaticBackupsEnabled}
      backupSummary={summary}
    />
  );
}
