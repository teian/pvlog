import { useOperationalSummary } from "@/features/administration/hooks/useAdministration";
import { ViewerPanel } from "@/shared/components";
import { useTranslation } from "react-i18next";

const categories = [
  "alerts",
  "alertEvents",
  "webhooks",
  "importsExports",
  "workers",
  "storage",
  "backups",
  "readiness",
] as const;

/** Displays safe operational administration availability and counts. @param props - Active account context, optional backup cadence summary, and backup toggle state. @returns The operations panel. */
export function OperationsPanel({
  accountId,
  backupSummary,
  automaticBackupsEnabled,
}: {
  accountId?: string | null | undefined;
  backupSummary?: string;
  automaticBackupsEnabled?: boolean;
}) {
  const { t } = useTranslation();
  const summary = useOperationalSummary(accountId);
  return (
    <ViewerPanel
      description={t("administration.operations.description")}
      title={t("administration.operations.title")}
    >
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {categories.map((category) => {
          const count = summary.data?.[category];
          return (
            <div className="rounded-md border p-3" key={category}>
              <dt className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                {t(`administration.operations.${category}`)}
              </dt>
              <dd className="mt-1 text-sm font-medium">
                {category === "backups" && automaticBackupsEnabled !== undefined
                  ? automaticBackupsEnabled
                    ? (backupSummary ??
                      t("administration.operations.unavailable"))
                    : t("administration.retention.manualBackups")
                  : count === undefined || count === null
                    ? t("administration.operations.unavailable")
                    : t("administration.operations.available", { count })}
              </dd>
            </div>
          );
        })}
      </dl>
    </ViewerPanel>
  );
}
