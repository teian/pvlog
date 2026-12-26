import { AccountApiKeyCreateForm } from "@/features/accountApiKeys/components/AccountApiKeyCreateForm";
import { AccountApiKeyTable } from "@/features/accountApiKeys/components/AccountApiKeyTable";
import { OneTimeApiKeyDialog } from "@/features/accountApiKeys/components/OneTimeApiKeyDialog";
import {
  useAccountApiKeys,
  useCreateAccountApiKey,
} from "@/features/accountApiKeys/hooks/useAccountApiKeys";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from "@/shared/components";
import { PlusIcon, ShieldCheckIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** Coordinates safe API-key metadata with an ephemeral one-time secret. @returns Account API-key management cards. */
export function AccountApiKeyManager() {
  const { t } = useTranslation();
  const keys = useAccountApiKeys();
  const [secret, setSecret] = useState<string | null>(null);
  const create = useCreateAccountApiKey((apiKey) => {
    setSecret(apiKey);
  });
  const activeCount =
    keys.data?.filter((key) => key.revokedAtEpochMillis === null).length ?? 0;
  return (
    <>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
              >
                <PlusIcon className="size-5" />
              </span>
              <div>
                <CardTitle>{t("accountApiKeys.createTitle")}</CardTitle>
                <CardDescription>
                  {t("accountApiKeys.createDescription")}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <AccountApiKeyCreateForm
              pending={create.isPending}
              onSubmit={(input) => {
                create.mutate(input);
              }}
            />
            {create.isError ? (
              <p className="mt-3 text-sm text-destructive" role="alert">
                {t("accountApiKeys.createError")}
              </p>
            ) : null}
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <OneTimeApiKeyDialog
            apiKey={secret}
            onClose={() => {
              setSecret(null);
            }}
          />

          <Card className="bg-muted/20">
            <CardHeader>
              <CardTitle>
                <h2 className="text-sm font-semibold">
                  {t("accountApiKeys.secret.title")}
                </h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t("accountApiKeys.listDescription")}
              </p>
            </CardContent>
          </Card>
          <Card className="bg-muted/20">
            <CardHeader>
              <div className="flex items-start gap-2">
                <ShieldCheckIcon
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-primary"
                />
                <div>
                  <CardTitle>
                    <h2 className="text-sm font-semibold">
                      {t("accountApiKeys.uploaderHint")}
                    </h2>
                  </CardTitle>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <a className="text-xs underline" href="/systems">
                {t("accountApiKeys.uploaderHintLink")}
              </a>
            </CardContent>
          </Card>
        </div>
      </div>
      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="flex flex-row items-start justify-between gap-2 border-b py-3.5">
          <div>
            <CardTitle>{t("accountApiKeys.listTitle")}</CardTitle>
            <CardDescription>
              {t("accountApiKeys.listDescription")}
            </CardDescription>
          </div>
          <Badge variant="secondary">
            {t("accountApiKeys.activeCount", { count: activeCount })}
          </Badge>
        </CardHeader>
        <CardContent className="px-0 pb-4">
          {keys.isPending ? <Skeleton className="m-5 h-24 w-full" /> : null}
          {keys.isError ? (
            <Alert className="m-5" variant="destructive">
              <AlertTitle>{t("accountApiKeys.loadErrorTitle")}</AlertTitle>
              <AlertDescription>
                {t("accountApiKeys.loadErrorDescription")}
              </AlertDescription>
            </Alert>
          ) : null}
          {keys.data ? <AccountApiKeyTable keys={keys.data} /> : null}
        </CardContent>
      </Card>
    </>
  );
}
