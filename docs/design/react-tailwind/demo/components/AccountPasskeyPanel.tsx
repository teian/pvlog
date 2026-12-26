import { Badge, Button, Field, FieldLabel, Input } from "@/shared/components";
import {
  FingerprintIcon,
  KeyRoundIcon,
  LaptopIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { useState, type SyntheticEvent } from "react";

interface DemoPasskey {
  id: string;
  name: string;
  device: "platform" | "security-key";
  createdAt: string;
  lastUsed: string;
  synced: boolean;
}

type AuthPreference = "passkey" | "password" | "both";

const INITIAL_PASSKEYS: DemoPasskey[] = [
  {
    id: "passkey-1",
    name: "MacBook Pro · Touch ID",
    device: "platform",
    createdAt: "12.11.2026",
    lastUsed: "Heute, 15:58",
    synced: true,
  },
];

const AUTH_OPTIONS: { value: AuthPreference; label: string }[] = [
  { value: "passkey", label: "Nur Passkey" },
  { value: "both", label: "Passkey + Passwort" },
  { value: "password", label: "Nur Passwort" },
];

/** Passkey configuration for signing in without a password. */
export function AccountPasskeyPanel() {
  const [passkeys, setPasskeys] = useState<DemoPasskey[]>(INITIAL_PASSKEYS);
  const [preference, setPreference] = useState<AuthPreference>("both");
  const [deviceName, setDeviceName] = useState("");
  const [deviceKind, setDeviceKind] = useState<"platform" | "security-key">(
    "platform",
  );
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(
    null,
  );

  const addPasskey = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = deviceName.trim();
    if (!name) {
      setFeedback({
        tone: "error",
        message: "Bitte gib einen Namen für dieses Gerät ein.",
      });
      return;
    }
    setPasskeys((current) => [
      ...current,
      {
        id: `passkey-${String(Date.now())}`,
        name,
        device: deviceKind,
        createdAt: "19.12.2026",
        lastUsed: "Noch nicht verwendet",
        synced: deviceKind === "platform",
      },
    ]);
    setDeviceName("");
    setFeedback({
      tone: "success",
      message: `Passkey „${name}“ wurde in der Demo registriert.`,
    });
  };

  const removePasskey = (passkey: DemoPasskey) => {
    setPasskeys((current) => current.filter((item) => item.id !== passkey.id));
    setFeedback({
      tone: "success",
      message: `Passkey „${passkey.name}“ wurde entfernt.`,
    });
  };

  const savePreference = () => {
    if (preference === "passkey" && passkeys.length === 0) {
      setFeedback({
        tone: "error",
        message:
          "Registriere zuerst einen Passkey, bevor du die Passwortanmeldung abschaltest.",
      });
      return;
    }
    setFeedback({
      tone: "success",
      message:
        preference === "passkey"
          ? "Anmeldung nur noch per Passkey. Das Passwort bleibt als Wiederherstellungscode-Fallback aktiv."
          : preference === "both"
            ? "Passkey und Passwort sind beide zur Anmeldung erlaubt."
            : "Anmeldung nur per Passwort. Passkeys bleiben registriert.",
    });
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
      <div className="flex flex-col gap-4">
        <div className="rounded-lg border border-border bg-card">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
              >
                <FingerprintIcon className="size-5" />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Registrierte Passkeys
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Geräte, mit denen du dich ohne Passwort anmelden kannst.
                </p>
              </div>
            </div>
            <Badge variant={preference === "password" ? "outline" : "success"}>
              {passkeys.length === 1
                ? "1 Passkey"
                : `${String(passkeys.length)} Passkeys`}
            </Badge>
          </div>

          {passkeys.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted-foreground">
              Noch keine Passkeys registriert. Füge ein Gerät hinzu, um
              Passwortanmeldung zu ersetzen.
            </p>
          ) : (
            <ul aria-label="Registrierte Passkeys" className="divide-y divide-border">
              {passkeys.map((passkey) => (
                <li
                  className="flex flex-wrap items-center gap-3 px-5 py-3.5"
                  key={passkey.id}
                >
                  <span
                    aria-hidden="true"
                    className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
                  >
                    {passkey.device === "platform" ? (
                      <LaptopIcon className="size-4" />
                    ) : (
                      <KeyRoundIcon className="size-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {passkey.name}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {passkey.device === "platform"
                        ? "Gerätegebunden · Face ID / Touch ID"
                        : "Sicherheitsschlüssel · USB / NFC"}
                      {passkey.synced ? " · synchronisiert" : ""}
                    </p>
                  </div>
                  <div className="text-right text-xs text-muted-foreground">
                    <p>Registriert {passkey.createdAt}</p>
                    <p>Zuletzt {passkey.lastUsed}</p>
                  </div>
                  <Button
                    aria-label={`Passkey ${passkey.name} entfernen`}
                    className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => {
                      removePasskey(passkey);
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
          )}
        </div>

        <form
          className="rounded-lg border border-border bg-card p-5"
          onSubmit={addPasskey}
        >
          <h3 className="text-sm font-semibold text-foreground">
            Passkey hinzufügen
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Registriere dieses Gerät oder einen Sicherheitsschlüssel mit
            Fingerabdruck, Gesichtserkennung oder Geräte-PIN.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_auto] sm:items-end">
            <Field>
              <FieldLabel htmlFor="passkey-device-name">Gerätename</FieldLabel>
              <Input
                id="passkey-device-name"
                onChange={(event) => {
                  setDeviceName(event.target.value);
                }}
                placeholder="z. B. Arbeitslaptop"
                required
                value={deviceName}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="passkey-device-kind">Typ</FieldLabel>
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                id="passkey-device-kind"
                onChange={(event) => {
                  setDeviceKind(
                    event.target.value as "platform" | "security-key",
                  );
                }}
                value={deviceKind}
              >
                <option value="platform">Dieses Gerät (Face/Touch ID)</option>
                <option value="security-key">Sicherheitsschlüssel</option>
              </select>
            </Field>
            <Button disabled={!deviceName.trim()} type="submit">
              <PlusIcon aria-hidden="true" className="size-4" />
              Passkey registrieren
            </Button>
          </div>
        </form>
      </div>

      <div className="flex flex-col gap-4">
        <div className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground">
            Anmeldung bevorzugen
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Lege fest, wie du dich bei pvlog anmeldest. Passkeys ersetzen das
            Passwort, wo unterstützt.
          </p>
          <div className="mt-3 flex flex-col gap-1.5">
            {AUTH_OPTIONS.map((option) => {
              const active = preference === option.value;
              return (
                <button
                  aria-pressed={active}
                  className={
                    active
                      ? "flex w-full items-center justify-between rounded-md border border-primary bg-primary/10 px-3 py-2 text-left text-sm font-medium text-primary transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      : "flex w-full items-center justify-between rounded-md border border-border px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  }
                  key={option.value}
                  onClick={() => {
                    setPreference(option.value);
                  }}
                  type="button"
                >
                  {option.label}
                  {active ? (
                    <span className="size-2 rounded-full bg-primary" />
                  ) : null}
                </button>
              );
            })}
          </div>
          <Button
            className="mt-3 w-full"
            onClick={savePreference}
            size="sm"
            type="button"
            variant="outline"
          >
            Anmeldeart speichern
          </Button>
          {preference === "passkey" ? (
            <p className="mt-2 text-[11px] leading-snug text-muted-foreground">
              Halte mindestens einen registrierten Passkey als
              Wiederherstellungsweg bereit.
            </p>
          ) : null}
        </div>

        <div className="rounded-lg border border-border/70 bg-muted/20 p-4 text-xs leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground">So funktioniert es</p>
          <p className="mt-1">
            Ein Passkey ersetzt das Passwort durch einen Schlüssel in deinem
            Gerät. Der private Schlüssel verlässt das Gerät nie.
          </p>
        </div>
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
