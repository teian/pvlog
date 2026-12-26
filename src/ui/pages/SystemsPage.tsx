import { NoSystemNotice } from "@/entities/system";
import { useSession } from "@/features/auth";
import {
  SystemsAttention,
  SystemsSummary,
  SystemsTable,
  useSystemOverviews,
} from "@/features/reporting";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  PageHeader,
} from "@/shared/components";
import { AppShell } from "@/widgets";
import { PlusIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

/** Lists every system visible to the current session. @returns The systems page. */
export function SystemsPage() {
  const { t } = useTranslation();
  const session = useSession();
  const systemIds = session.data?.systemIds ?? [];
  const queries = useSystemOverviews(systemIds);
  const systems = queries.flatMap((query) => (query.data ? [query.data] : []));
  const canManage =
    session.data?.permissions.includes("system_manage") ?? false;
  return (
    <AppShell systemIds={systemIds}>
      <PageHeader
        actions={
          canManage && systemIds.length > 0 ? (
            <Button asChild size="sm">
              <Link to="/setup">
                <PlusIcon data-icon="inline-start" />
                {t("reporting.systems.add")}
              </Link>
            </Button>
          ) : undefined
        }
        description={t("reporting.systems.description")}
        title={t("reporting.systems.title")}
      />
      {queries.some((query) => query.isError) ? (
        <Alert variant="destructive">
          <AlertTitle>{t("reporting.errorTitle")}</AlertTitle>
          <AlertDescription>{t("reporting.errorDescription")}</AlertDescription>
        </Alert>
      ) : null}
      {session.data && systemIds.length === 0 ? (
        <NoSystemNotice canManage={canManage} />
      ) : null}
      {queries.some((query) => query.isPending) ? (
        <p className="text-sm text-muted-foreground">
          {t("reporting.loading")}
        </p>
      ) : null}
      {systems.length > 0 ? (
        <>
          <SystemsSummary systems={systems} />
          <SystemsTable systems={systems} />
          <SystemsAttention systems={systems} />
        </>
      ) : null}
    </AppShell>
  );
}
