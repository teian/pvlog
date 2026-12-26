import {
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
  Switch,
} from "@/shared/components";
import {
  CalendarClockIcon,
  CircleCheckIcon,
  DatabaseBackupIcon,
  PlayIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import {
  BACKUP_FREQUENCY_LABELS,
  BACKUP_WEEKDAY_LABELS,
  DEMO_ACTION_TIMESTAMP,
  appendAuditEvent,
  formatDemoBytes,
  type AdministrationSectionProps,
  type DemoBackupFrequency,
  type DemoRetentionSettings,
  type DemoStatus,
} from "../administration";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SelectInput } from "../../components/SelectInput";
import { ViewerPanel } from "../../components/ViewerPanel";
import { NOW } from "../time";

const OPERATIONAL_CATEGORIES = [
  { key: "alerts", label: "Alarmregeln" },
  { key: "alertEvents", label: "Alarmereignisse" },
  { key: "webhooks", label: "Webhooks" },
  { key: "importsExports", label: "Importe und Exporte" },
  { key: "workers", label: "Worker und Dead Letters" },
  { key: "storage", label: "Speicherintegrität" },
  { key: "backups", label: "Sicherungen" },
  { key: "readiness", label: "Bereitschaft" },
] as const;

const FREQUENCY_OPTIONS: { value: DemoBackupFrequency; label: string }[] = [
  { value: "daily", label: "Täglich" },
  { value: "weekly", label: "Wöchentlich" },
  { value: "monthly", label: "Monatlich" },
];

const RETENTION_CHOICES = [
  { days: 90, label: "3 Monate" },
  { days: 180, label: "6 Monate" },
  { days: 365, label: "1 Jahr" },
  { days: 730, label: "2 Jahre" },
] as const;

const MONTH_OPTIONS = Array.from({ length: 28 }, (_, index) => index + 1);

/** Computes the next automatic backup date from the structured schedule. */
function nextBackup(
  settings: DemoRetentionSettings,
  now: Date = NOW,
): Date | null {
  if (!settings.automaticBackupsEnabled) return null;
  const [hours, minutes] = settings.backupTime.split(":").map(Number);
  const candidate = new Date(now);
  candidate.setHours(hours ?? 2, minutes ?? 0, 0, 0);
  if (settings.backupFrequency === "weekly") {
    // Model weekday: 1 = Monday … 7 = Sunday; JS getDay(): 0 = Sunday … 6 = Saturday.
    const target = settings.backupWeekday % 7;
    let delta = (target - candidate.getDay() + 7) % 7;
    if (delta === 0 && candidate <= now) delta = 7;
    candidate.setDate(candidate.getDate() + delta);
    return candidate;
  }
  if (settings.backupFrequency === "monthly") {
    candidate.setDate(Math.min(settings.backupDayOfMonth, 28));
    if (candidate <= now) candidate.setMonth(candidate.getMonth() + 1);
    return candidate;
  }
  if (candidate <= now) candidate.setDate(candidate.getDate() + 1);
  return candidate;
}

/** Short German summary of the chosen automatic backup cadence. */
function scheduleSummary(settings: DemoRetentionSettings): string {
  if (!settings.automaticBackupsEnabled) {
    return "Automatische Backups sind deaktiviert.";
  }
  if (settings.backupFrequency === "daily") {
    return `Täglich um ${settings.backupTime} Uhr`;
  }
  if (settings.backupFrequency === "weekly") {
    const weekday = BACKUP_WEEKDAY_LABELS[settings.backupWeekday - 1];
    return `Jeden ${weekday ?? "Montag"} um ${settings.backupTime} Uhr`;
  }
  return `Am ${String(settings.backupDayOfMonth)}. jedes Monats um ${settings.backupTime} Uhr`;
}

/** Retention settings, manual backup and operational availability. */
export function AdministrationRetentionPanel({
  state,
  onChange,
}: AdministrationSectionProps) {
  const [days, setDays] = useState(state.retention.readingRetentionDays);
  const [automatic, setAutomatic] = useState(
    state.retention.automaticBackupsEnabled,
  );
  const [frequency, setFrequency] = useState<DemoBackupFrequency>(
    state.retention.backupFrequency,
  );
  const [time, setTime] = useState(state.retention.backupTime);
  const [weekday, setWeekday] = useState(state.retention.backupWeekday);
  const [dayOfMonth, setDayOfMonth] = useState(state.retention.backupDayOfMonth);
  const [feedback, setFeedback] = useState<DemoStatus | null>(null);

  const draft: DemoRetentionSettings = {
    ...state.retention,
    readingRetentionDays: days,
    automaticBackupsEnabled: automatic,
    backupFrequency: frequency,
    backupTime: time,
    backupWeekday: weekday,
    backupDayOfMonth: dayOfMonth,
  };
  const next = nextBackup(draft);
  const summary = scheduleSummary(draft);
  const scheduledDay =
    frequency === "weekly"
      ? { label: "Wochentag", value: String(weekday) }
      : frequency === "monthly"
        ? { label: "Tag im Monat", value: String(dayOfMonth) }
        : null;

  const saveRetention = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!Number.isFinite(days) || days < 1) {
      setFeedback({
        tone: "error",
        message: "Der Aufbewahrungszeitraum muss mindestens 1 Tag betragen.",
      });
      return;
    }
    if (automatic && !/^\d{2}:\d{2}$/.test(time)) {
      setFeedback({
        tone: "error",
        message: "Bitte wähle eine gültige Uhrzeit für das Backup.",
      });
      return;
    }
    onChange((current) => ({
      ...current,
      retention: {
        ...current.retention,
        readingRetentionDays: Math.round(days),
        automaticBackupsEnabled: automatic,
        backupFrequency: frequency,
        backupTime: time,
        backupWeekday: weekday,
        backupDayOfMonth: dayOfMonth,
        updatedAt: DEMO_ACTION_TIMESTAMP,
      },
    }));
    setFeedback({
      tone: "success",
      message: "Aufbewahrungs- und Backup-Einstellungen gespeichert.",
    });
  };

  const runBackup = () => {
    onChange((current) =>
      appendAuditEvent(
        {
          ...current,
          retention: {
            ...current.retention,
            lastBackupAt: DEMO_ACTION_TIMESTAMP,
            lastBackupBytes: 1_318_928_384,
          },
        },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Sicherung gestartet",
          target: "Instanz",
          outcome: "succeeded",
        },
      ),
    );
    setFeedback({
      tone: "success",
      message: "Backup wurde in der Demo ausgeführt.",
    });
  };

  const operationalValues: Record<
    (typeof OPERATIONAL_CATEGORIES)[number]["key"],
    string
  > = {
    alerts: `${String(state.alertRules.length)} konfiguriert`,
    alertEvents: "3 in den letzten 24 h",
    webhooks: `${String(state.webhooks.length)} konfiguriert`,
    importsExports: "2 aktive Aufträge",
    workers: "Bereit",
    storage: "Integrität geprüft",
    backups: state.retention.automaticBackupsEnabled ? summary : "Manuell",
    readiness: "Bereit",
  };

  return (
    <div className="flex flex-col gap-4">
      <ViewerPanel
        description="Wie lange Messwerte gespeichert und wie die Daten gesichert werden."
        title="Datenaufbewahrung & Backup"
      >
        <form className="flex flex-col gap-5" onSubmit={saveRetention}>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
            <div className="flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <FieldLabel htmlFor="admin-retention-days">
                  Aufbewahrungszeitraum der Messwerte
                </FieldLabel>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {days} Tage
                </span>
              </div>
              <div className="flex items-center gap-3">
                <Input
                  className="w-24 text-sm tabular-nums"
                  id="admin-retention-days"
                  max={3650}
                  min={1}
                  onChange={(event) => {
                    setDays(Number(event.target.value));
                  }}
                  type="number"
                  value={days}
                />
                <div className="flex flex-wrap gap-1.5">
                  {RETENTION_CHOICES.map((choice) => (
                    <Button
                      aria-pressed={days === choice.days}
                      className={
                        days === choice.days
                          ? "h-8 border-primary bg-primary/10 px-2.5 text-xs text-primary"
                          : "h-8 px-2.5 text-xs text-muted-foreground"
                      }
                      key={choice.days}
                      onClick={() => {
                        setDays(choice.days);
                      }}
                      type="button"
                      variant="outline"
                    >
                      {choice.label}
                    </Button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Ältere Messwerte werden nach Ablauf automatisch entfernt.
                Anlagenkonfiguration und Tarife bleiben erhalten.
              </p>
            </div>

            <div className="rounded-md border border-border bg-muted/20 px-4 py-3.5">
              <p className="text-xs font-medium text-muted-foreground">
                Zuletzt gesichert
              </p>
              <p className="mt-1.5 text-xl font-bold tracking-tight text-foreground tabular-nums">
                {state.retention.lastBackupAt ?? "Noch nicht"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {state.retention.lastBackupBytes === null
                  ? "Noch keine Sicherung vorhanden"
                  : `${formatDemoBytes(state.retention.lastBackupBytes)} gesamt · Automatische Sicherung`}
              </p>
              <div className="mt-3 flex items-center gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                <ShieldCheckIcon
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-success"
                />
                <span>Verschlüsselt gespeichert, nur lokal</span>
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <FieldLabel htmlFor="admin-automatic-backups">
                  Automatische Backups
                </FieldLabel>
                <p className="mt-0.5 text-xs text-muted-foreground">{summary}</p>
              </div>
              <Switch
                checked={automatic}
                id="admin-automatic-backups"
                onCheckedChange={(value) => {
                  setAutomatic(value);
                }}
              />
            </div>

            {automatic ? (
              <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]">
                <div className="flex flex-col gap-3">
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                      Häufigkeit
                    </p>
                    <SegmentedControl
                      ariaLabel="Häufigkeit der automatischen Backups"
                      onValueChange={setFrequency}
                      options={FREQUENCY_OPTIONS}
                      value={frequency}
                    />
                  </div>
                  <div className="flex flex-wrap items-end gap-3">
                    {scheduledDay ? (
                      <Field className="w-40">
                        <FieldLabel htmlFor="admin-backup-day-input">
                          {scheduledDay.label}
                        </FieldLabel>
                        {frequency === "weekly" ? (
                          <SelectInput
                            id="admin-backup-day-input"
                            onChange={(event) => {
                              setWeekday(Number(event.target.value));
                            }}
                            value={String(weekday)}
                          >
                            {BACKUP_WEEKDAY_LABELS.map((label, index) => (
                              <option key={label} value={String(index + 1)}>
                                {label}
                              </option>
                            ))}
                          </SelectInput>
                        ) : (
                          <SelectInput
                            id="admin-backup-day-input"
                            onChange={(event) => {
                              setDayOfMonth(Number(event.target.value));
                            }}
                            value={String(dayOfMonth)}
                          >
                            {MONTH_OPTIONS.map((day) => (
                              <option key={day} value={String(day)}>
                                {day}.
                              </option>
                            ))}
                          </SelectInput>
                        )}
                      </Field>
                    ) : null}
                    <Field className="w-32">
                      <FieldLabel htmlFor="admin-backup-time">Uhrzeit</FieldLabel>
                      <Input
                        id="admin-backup-time"
                        onChange={(event) => {
                          setTime(event.target.value);
                        }}
                        type="time"
                        value={time}
                      />
                    </Field>
                  </div>
                </div>

                {next ? (
                  <div className="flex h-fit flex-col gap-2 rounded-md border border-primary/25 bg-primary/5 px-4 py-3.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                      <CalendarClockIcon aria-hidden="true" className="size-3.5" />
                      Nächste Sicherung
                    </span>
                    <span className="text-sm font-semibold text-foreground">
                      {next.toLocaleDateString("de-DE", {
                        weekday: "long",
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                      })}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      um {time} Uhr · danach {BACKUP_FREQUENCY_LABELS[frequency].toLowerCase()}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <span className="text-xs text-muted-foreground">
              {state.retention.updatedAt
                ? `Zuletzt geändert: ${state.retention.updatedAt}`
                : "Noch nicht gespeichert"}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={runBackup} type="button" variant="outline">
                <PlayIcon aria-hidden="true" className="size-4" />
                Backup jetzt ausführen
              </Button>
              <Button type="submit">Einstellungen speichern</Button>
            </div>
          </div>
        </form>
      </ViewerPanel>

      {feedback ? (
        <p
          className={
            feedback.tone === "error"
              ? "inline-flex items-center gap-1.5 text-sm text-destructive"
              : "inline-flex items-center gap-1.5 text-sm text-success"
          }
          role="status"
        >
          <CircleCheckIcon aria-hidden="true" className="size-4 shrink-0" />
          {feedback.message}
        </p>
      ) : null}

      <ViewerPanel
        actions={
          <Badge variant="success">
            <DatabaseBackupIcon aria-hidden="true" className="size-3.5" />
            Betriebsbereit
          </Badge>
        }
        description="Verfügbarkeit der Betriebsfunktionen für Konto und Instanz."
        title="Betrieb"
      >
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {OPERATIONAL_CATEGORIES.map((category) => (
            <div
              className="rounded-md border border-border p-3"
              key={category.key}
            >
              <dt className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                {category.label}
              </dt>
              <dd className="mt-1 text-sm font-medium">
                {operationalValues[category.key]}
              </dd>
            </div>
          ))}
        </dl>
      </ViewerPanel>
    </div>
  );
}
