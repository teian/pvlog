import {
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { MailIcon, PlusIcon, WebhookIcon } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import {
  DEMO_ACTION_TIMESTAMP,
  EMAIL_ENCRYPTION_LABELS,
  WEBHOOK_STATE_LABELS,
  appendAuditEvent,
  eventCountLabel,
  nextDemoId,
  type AdministrationSectionProps,
  type DemoEmailEncryption,
  type DemoStatus,
  type DemoWebhook,
  type DemoWebhookState,
} from "../administration";
import { SelectInput } from "../../components/SelectInput";
import { ViewerPanel } from "../../components/ViewerPanel";

const WEBHOOK_STATE_VARIANT: Record<
  DemoWebhookState,
  "success" | "warning" | "outline"
> = {
  active: "success",
  pending_verification: "warning",
  disabled: "outline",
};

/** Email delivery settings and webhook notification targets. */
export function AdministrationNotificationsPanel({
  state,
  onChange,
}: AdministrationSectionProps) {
  const [email, setEmail] = useState({
    enabled: state.email.enabled,
    recipient: state.email.recipient,
    host: state.email.host,
    port: state.email.port,
    username: state.email.username,
    credentialSecretRef: state.email.credentialSecretRef,
    encryption: state.email.encryption,
  });
  const [webhookEndpoint, setWebhookEndpoint] = useState("");
  const [webhookEvents, setWebhookEvents] = useState(
    "alert_opened, alert_resolved",
  );
  const [feedback, setFeedback] = useState<DemoStatus | null>(null);

  const saveEmail = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (email.enabled && (!email.recipient.trim() || !email.host.trim())) {
      setFeedback({
        tone: "error",
        message: "Empfänger und Host sind für aktivierte E-Mails erforderlich.",
      });
      return;
    }
    onChange((current) => ({
      ...current,
      email: {
        ...email,
        recipient: email.recipient.trim(),
        host: email.host.trim(),
        username: email.username.trim(),
        credentialSecretRef: email.credentialSecretRef.trim(),
        updatedAt: DEMO_ACTION_TIMESTAMP,
      },
    }));
    setFeedback({
      tone: "success",
      message: "E-Mail-Einstellungen in der Demo gespeichert.",
    });
  };

  const createWebhook = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const endpoint = webhookEndpoint.trim();
    if (!endpoint) {
      setFeedback({
        tone: "error",
        message: "Bitte gib einen Webhook-Endpunkt ein.",
      });
      return;
    }
    const events = webhookEvents
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const webhook: DemoWebhook = {
      id: nextDemoId("webhook"),
      endpoint,
      events,
      state: "pending_verification",
    };
    onChange((current) =>
      appendAuditEvent(
        { ...current, webhooks: [...current.webhooks, webhook] },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Webhook-Ziel erstellt",
          target: "Benachrichtigungsziel",
          outcome: "succeeded",
        },
      ),
    );
    setWebhookEndpoint("");
    setFeedback({
      tone: "success",
      message: "Webhook-Ziel wurde angelegt und wartet auf Bestätigung.",
    });
  };

  const toggleWebhook = (webhook: DemoWebhook) => {
    const nextState: DemoWebhookState =
      webhook.state === "active" ? "disabled" : "active";
    onChange((current) => ({
      ...current,
      webhooks: current.webhooks.map((item) =>
        item.id === webhook.id ? { ...item, state: nextState } : item,
      ),
    }));
    setFeedback({
      tone: "success",
      message: `${webhook.endpoint} ist jetzt ${
        nextState === "active" ? "aktiv" : "deaktiviert"
      }.`,
    });
  };

  const deleteWebhook = (webhook: DemoWebhook) => {
    onChange((current) => ({
      ...current,
      webhooks: current.webhooks.filter((item) => item.id !== webhook.id),
    }));
    setFeedback({
      tone: "success",
      message: "Webhook-Ziel wurde in der Demo gelöscht.",
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <ViewerPanel
        description="Ausgehender Mailserver für Alarm-E-Mails."
        title="E-Mail — SMTP-Einstellungen"
      >
        <form className="grid gap-4 md:grid-cols-2" onSubmit={saveEmail}>
          <div className="flex items-center justify-between gap-4 md:col-span-2">
            <FieldLabel htmlFor="admin-email-enabled">
              E-Mail-Benachrichtigungen aktivieren
            </FieldLabel>
            <Switch
              checked={email.enabled}
              id="admin-email-enabled"
              onCheckedChange={(enabled) => {
                setEmail({ ...email, enabled });
              }}
            />
          </div>
          <Field>
            <FieldLabel htmlFor="admin-email-recipient">Empfänger</FieldLabel>
            <Input
              id="admin-email-recipient"
              onChange={(event) => {
                setEmail({ ...email, recipient: event.target.value });
              }}
              required={email.enabled}
              type="email"
              value={email.recipient}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-email-host">Host</FieldLabel>
            <Input
              id="admin-email-host"
              onChange={(event) => {
                setEmail({ ...email, host: event.target.value });
              }}
              required={email.enabled}
              value={email.host}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-email-port">Port</FieldLabel>
            <Input
              id="admin-email-port"
              max={65535}
              min={1}
              onChange={(event) => {
                setEmail({ ...email, port: Number(event.target.value) });
              }}
              type="number"
              value={email.port}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-email-username">Benutzername</FieldLabel>
            <Input
              id="admin-email-username"
              onChange={(event) => {
                setEmail({ ...email, username: event.target.value });
              }}
              value={email.username}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-email-secret">
              Secret-Referenz für das Passwort
            </FieldLabel>
            <Input
              id="admin-email-secret"
              onChange={(event) => {
                setEmail({ ...email, credentialSecretRef: event.target.value });
              }}
              value={email.credentialSecretRef}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-email-encryption">
              Verschlüsselung
            </FieldLabel>
            <SelectInput
              id="admin-email-encryption"
              onChange={(event) => {
                setEmail({
                  ...email,
                  encryption: event.target.value as DemoEmailEncryption,
                });
              }}
              value={email.encryption}
            >
              {(
                Object.keys(EMAIL_ENCRYPTION_LABELS) as DemoEmailEncryption[]
              ).map((encryption) => (
                <option key={encryption} value={encryption}>
                  {EMAIL_ENCRYPTION_LABELS[encryption]}
                </option>
              ))}
            </SelectInput>
          </Field>
          <div className="flex flex-wrap items-center gap-3 md:col-span-2">
            <Button type="submit">
              <MailIcon aria-hidden="true" className="size-4" />
              Einstellungen speichern
            </Button>
            <span className="text-xs text-muted-foreground">
              Zuletzt gespeichert: {state.email.updatedAt}
            </span>
          </div>
        </form>
      </ViewerPanel>

      <ViewerPanel
        description="Wohin Alarme zugestellt werden."
        flush
        title="Benachrichtigungsziele"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Endpunkt</TableHead>
              <TableHead>Ereignisse</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Aktion</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {state.webhooks.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4}>
                  Es sind keine Webhook-Benachrichtigungsziele konfiguriert.
                </TableCell>
              </TableRow>
            ) : (
              state.webhooks.map((webhook) => (
                <TableRow key={webhook.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <WebhookIcon
                        aria-hidden="true"
                        className="size-4 text-muted-foreground"
                      />
                      <span className="font-mono text-xs">
                        {webhook.endpoint}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">
                    {eventCountLabel(webhook.events.length)}
                    <span className="mt-0.5 block text-muted-foreground">
                      {webhook.events.join(", ")}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={WEBHOOK_STATE_VARIANT[webhook.state]}>
                      {WEBHOOK_STATE_LABELS[webhook.state]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        onClick={() => {
                          toggleWebhook(webhook);
                        }}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {webhook.state === "active" ? "Deaktivieren" : "Aktivieren"}
                      </Button>
                      <Button
                        aria-label={`${webhook.endpoint} löschen`}
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => {
                          deleteWebhook(webhook);
                        }}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Löschen
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <div className="border-t border-border px-4 py-4 sm:px-5">
          <form
            className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] md:items-end"
            onSubmit={createWebhook}
          >
            <Field>
              <FieldLabel htmlFor="admin-webhook-endpoint">
                Webhook-Endpunkt
              </FieldLabel>
              <Input
                id="admin-webhook-endpoint"
                onChange={(event) => {
                  setWebhookEndpoint(event.target.value);
                }}
                placeholder="https://example.test/hooks/pvlog"
                required
                type="url"
                value={webhookEndpoint}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="admin-webhook-events">Ereignisse</FieldLabel>
              <Input
                id="admin-webhook-events"
                onChange={(event) => {
                  setWebhookEvents(event.target.value);
                }}
                placeholder="alert_opened, alert_resolved"
                value={webhookEvents}
              />
            </Field>
            <Button disabled={!webhookEndpoint.trim()} type="submit">
              <PlusIcon aria-hidden="true" className="size-4" />
              Webhook hinzufügen
            </Button>
          </form>
        </div>
      </ViewerPanel>

      {feedback ? (
        <p
          className={
            feedback.tone === "error"
              ? "text-sm text-destructive"
              : "text-sm text-success"
          }
          role="status"
        >
          {feedback.message}
        </p>
      ) : null}
    </div>
  );
}
