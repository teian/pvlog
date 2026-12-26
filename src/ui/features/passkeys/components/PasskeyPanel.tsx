import {
  createBrowserPasskey,
  useAuthPreference,
  useDeletePasskey,
  usePasskeys,
  useSaveAuthPreference,
} from "@/features/passkeys";
import type { AuthPreference } from "@/features/passkeys";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldLabel,
  Input,
  Skeleton,
} from "@/shared/components";
import {
  FingerprintIcon,
  KeyRoundIcon,
  LaptopIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";

const AUTH_OPTIONS: AuthPreference[] = ["passkey", "both", "password"];

/**
 * Lists registered passkeys, registers new devices via WebAuthn, and stores the sign-in preference.
 *
 * @returns Passkey settings workspace.
 */
export function PasskeyPanel() {
  const { i18n, t } = useTranslation();
  const passkeys = usePasskeys();
  const preference = useAuthPreference();
  const savePreference = useSaveAuthPreference();
  const remove = useDeletePasskey();
  const [deviceName, setDeviceName] = useState("");
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const locale = i18n.language === "de" ? "de-DE" : "en-US";
  const supported =
    typeof window !== "undefined" && "PublicKeyCredential" in window;
  const currentPreference = preference.data ?? "both";

  async function addPasskey(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = deviceName.trim();
    if (!name) {
      setFeedback({
        tone: "error",
        message: t("account.passkeys.deviceNameRequired"),
      });
      return;
    }
    try {
      await createBrowserPasskey(name);
      setDeviceName("");
      setFeedback({
        tone: "success",
        message: t("account.passkeys.registeredMessage", { name }),
      });
      await passkeys.refetch();
    } catch (error) {
      const unsupported =
        error instanceof Error && error.message === "passkey_unsupported";
      setFeedback({
        tone: "error",
        message: t(
          unsupported
            ? "account.passkeys.unsupported"
            : "account.passkeys.registerError",
        ),
      });
    }
  }

  function removePasskey(id: string, name: string) {
    remove.mutate(id, {
      onSuccess: () => {
        setFeedback({
          tone: "success",
          message: t("account.passkeys.removed", { name }),
        });
      },
      onError: () => {
        setFeedback({
          tone: "error",
          message: t("account.passkeys.removeError"),
        });
      },
    });
  }

  function changePreference(next: AuthPreference) {
    savePreference.mutate(next, {
      onSuccess: () => {
        setFeedback({
          tone: "success",
          message: t("account.passkeys.preferenceSaved"),
        });
      },
      onError: () => {
        setFeedback({
          tone: "error",
          message: t("account.passkeys.preferenceError"),
        });
      },
    });
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
      <div className="flex flex-col gap-4">
        <Card className="gap-0 overflow-hidden py-0">
          <CardHeader className="flex flex-row items-start justify-between gap-3 border-b py-4">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
              >
                <FingerprintIcon className="size-5" />
              </span>
              <div>
                <CardTitle>
                  <h2 className="text-sm font-semibold">
                    {t("account.passkeys.title")}
                  </h2>
                </CardTitle>
                <CardDescription>
                  {t("account.passkeys.description")}
                </CardDescription>
              </div>
            </div>
            <Badge
              variant={
                passkeys.data && passkeys.data.length > 0
                  ? "success"
                  : "outline"
              }
            >
              {t("account.passkeys.count", {
                count: passkeys.data?.length ?? 0,
              })}
            </Badge>
          </CardHeader>
          <CardContent className="px-0">
            {passkeys.isPending ? <Skeleton className="m-5 h-16" /> : null}
            {passkeys.isError ? (
              <p className="p-5 text-sm text-muted-foreground">
                {t("account.passkeys.loadError")}
              </p>
            ) : null}
            {passkeys.data?.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted-foreground">
                {t("account.passkeys.empty")}
              </p>
            ) : null}
            {passkeys.data && passkeys.data.length > 0 ? (
              <ul
                aria-label={t("account.passkeys.title")}
                className="divide-y divide-border"
              >
                {passkeys.data.map((passkey) => (
                  <li
                    className="flex flex-wrap items-center gap-3 px-5 py-3.5"
                    key={passkey.id}
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
                    >
                      {passkey.transports.includes("internal") ? (
                        <LaptopIcon className="size-4" />
                      ) : (
                        <KeyRoundIcon className="size-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {passkey.name}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {passkey.transports.includes("internal")
                          ? t("account.passkeys.platform")
                          : t("account.passkeys.securityKey")}
                      </p>
                    </div>
                    <div className="text-right text-xs text-muted-foreground">
                      <p>
                        {t("account.passkeys.registered", {
                          date: new Intl.DateTimeFormat(locale, {
                            dateStyle: "medium",
                          }).format(passkey.createdAtEpochMillis),
                        })}
                      </p>
                      <p>
                        {passkey.lastUsedAtEpochMillis === null
                          ? t("account.passkeys.neverUsed")
                          : t("account.passkeys.lastUsed", {
                              date: new Intl.DateTimeFormat(locale, {
                                dateStyle: "medium",
                                timeStyle: "short",
                              }).format(passkey.lastUsedAtEpochMillis),
                            })}
                      </p>
                    </div>
                    <Button
                      aria-label={t("account.passkeys.remove", {
                        name: passkey.name,
                      })}
                      className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={remove.isPending}
                      onClick={() => {
                        removePasskey(passkey.id, passkey.name);
                      }}
                      size="icon"
                      type="button"
                      variant="outline"
                    >
                      <Trash2Icon aria-hidden="true" className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-sm font-semibold">
                {t("account.passkeys.addTitle")}
              </h2>
            </CardTitle>
            <CardDescription>
              {t("account.passkeys.addDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
              onSubmit={(event) => {
                void addPasskey(event);
              }}
            >
              <Field>
                <FieldLabel htmlFor="passkey-device-name">
                  {t("account.passkeys.deviceName")}
                </FieldLabel>
                <Input
                  id="passkey-device-name"
                  onChange={(event) => {
                    setDeviceName(event.target.value);
                  }}
                  placeholder={t("account.passkeys.deviceNamePlaceholder")}
                  required
                  value={deviceName}
                />
              </Field>
              <Button disabled={!deviceName.trim() || !supported} type="submit">
                <PlusIcon aria-hidden="true" className="size-4" />
                {t("account.passkeys.register")}
              </Button>
            </form>
            {!supported ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("account.passkeys.unsupported")}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-sm font-semibold">
                {t("account.passkeys.preferenceTitle")}
              </h2>
            </CardTitle>
            <CardDescription>
              {t("account.passkeys.preferenceDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {AUTH_OPTIONS.map((option) => {
              const active = currentPreference === option;
              return (
                <button
                  aria-pressed={active}
                  className={
                    active
                      ? "flex w-full items-center justify-between rounded-md border border-primary bg-primary/10 px-3 py-2 text-left text-sm font-medium text-primary transition-colors"
                      : "flex w-full items-center justify-between rounded-md border border-border px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                  }
                  key={option}
                  onClick={() => {
                    changePreference(option);
                  }}
                  type="button"
                >
                  {t(`account.passkeys.preference.${option}`)}
                  {active ? (
                    <span className="size-2 rounded-full bg-primary" />
                  ) : null}
                </button>
              );
            })}
          </CardContent>
        </Card>

        <Card className="bg-muted/20">
          <CardHeader>
            <CardTitle>
              <h2 className="text-sm font-semibold">
                {t("account.passkeys.howItWorksTitle")}
              </h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("account.passkeys.howItWorks")}
            </p>
          </CardContent>
        </Card>
      </div>

      {feedback ? (
        <p
          className={
            feedback.tone === "error"
              ? "xl:col-span-2 text-sm text-destructive"
              : "xl:col-span-2 text-sm text-success"
          }
          role="status"
        >
          {feedback.message}
        </p>
      ) : null}
    </div>
  );
}
