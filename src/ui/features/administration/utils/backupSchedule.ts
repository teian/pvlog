import type { RetentionBackupSettings } from "@/features/administration/types/administration.types";
import type { TFunction } from "i18next";

/**
 * Reads a time of day, falling back to 02:00 for missing parts.
 *
 * @param value - Time as `HH:MM`.
 * @returns Hours and minutes.
 */
export function splitBackupTime(value: string): [number, number] {
  const [hours, minutes] = value.split(":").map(Number);
  return [
    Number.isFinite(hours) ? (hours ?? 2) : 2,
    Number.isFinite(minutes) ? (minutes ?? 0) : 0,
  ];
}

/**
 * Writes a time of day the way the API expects it.
 *
 * @param hours - Hours from 0 to 23.
 * @param minutes - Minutes from 0 to 59.
 * @returns Time as `HH:MM`.
 */
export function backupTimeValue(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Determines when the next automatic backup is due.
 *
 * @param settings - Backup schedule.
 * @param now - Current time.
 * @returns The next due time, or null when automatic backups are off.
 */
export function nextBackup(
  settings: RetentionBackupSettings,
  now: Date,
): Date | null {
  if (!settings.automaticBackupsEnabled) return null;
  const [hours, minutes] = splitBackupTime(settings.backupTime);
  const candidate = new Date(now);
  candidate.setHours(hours, minutes, 0, 0);
  if (settings.backupFrequency === "weekly") {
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

/**
 * Describes a backup schedule in one sentence.
 *
 * @param settings - Backup schedule.
 * @param t - Translation function of the active language.
 * @returns For example "Daily at 02:00".
 */
export function scheduleSummary(
  settings: RetentionBackupSettings,
  t: TFunction,
): string {
  if (!settings.automaticBackupsEnabled)
    return t("administration.retention.summaryDisabled");
  if (settings.backupFrequency === "weekly")
    return t("administration.retention.summaryWeekly", {
      weekday: t(
        `administration.retention.weekdays.${String(settings.backupWeekday)}`,
      ),
      time: settings.backupTime,
    });
  if (settings.backupFrequency === "monthly")
    return t("administration.retention.summaryMonthly", {
      day: settings.backupDayOfMonth,
      time: settings.backupTime,
    });
  return t("administration.retention.summaryDaily", {
    time: settings.backupTime,
  });
}
