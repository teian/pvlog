import { useSession } from "@/features/auth";
import {
  useCreateWebhook,
  useDeleteWebhook,
  useVerifyWebhook,
  useWebhooks,
} from "@/features/administration/hooks/useAdministration";
import {
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
  ViewerPanel,
} from "@/shared/components";
import { PlusIcon, Trash2Icon, WebhookIcon } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";
import { AdministrationQueryState } from "./AdministrationQueryState";

/** Displays webhook notification targets with create, verify, and delete actions. @param props - Active account context. @returns Webhook notification workspace. */
export function NotificationChannelsPanel({
  accountId,
}: {
  accountId: string | null | undefined;
}) {
  const { t } = useTranslation();
  const canManage =
    useSession().data?.permissions.includes("integration_manage") ?? false;
  const webhooks = useWebhooks(accountId);
  const create = useCreateWebhook(accountId);
  const verify = useVerifyWebhook(accountId);
  const remove = useDeleteWebhook(accountId);
  const [endpoint, setEndpoint] = useState("");
  const [events, setEvents] = useState("alert_opened, alert_resolved");
  const [challenge, setChallenge] = useState<string | null>(null);

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!endpoint.trim()) return;
    create.mutate(
      {
        endpoint: endpoint.trim(),
        events: events
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
      },
      {
        onSuccess: (created) => {
          setChallenge(created.challenge ?? null);
          setEndpoint("");
        },
      },
    );
  }

  return (
    <ViewerPanel
      actions={
        webhooks.data ? (
          <Badge variant="secondary">
            {t("administration.notifications.count", {
              count: webhooks.data.length,
            })}
          </Badge>
        ) : null
      }
      description={t("administration.notifications.description")}
      flush
      title={t("administration.notifications.title")}
    >
      <AdministrationQueryState
        className="p-4 sm:p-5"
        missingAccount={!accountId}
        query={webhooks}
      />
      {webhooks.data?.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground sm:p-5">
          {t("administration.notifications.empty")}
        </p>
      ) : null}
      {webhooks.data?.length ? (
        <ul aria-label={t("administration.notifications.title")}>
          {webhooks.data.map((webhook) => (
            <li
              className="flex flex-wrap items-center gap-3 border-b px-4 py-3.5 last:border-0 sm:px-5"
              key={webhook.id}
            >
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
              >
                <WebhookIcon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-xs font-semibold">
                  {webhook.endpoint}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("administration.notifications.events", {
                    count: webhook.events.length,
                  })}
                </p>
              </div>
              <Badge
                variant={webhook.state === "active" ? "success" : "warning"}
              >
                {t(`administration.notifications.states.${webhook.state}`)}
              </Badge>
              {canManage &&
              webhook.state === "pending_verification" &&
              challenge ? (
                <Button
                  disabled={verify.isPending}
                  onClick={() => {
                    verify.mutate({ webhookId: webhook.id, challenge });
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {t("administration.notifications.verify")}
                </Button>
              ) : null}
              {canManage ? (
                <Button
                  aria-label={t("administration.notifications.deleteLabel", {
                    endpoint: webhook.endpoint,
                  })}
                  className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={remove.isPending}
                  onClick={() => {
                    remove.mutate(webhook.id);
                  }}
                  size="icon"
                  type="button"
                  variant="outline"
                >
                  <Trash2Icon aria-hidden="true" className="size-4" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {webhooks.data && canManage ? (
        <form
          className="grid gap-3 border-t px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] md:items-end"
          onSubmit={submit}
        >
          <Field>
            <FieldLabel htmlFor="webhook-endpoint">
              {t("administration.notifications.endpoint")}
            </FieldLabel>
            <Input
              id="webhook-endpoint"
              onChange={(event) => {
                setEndpoint(event.target.value);
              }}
              placeholder="https://example.test/hooks/pvlog"
              required
              type="url"
              value={endpoint}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="webhook-events">
              {t("administration.notifications.eventsLabel")}
            </FieldLabel>
            <Input
              id="webhook-events"
              onChange={(event) => {
                setEvents(event.target.value);
              }}
              value={events}
            />
          </Field>
          <Button disabled={create.isPending || !endpoint.trim()} type="submit">
            <PlusIcon aria-hidden="true" className="size-4" />
            {t("administration.notifications.create")}
          </Button>
        </form>
      ) : null}
      {challenge ? (
        <p className="border-t px-5 py-2 text-xs text-muted-foreground">
          {t("administration.notifications.challenge", { challenge })}
        </p>
      ) : null}
      {create.isError || verify.isError || remove.isError ? (
        <p className="border-t px-5 py-2 text-sm text-destructive" role="alert">
          {t("administration.notifications.createError")}
        </p>
      ) : null}
    </ViewerPanel>
  );
}
