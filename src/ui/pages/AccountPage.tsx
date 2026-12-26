import { AccountApiKeyManager } from "@/features/accountApiKeys";
import {
  AccountProfileForm,
  PasswordChangeForm,
} from "@/features/accountSettings";
import { useSession } from "@/features/auth";
import { PasskeyPanel } from "@/features/passkeys";
import { PageHeader } from "@/shared/components";
import { cn } from "@/shared/lib/utils";
import { AppShell } from "@/widgets";
import {
  FingerprintIcon,
  KeyRoundIcon,
  ShieldCheckIcon,
  type LucideIcon,
} from "lucide-react";
import { useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";

type AccountTab = "profile" | "passkeys" | "api-keys";

const TABS: { key: AccountTab; labelKey: string; icon: LucideIcon }[] = [
  { key: "profile", labelKey: "account.tabs.profile", icon: ShieldCheckIcon },
  { key: "passkeys", labelKey: "account.tabs.passkeys", icon: FingerprintIcon },
  { key: "api-keys", labelKey: "account.tabs.apiKeys", icon: KeyRoundIcon },
];

/** Displays self-service account settings split into profile, passkey, and API-key tabs. @returns Consolidated account page. */
export function AccountPage() {
  const { t } = useTranslation();
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const activeTab = params.get("tab") ?? "profile";
  const canManageApiKeys =
    session.data?.permissions.includes("credential_manage") ?? false;
  const tabs = TABS.filter((tab) => tab.key !== "api-keys" || canManageApiKeys);
  const active = tabs.some((tab) => tab.key === activeTab)
    ? activeTab
    : "profile";

  return (
    <AppShell systemIds={session.data?.systemIds}>
      <PageHeader
        title={t("account.title")}
        description={t("account.description")}
      />
      <nav
        aria-label={t("account.tabs.label")}
        className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = active === tab.key;
          return (
            <button
              aria-current={selected ? "page" : undefined}
              className={cn(
                "-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
                selected
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
              )}
              key={tab.key}
              onClick={() => {
                setParams(tab.key === "profile" ? {} : { tab: tab.key });
              }}
              type="button"
            >
              <Icon aria-hidden="true" className="size-4" />
              {t(tab.labelKey)}
            </button>
          );
        })}
      </nav>
      {active === "profile" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <AccountProfileForm />
          <PasswordChangeForm />
        </div>
      ) : null}
      {active === "passkeys" ? <PasskeyPanel /> : null}
      {active === "api-keys" && canManageApiKeys ? (
        <section
          aria-labelledby="account-api-keys-title"
          className="flex flex-col gap-4"
        >
          <header>
            <h2
              className="text-lg font-bold tracking-tight"
              id="account-api-keys-title"
            >
              {t("accountApiKeys.title")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("accountApiKeys.description")}
            </p>
          </header>
          <AccountApiKeyManager />
        </section>
      ) : null}
    </AppShell>
  );
}
