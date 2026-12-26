import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import {
  CheckIcon,
  ClockIcon,
  CopyIcon,
  KeyRoundIcon,
  PlusIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { useState, type SyntheticEvent } from "react";

type ApiScope = "telemetry:write" | "telemetry:read" | "systems:read" | "systems:write";

const SCOPES: {
  value: ApiScope;
  label: string;
  short: string;
  description: string;
}[] = [
  {
    value: "telemetry:write",
    label: "PV-Daten hochladen",
    short: "PV-Daten: hochladen",
    description:
      "PV-Messwerte hochladen, ohne Lesezugriff zu erhalten.",
  },
  {
    value: "telemetry:read",
    label: "PV-Daten lesen",
    short: "PV-Daten: lesen",
    description: "PV-Messwerte, Berichte und Statistiken lesen.",
  },
  {
    value: "systems:read",
    label: "Anlagen lesen",
    short: "Anlagen: lesen",
    description: "Anlagen- und Wechselrichterkonfiguration lesen.",
  },
  {
    value: "systems:write",
    label: "Anlagen ändern",
    short: "Anlagen: ändern",
    description:
      "Anlagen- und Wechselrichterkonfiguration ändern. Nur bei Bedarf vergeben.",
  },
];

interface DemoApiKey {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiScope[];
  createdAt: string;
  expiresAt: string | null;
  revoked: boolean;
}

const INITIAL_KEYS: DemoApiKey[] = [
  {
    id: "key-1",
    name: "smalog · PV Gehann",
    prefix: "pvlog_7f2a…",
    scopes: ["telemetry:write"],
    createdAt: "15.11.2026",
    expiresAt: null,
    revoked: false,
  },
  {
    id: "key-2",
    name: "Reporting-Export",
    prefix: "pvlog_c41d…",
    scopes: ["telemetry:read", "systems:read"],
    createdAt: "18.12.2026",
    expiresAt: "18.06.2027",
    revoked: false,
  },
];

/** Generates a one-time demo secret for a newly created API key. */
function createSecret(): string {
  const random = Math.random().toString(36).slice(2, 18);
  const random2 = Math.random().toString(36).slice(2, 18);
  return `pvlog_${random}${random2}`;
}

/** Formats a datetime-local value as a German date. */
function formatExpiry(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Creates, lists and revokes permission-scoped account API keys. */
export function AccountApiKeysPanel() {
  const [keys, setKeys] = useState<DemoApiKey[]>(INITIAL_KEYS);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<ApiScope[]>([]);
  const [expiry, setExpiry] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState("");

  const nameInvalid = attempted && name.trim() === "";
  const scopesInvalid = attempted && selected.length === 0;
  const canSubmit = name.trim() !== "" && selected.length > 0;

  const toggleScope = (scope: ApiScope, checked: boolean) => {
    setSelected((current) =>
      checked
        ? [...current, scope]
        : current.filter((item) => item !== scope),
    );
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAttempted(true);
    if (!canSubmit) return;
    const token = createSecret();
    const prefix = `${token.slice(0, 11)}…`;
    const key: DemoApiKey = {
      id: `key-${String(Date.now())}`,
      name: name.trim(),
      prefix,
      scopes: [...selected],
      createdAt: "19.12.2026",
      expiresAt: formatExpiry(expiry),
      revoked: false,
    };
    setKeys((current) => [key, ...current]);
    setSecret(token);
    setCopied(false);
    setName("");
    setSelected([]);
    setExpiry("");
    setAttempted(false);
    setFeedback("API-Schlüssel erstellt. Der geheime Teil wird nur einmal angezeigt.");
  };

  const copySecret = () => {
    if (!secret) return;
    void navigator.clipboard.writeText(secret).then(() => {
      setCopied(true);
    });
  };

  const revokeKey = (id: string) => {
    setKeys((current) =>
      current.map((item) =>
        item.id === id ? { ...item, revoked: true } : item,
      ),
    );
    setFeedback("Der API-Schlüssel wurde widerrufen.");
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="text-sm text-muted-foreground">
        Erstelle getrennte, widerrufbare API-Schlüssel für Integrationen, ohne
        dein Passwort oder unnötige Anlagenrechte weiterzugeben.
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <form
          className="rounded-lg border border-border bg-card p-5"
          onSubmit={submit}
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
            >
              <PlusIcon className="size-5" />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                API-Schlüssel erstellen
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Wähle nur die Berechtigungen, die diese Integration benötigt.
                Berechtigungen schließen einander nicht automatisch ein.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="api-key-name">Name</FieldLabel>
              <Input
                aria-describedby={
                  nameInvalid ? "api-key-name-error" : undefined
                }
                aria-invalid={nameInvalid}
                id="api-key-name"
                onChange={(event) => {
                  setName(event.target.value);
                }}
                placeholder="z. B. Reporting-Export"
                value={name}
              />
              {nameInvalid ? (
                <p
                  className="mt-1 text-xs text-destructive"
                  id="api-key-name-error"
                >
                  Gib einen Namen für den API-Schlüssel ein.
                </p>
              ) : null}
            </Field>

            <fieldset
              aria-describedby={
                scopesInvalid ? "api-key-scopes-error" : undefined
              }
            >
              <legend className="text-sm font-medium text-foreground">
                Berechtigungen
              </legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {SCOPES.map((scope) => {
                  const active = selected.includes(scope.value);
                  return (
                    <label
                      className={
                        active
                          ? "flex cursor-pointer items-start gap-2.5 rounded-md border border-primary bg-primary/5 p-3 text-sm transition-colors"
                          : "flex cursor-pointer items-start gap-2.5 rounded-md border border-border p-3 text-sm transition-colors hover:bg-muted/30"
                      }
                      key={scope.value}
                    >
                      <input
                        aria-label={scope.label}
                        checked={active}
                        className="mt-0.5 size-4 accent-primary"
                        onChange={(event) => {
                          toggleScope(scope.value, event.target.checked);
                        }}
                        type="checkbox"
                        value={scope.value}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium text-foreground">
                          {scope.label}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                          {scope.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {scopesInvalid ? (
                <p
                  className="mt-2 text-xs text-destructive"
                  id="api-key-scopes-error"
                >
                  Wähle mindestens eine Berechtigung aus.
                </p>
              ) : null}
            </fieldset>

            <Field>
              <FieldLabel htmlFor="api-key-expiry">
                Ablaufzeitpunkt (optional)
              </FieldLabel>
              <Input
                id="api-key-expiry"
                onChange={(event) => {
                  setExpiry(event.target.value);
                }}
                type="datetime-local"
                value={expiry}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Leer lassen, wenn der Schlüssel nicht automatisch ablaufen
                soll.
              </p>
            </Field>

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit">
                <KeyRoundIcon aria-hidden="true" className="size-4" />
                API-Schlüssel erstellen
              </Button>
            </div>
          </div>
        </form>

        <div className="flex flex-col gap-4">
          {secret ? (
            <div className="rounded-lg border border-success/30 bg-success/5 p-5">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-md bg-success/15 text-success"
                >
                  <ShieldCheckIcon className="size-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">
                    Dein neuer API-Schlüssel
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Kopiere diesen Schlüssel jetzt. Aus Sicherheitsgründen
                    wird er später nicht erneut angezeigt.
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2 rounded-md border border-border bg-background p-2">
                <code className="min-w-0 flex-1 break-all font-mono text-xs text-foreground">
                  {secret}
                </code>
                <Button
                  aria-label="API-Schlüssel kopieren"
                  onClick={copySecret}
                  size="icon-sm"
                  type="button"
                  variant="outline"
                >
                  {copied ? (
                    <CheckIcon aria-hidden="true" className="text-success" />
                  ) : (
                    <CopyIcon aria-hidden="true" />
                  )}
                </Button>
              </div>
              {copied ? (
                <p className="mt-2 text-xs text-success" role="status">
                  Kopiert
                </p>
              ) : null}
            </div>
          ) : (
            <div className="rounded-lg border border-border/70 bg-muted/20 p-4 text-xs leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">
                Nur einmal sichtbar
              </p>
              <p className="mt-1">
                PVLog speichert nur einen Hash des Schlüssels und kann den
                geheimen Teil später nicht erneut anzeigen. Widerrufe
                Schlüssel, sobald eine Integration nicht mehr benötigt wird.
              </p>
            </div>
          )}

          <div className="rounded-lg border border-border/70 bg-muted/20 p-4 text-xs leading-relaxed text-muted-foreground">
            <p className="font-medium text-foreground">
              Logger brauchen keinen Konto-Schlüssel
            </p>
            <p className="mt-1">
              Eine Datenquelle stellt ihren eigenen Schlüssel aus, der nur für
              eine Anlage gilt. Füge eine Datenquelle in den Einstellungen der
              Anlage hinzu.
            </p>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Vorhandene API-Schlüssel
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Es werden nur sichere Metadaten angezeigt. Der geheime Teil eines
              Schlüssels kann nicht erneut angezeigt werden.
            </p>
          </div>
          <Badge variant="secondary">
            {keys.filter((key) => !key.revoked).length} aktiv
          </Badge>
        </div>
        {keys.length === 0 ? (
          <p className="px-5 py-5 text-sm text-muted-foreground">
            Es wurden noch keine Konto-API-Schlüssel erstellt.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Berechtigungen</TableHead>
                <TableHead>Erstellt</TableHead>
                <TableHead>Läuft ab</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Aktion</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((key) => (
                <TableRow key={key.id}>
                  <TableCell>
                    <strong className="text-sm">{key.name}</strong>
                    <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">
                      {key.prefix}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {key.scopes.map((scope) => {
                        const entry = SCOPES.find(
                          (item) => item.value === scope,
                        );
                        return (
                          <Badge key={scope} variant="outline">
                            {entry?.short ?? scope}
                          </Badge>
                        );
                      })}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">{key.createdAt}</TableCell>
                  <TableCell className="text-xs">
                    {key.expiresAt ? (
                      <span className="inline-flex items-center gap-1">
                        <ClockIcon
                          aria-hidden="true"
                          className="size-3.5 text-muted-foreground"
                        />
                        {key.expiresAt}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Nie</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={key.revoked ? "outline" : "success"}>
                      {key.revoked ? "Widerrufen" : "Aktiv"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {key.revoked ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" type="button" variant="outline">
                            Widerrufen
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>
                              {key.name} widerrufen?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              Diese Integration verliert sofort den Zugriff.
                              Andere API-Schlüssel bleiben unverändert.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => {
                                revokeKey(key.id);
                              }}
                              variant="destructive"
                            >
                              API-Schlüssel widerrufen
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {feedback ? (
        <p className="text-sm text-success" role="status">
          {feedback}
        </p>
      ) : null}
    </div>
  );
}
