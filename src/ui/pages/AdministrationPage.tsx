import {
  AdministrationSectionContent,
  type AdministrationSection,
} from "@/features/administration";
import { useSession } from "@/features/auth";
import { Button, PageHeader, SectionNavigation } from "@/shared/components";
import { AppShell } from "@/widgets";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

const sections = new Set<AdministrationSection>([
  "users",
  "data-sources",
  "alert-rules",
  "notifications",
  "retention-backup",
  "system-logs",
]);

/** Displays session identity links and account-scoped RBAC/audit data when authorized. @returns The administration page. */
export function AdministrationPage() {
  const { t } = useTranslation();
  const session = useSession();
  const accountId = session.data?.accountId;
  const [searchParams] = useSearchParams();
  const requestedSection = searchParams.get("section") as AdministrationSection;
  const section = sections.has(requestedSection) ? requestedSection : "users";
  return (
    <AppShell systemIds={session.data?.systemIds}>
      <PageHeader
        title={t("administration.title")}
        description={t("administration.description")}
        actions={
          <Button asChild size="sm" variant="outline">
            <Link to="/">{t("administration.navigation.leave")}</Link>
          </Button>
        }
      />
      <div className="grid gap-4 md:grid-cols-[13rem_minmax(0,1fr)]">
        <SectionNavigation
          active={section}
          label={t("administration.navigation.label")}
          sections={[...sections].map((key) => ({
            key,
            label: t(`administration.navigation.${key}`),
            to: `/administration?section=${key}`,
          }))}
        />
        <section
          aria-labelledby="administration-section-title"
          className="flex min-w-0 flex-col gap-4"
        >
          <header>
            <h2
              className="text-lg font-bold tracking-tight"
              id="administration-section-title"
            >
              {t(`administration.navigation.${section}`)}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t(`administration.sectionDescriptions.${section}`)}
            </p>
          </header>
          <AdministrationSectionContent
            accountId={accountId}
            section={section}
            systemId={session.data?.systemIds[0]}
          />
        </section>
      </div>
    </AppShell>
  );
}
