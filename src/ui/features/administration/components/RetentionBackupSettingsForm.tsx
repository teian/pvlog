import {
  useRunBackup,
  useSaveRetentionBackupSettings,
} from "@/features/administration/hooks/useAdministration";
import type { RetentionBackupSettings } from "@/features/administration/types/administration.types";
import {
  backupTimeValue,
  nextBackup,
  scheduleSummary,
  splitBackupTime,
} from "@/features/administration/utils/backupSchedule";
import {
  Button,
  Field,
  FieldLabel,
  Input,
  SegmentedControl,
  Switch,
} from "@/shared/components";
import {
  CalendarClockIcon,
  CircleCheckIcon,
  PlayIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";

const FREQUENCIES = ["daily", "weekly", "monthly"] as const;
const RETENTION_CHOICES = [90, 180, 365, 730] as const;
const MONTH_DAYS = Array.from({ length: 28 }, (_, index) => index + 1);

/**
 * Edits retention settings, a structured backup schedule, and starts an immediate backup.
 *
 * @param props - Persisted settings returned by the server.
 * @param props.initial - Initial retention and backup settings.
 * @returns Retention and backup settings form.
 */
export function RetentionBackupSettingsForm({
  initial,
}: {
  initial: RetentionBackupSettings;
}) {
  const { i18n, t } = useTranslation();
  const save = useSaveRetentionBackupSettings();
  const backup = useRunBackup();
  const [days, setDays] = useState(initial.readingRetentionDays);
  const [automatic, setAutomatic] = useState(initial.automaticBackupsEnabled);
  const [frequency, setFrequency] = useState(initial.backupFrequency);
  const [time, setTime] = useState(initial.backupTime);
  const [weekday, setWeekday] = useState(initial.backupWeekday);
  const [dayOfMonth, setDayOfMonth] = useState(initial.backupDayOfMonth);
  const draft: RetentionBackupSettings = {
    ...initial,
    readingRetentionDays: days,
    automaticBackupsEnabled: automatic,
    backupFrequency: frequency,
    backupTime: time,
    backupWeekday: weekday,
    backupDayOfMonth: dayOfMonth,
  };
  const next = nextBackup(draft, new Date());
  const locale = i18n.language === "de" ? "de-DE" : "en-US";
  const summary = scheduleSummary(draft, t);
  const lastBackupLabel =
    initial.lastBackupAtEpochMillis === null
      ? t("administration.retention.neverBackedUp")
      : new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(initial.lastBackupAtEpochMillis);
  const lastBackupBytes =
    initial.lastBackupBytes === null
      ? null
      : formatBytes(initial.lastBackupBytes, locale);

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate({
      ...draft,
      readingRetentionDays: Math.round(days),
      backupTime: backupTimeValue(...splitBackupTime(time)),
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <form className="flex flex-col gap-5" onSubmit={submit}>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <FieldLabel htmlFor="retention-days">
                {t("administration.retention.days")}
              </FieldLabel>
              <span className="text-xs text-muted-foreground tabular-nums">
                {t("administration.retention.daysCount", { count: days })}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                className="w-24 text-sm tabular-nums"
                id="retention-days"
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
                    aria-pressed={days === choice}
                    className={
                      days === choice
                        ? "h-8 border-primary bg-primary/10 px-2.5 text-xs text-primary"
                        : "h-8 px-2.5 text-xs text-muted-foreground"
                    }
                    key={choice}
                    onClick={() => {
                      setDays(choice);
                    }}
                    type="button"
                    variant="outline"
                  >
                    {t(`administration.retention.dayChoices.${String(choice)}`)}
                  </Button>
                ))}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("administration.retention.daysHint")}
            </p>
          </div>

          <div className="rounded-md border border-border bg-muted/20 px-4 py-3.5">
            <p className="text-xs font-medium text-muted-foreground">
              {t("administration.retention.lastBackup")}
            </p>
            <p className="mt-1.5 text-xl font-bold tracking-tight text-foreground tabular-nums">
              {lastBackupLabel}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {lastBackupBytes === null
                ? t("administration.retention.noBackup")
                : t("administration.retention.backupSize", {
                    size: lastBackupBytes,
                  })}
            </p>
            <div className="mt-3 flex items-center gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
              <ShieldCheckIcon
                aria-hidden="true"
                className="size-3.5 shrink-0 text-success"
              />
              <span>{t("administration.retention.localOnly")}</span>
            </div>
          </div>
        </div>

        <div className="border-t border-border pt-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <FieldLabel htmlFor="automatic-backups">
                {t("administration.retention.automatic")}
              </FieldLabel>
              <p className="mt-0.5 text-xs text-muted-foreground">{summary}</p>
            </div>
            <Switch
              checked={automatic}
              id="automatic-backups"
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
                    {t("administration.retention.frequency")}
                  </p>
                  <SegmentedControl
                    ariaLabel={t("administration.retention.frequencyLabel")}
                    onValueChange={setFrequency}
                    options={FREQUENCIES.map((value) => ({
                      value,
                      label: t(`administration.retention.frequencies.${value}`),
                    }))}
                    value={frequency}
                  />
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  {frequency === "weekly" ? (
                    <Field className="w-40">
                      <FieldLabel htmlFor="backup-weekday">
                        {t("administration.retention.weekday")}
                      </FieldLabel>
                      <select
                        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                        id="backup-weekday"
                        onChange={(event) => {
                          setWeekday(Number(event.target.value));
                        }}
                        value={weekday}
                      >
                        {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                          <option key={day} value={day}>
                            {t(
                              `administration.retention.weekdays.${String(day)}`,
                            )}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : null}
                  {frequency === "monthly" ? (
                    <Field className="w-40">
                      <FieldLabel htmlFor="backup-day">
                        {t("administration.retention.dayOfMonth")}
                      </FieldLabel>
                      <select
                        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                        id="backup-day"
                        onChange={(event) => {
                          setDayOfMonth(Number(event.target.value));
                        }}
                        value={dayOfMonth}
                      >
                        {MONTH_DAYS.map((day) => (
                          <option key={day} value={day}>
                            {day}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : null}
                  <Field className="w-32">
                    <FieldLabel htmlFor="backup-time">
                      {t("administration.retention.time")}
                    </FieldLabel>
                    <Input
                      id="backup-time"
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
                    <CalendarClockIcon
                      aria-hidden="true"
                      className="size-3.5"
                    />
                    {t("administration.retention.nextBackup")}
                  </span>
                  <span className="text-sm font-semibold text-foreground">
                    {new Intl.DateTimeFormat(locale, {
                      weekday: "long",
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                    }).format(next)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("administration.retention.nextBackupDetail", {
                      time,
                      frequency: t(
                        `administration.retention.frequencies.${frequency}`,
                      ).toLowerCase(),
                    })}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <span className="text-xs text-muted-foreground">
            {initial.updatedAtEpochMillis === null
              ? t("administration.retention.neverSaved")
              : t("administration.retention.lastChanged", {
                  date: new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(initial.updatedAtEpochMillis),
                })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={backup.isPending}
              onClick={() => {
                backup.mutate();
              }}
              type="button"
              variant="outline"
            >
              <PlayIcon aria-hidden="true" className="size-4" />
              {t("administration.retention.runBackup")}
            </Button>
            <Button disabled={save.isPending} type="submit">
              {t("administration.save")}
            </Button>
          </div>
        </div>
      </form>

      {save.isSuccess || backup.isSuccess || save.isError || backup.isError ? (
        <p
          className={
            save.isError || backup.isError
              ? "inline-flex items-center gap-1.5 text-sm text-destructive"
              : "inline-flex items-center gap-1.5 text-sm text-success"
          }
          role="status"
        >
          <CircleCheckIcon aria-hidden="true" className="size-4 shrink-0" />
          {save.isError || backup.isError
            ? t("administration.retention.saveError")
            : save.isSuccess
              ? t("administration.retention.saved")
              : t("administration.retention.backupStarted")}
        </p>
      ) : null}
    </div>
  );
}

function formatBytes(bytes: number, locale: string): string {
  if (bytes >= 1_000_000_000)
    return `${(bytes / 1_000_000_000).toLocaleString(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} GB`;
  if (bytes >= 1_000_000)
    return `${(bytes / 1_000_000).toLocaleString(locale, {
      maximumFractionDigits: 1,
    })} MB`;
  return `${bytes.toLocaleString(locale)} B`;
}
