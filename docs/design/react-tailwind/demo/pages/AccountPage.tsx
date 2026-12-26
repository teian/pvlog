import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@/shared/components";
import {
  FingerprintIcon,
  KeyRoundIcon,
  MailIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import { AccountApiKeysPanel } from "../components/AccountApiKeysPanel";
import { AccountPasskeyPanel } from "../components/AccountPasskeyPanel";
import { PageHeader } from "../../components/PageHeader";

type AccountTab = "profile" | "passkeys" | "api-keys";

const TABS: { key: AccountTab; label: string; icon: typeof FingerprintIcon }[] =
  [
    { key: "profile", label: "Profil & Sicherheit", icon: ShieldCheckIcon },
    { key: "passkeys", label: "Passkeys", icon: FingerprintIcon },
    { key: "api-keys", label: "API-Schlüssel", icon: KeyRoundIcon },
  ];

/** Account management focused on profile, passkey sign-in and API keys. */
export function AccountPage() {
  const [activeTab, setActiveTab] = useState<AccountTab>("profile");
  const [displayName, setDisplayName] = useState("PVLog Developer");
  const email = "dev@pvlog.example";
  const [language, setLanguage] = useState("de");
  const [profileStatus, setProfileStatus] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordStatus, setPasswordStatus] = useState("");

  const submitPassword = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setPasswordStatus("Die neuen Passwörter stimmen nicht überein.");
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordStatus("Passwort in der Demo aktualisiert.");
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        badge={<Badge variant="outline">Interaktive Demo</Badge>}
        description="Persönliche Daten, Anmeldung und API-Schlüssel verwalten."
        title="Konto"
      />

      <nav
        aria-label="Kontobereiche"
        className="flex gap-1 overflow-x-auto border-b border-border"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "-mb-px inline-flex items-center gap-2 border-b-2 border-primary px-3 py-2.5 text-sm font-medium text-foreground transition-colors"
                  : "-mb-px inline-flex items-center gap-2 border-b-2 border-transparent px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:border-border hover:text-foreground"
              }
              key={tab.key}
              onClick={() => {
                setActiveTab(tab.key);
              }}
              type="button"
            >
              <Icon aria-hidden="true" className="size-4" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {activeTab === "profile" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <Card className="gap-4">
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Profil</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="flex flex-col gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  setProfileStatus("Profil in der Demo gespeichert.");
                }}
              >
                <div className="flex items-center gap-3 rounded-md border border-border bg-muted/20 px-3 py-2.5">
                  <span
                    aria-hidden="true"
                    className="flex size-9 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary"
                  >
                    {displayName.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {displayName}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {email}
                    </p>
                  </div>
                  <Badge variant="secondary">Lokales Konto</Badge>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      className="mb-1.5 block text-xs font-medium text-muted-foreground"
                      htmlFor="account-name"
                    >
                      Anzeigename
                    </label>
                    <input
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                      id="account-name"
                      onChange={(event) => {
                        setDisplayName(event.target.value);
                      }}
                      required
                      value={displayName}
                    />
                  </div>
                  <div>
                    <label
                      className="mb-1.5 block text-xs font-medium text-muted-foreground"
                      htmlFor="account-email"
                    >
                      E-Mail-Adresse
                    </label>
                    <div className="relative">
                      <MailIcon
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      />
                      <input
                        className="h-9 w-full rounded-md border border-input bg-muted/40 pl-9 pr-3 text-sm text-muted-foreground outline-none"
                        id="account-email"
                        readOnly
                        type="email"
                        value={email}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      E-Mail ist mit deiner Anmeldung verknüpft und nicht
                      änderbar.
                    </p>
                  </div>
                </div>
                <div>
                  <label
                    className="mb-1.5 block text-xs font-medium text-muted-foreground"
                    htmlFor="account-language"
                  >
                    Sprache
                  </label>
                  <select
                    className="h-9 w-full max-w-xs rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    id="account-language"
                    onChange={(event) => {
                      setLanguage(event.target.value);
                    }}
                    value={language}
                  >
                    <option value="de">Deutsch</option>
                    <option value="en">English</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit">Profil speichern</Button>
                  {profileStatus ? (
                    <span className="text-sm text-success" role="status">
                      {profileStatus}
                    </span>
                  ) : null}
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="gap-4">
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold">Passwort ändern</h2>
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                Für die lokale Anmeldung mit Passwort.
              </p>
            </CardHeader>
            <CardContent>
              <form className="flex flex-col gap-3" onSubmit={submitPassword}>
                <div>
                  <label
                    className="mb-1.5 block text-xs font-medium text-muted-foreground"
                    htmlFor="account-current-password"
                  >
                    Aktuelles Passwort
                  </label>
                  <input
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    id="account-current-password"
                    onChange={(event) => {
                      setCurrentPassword(event.target.value);
                    }}
                    required
                    type="password"
                    value={currentPassword}
                  />
                </div>
                <div>
                  <label
                    className="mb-1.5 block text-xs font-medium text-muted-foreground"
                    htmlFor="account-new-password"
                  >
                    Neues Passwort
                  </label>
                  <input
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    id="account-new-password"
                    minLength={12}
                    onChange={(event) => {
                      setNewPassword(event.target.value);
                    }}
                    required
                    type="password"
                    value={newPassword}
                  />
                </div>
                <div>
                  <label
                    className="mb-1.5 block text-xs font-medium text-muted-foreground"
                    htmlFor="account-confirm-password"
                  >
                    Neues Passwort bestätigen
                  </label>
                  <input
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    id="account-confirm-password"
                    minLength={12}
                    onChange={(event) => {
                      setConfirmPassword(event.target.value);
                    }}
                    required
                    type="password"
                    value={confirmPassword}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button type="submit">Passwort speichern</Button>
                  {passwordStatus ? (
                    <span
                      className={
                        passwordStatus.includes("stimmen nicht")
                          ? "text-sm text-destructive"
                          : "text-sm text-success"
                      }
                      role="status"
                    >
                      {passwordStatus}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                  Tipp: Mit einem Passkey kannst du das Passwort später ganz
                  weglassen.
                </p>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeTab === "passkeys" ? <AccountPasskeyPanel /> : null}

      {activeTab === "api-keys" ? <AccountApiKeysPanel /> : null}
    </div>
  );
}
