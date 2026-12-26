import { useSession } from "@/features/auth";
import { SystemSetupWizard } from "@/features/systemSetup";
import { Button, PageHeader } from "@/shared/components";
import { AppShell } from "@/widgets";
import { ArrowLeftIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";

/** Hosts the guided setup for a new system, or resumes it for an existing one. @returns The protected setup route. */
export function SetupPage() {
  const { t } = useTranslation();
  const session = useSession();
  const navigate = useNavigate();
  const { systemId } = useParams();
  return (
    <AppShell systemIds={session.data?.systemIds}>
      <PageHeader
        actions={
          <Button asChild size="sm" variant="outline">
            <Link to="/systems">
              <ArrowLeftIcon data-icon="inline-start" />
              {t("setup.back")}
            </Link>
          </Button>
        }
        description={t("setup.description")}
        title={t("setup.title")}
      />
      <SystemSetupWizard
        key={systemId ?? "new"}
        onCancel={() => {
          void navigate("/systems");
        }}
        onFinished={(id) => {
          void navigate(`/systems/${id}`);
        }}
        {...(systemId ? { resumeSystemId: systemId } : {})}
      />
    </AppShell>
  );
}
