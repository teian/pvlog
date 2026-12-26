/** Administration navigation, sample data and shared helpers for the demo. */

/** Supported sections of the demo administration area. */
export type AdministrationSection =
  | "users"
  | "data-sources"
  | "alert-rules"
  | "notifications"
  | "retention-backup"
  | "system-logs";

/** Navigation metadata for one administration section. */
export interface AdministrationSectionDefinition {
  key: AdministrationSection;
  label: string;
  description: string;
}

/** Ordered administration sections matching the production navigation. */
export const ADMINISTRATION_SECTIONS: AdministrationSectionDefinition[] = [
  {
    key: "users",
    label: "Benutzer & Rollen",
    description: "Wer auf pvlog zugreifen kann und welche Rechte bestehen.",
  },
  {
    key: "data-sources",
    label: "Datenquellen",
    description: "Wetterdatenquelle und Anmelde-Connectoren der Instanz.",
  },
  {
    key: "alert-rules",
    label: "Alarmregeln",
    description: "Bedingungen, die einen Anlagenalarm auslösen.",
  },
  {
    key: "notifications",
    label: "Benachrichtigungen",
    description: "E-Mail-Versand und Webhook-Ziele für Alarme.",
  },
  {
    key: "retention-backup",
    label: "Aufbewahrung & Backup",
    description: "Speicherdauer, Sicherungen und Betriebsstatus.",
  },
  {
    key: "system-logs",
    label: "Systemprotokolle",
    description: "Konfigurationsänderungen und Systemereignisse.",
  },
];

/** Timestamp shown for changes made inside the interactive demo. */
export const DEMO_ACTION_TIMESTAMP = "19.12.2026, 16:05";

/** Feedback state for a local demo action. */
export interface DemoStatus {
  tone: "success" | "error";
  message: string;
}

/** Human-readable labels for every delegable permission. */
export const PERMISSION_LABELS = {
  instance_read: "Instanz lesen",
  instance_manage: "Instanz verwalten",
  account_read: "Konto lesen",
  account_manage: "Konto verwalten",
  membership_manage: "Mitgliedschaften verwalten",
  role_manage: "Rollen verwalten",
  system_read: "Anlagen lesen",
  system_manage: "Anlagen verwalten",
  telemetry_read: "Telemetrie lesen",
  telemetry_write: "Telemetrie schreiben",
  credential_manage: "API-Schlüssel verwalten",
  integration_manage: "Integrationen verwalten",
  audit_read: "Audit-Protokoll lesen",
} as const;

/** One permission key from the RBAC catalog. */
export type DemoPermission = keyof typeof PERMISSION_LABELS;

/** Permission checkbox options in catalog order. */
export const PERMISSION_OPTIONS: readonly {
  key: DemoPermission;
  label: string;
}[] = (Object.keys(PERMISSION_LABELS) as DemoPermission[]).map((key) => ({
  key,
  label: PERMISSION_LABELS[key],
}));

/** Status labels of a local user. */
export const USER_STATUS_LABELS = {
  invited: "Eingeladen",
  active: "Aktiv",
  disabled: "Deaktiviert",
  deleted: "Gelöscht",
} as const;

/** Lifecycle status of a local user. */
export type DemoUserStatus = keyof typeof USER_STATUS_LABELS;

/** Kind of a role in the catalog. */
export type DemoRoleKind = "built_in" | "custom";

/** Role visible in the administration area. */
export interface DemoRole {
  id: string;
  name: string;
  kind: DemoRoleKind;
  permissions: DemoPermission[];
}

/** User row of the administration directory. */
export interface DemoAdminUser {
  id: string;
  displayName: string;
  email: string;
  roleId: string;
  status: DemoUserStatus;
  createdAt: string;
  lastActivity: string;
}

/** Protocol of an external login connector. */
export const CONNECTOR_PROTOCOL_LABELS = {
  oidc: "OpenID Connect",
  oauth2: "OAuth 2.0",
} as const;

/** Supported protocol identifier of an external login connector. */
export type DemoConnectorProtocol = keyof typeof CONNECTOR_PROTOCOL_LABELS;

/** Preset that populated a generic connector configuration. */
export type DemoConnectorPreset =
  | "Google"
  | "GitHub"
  | "Facebook"
  | "X"
  | "Generisch";

/** Non-secret metadata of an external login connector. */
export interface DemoConnector {
  id: string;
  displayName: string;
  protocol: DemoConnectorProtocol;
  preset: DemoConnectorPreset;
  enabled: boolean;
  authorizationEndpoint: string;
  scopes: string[];
}

/** Description of each supported alert rule kind. */
export const ALERT_RULE_KIND_DESCRIPTIONS = {
  idle: "Auslösen, wenn die Anlage inaktiv bleibt.",
  generation_below:
    "Auslösen, wenn die Erzeugung unter den konfigurierten Schwellenwert fällt.",
  consumption_above:
    "Auslösen, wenn der Verbrauch den konfigurierten Schwellenwert überschreitet.",
  net_power_above:
    "Auslösen, wenn die Netzleistung den konfigurierten Schwellenwert überschreitet.",
  standby_cost_above:
    "Auslösen, wenn die Bereitschaftskosten den Schwellenwert überschreiten.",
  performance_below:
    "Auslösen, wenn die Leistung unter den konfigurierten Schwellenwert fällt.",
  battery_below:
    "Auslösen, wenn der Batteriestand unter den Schwellenwert fällt.",
  extended_below:
    "Nach einem längeren Zeitraum unter dem Schwellenwert auslösen.",
  extended_above:
    "Nach einem längeren Zeitraum über dem Schwellenwert auslösen.",
} as const;

/** Kind of an alert rule. */
export type DemoAlertRuleKind = keyof typeof ALERT_RULE_KIND_DESCRIPTIONS;

/** Account alert rule with display-friendly threshold. */
export interface DemoAlertRule {
  id: string;
  name: string;
  kind: DemoAlertRuleKind;
  threshold: string;
  systemName: string;
  timezone: string;
  enabled: boolean;
}

/** Delivery state of a webhook notification target. */
export const WEBHOOK_STATE_LABELS = {
  pending_verification: "Bestätigung ausstehend",
  active: "Aktiv",
  disabled: "Deaktiviert",
} as const;

/** State of a webhook notification target. */
export type DemoWebhookState = keyof typeof WEBHOOK_STATE_LABELS;

/** Webhook notification target. */
export interface DemoWebhook {
  id: string;
  endpoint: string;
  events: string[];
  state: DemoWebhookState;
}

/** Provider-neutral weather feed settings. */
export interface DemoWeatherFeedSettings {
  enabled: boolean;
  endpoint: string;
  credentialSecretRef: string;
  updatedAt: string;
}

/** Supported SMTP transport encryption modes. */
export const EMAIL_ENCRYPTION_LABELS = {
  starttls: "STARTTLS",
  tls: "TLS",
  none: "Keine",
} as const;

/** SMTP transport encryption. */
export type DemoEmailEncryption = keyof typeof EMAIL_ENCRYPTION_LABELS;

/** Outgoing email settings without credential material. */
export interface DemoEmailSettings {
  enabled: boolean;
  recipient: string;
  host: string;
  port: number;
  username: string;
  credentialSecretRef: string;
  encryption: DemoEmailEncryption;
  updatedAt: string;
}

/** Selectable cadence of automatic demo backups. */
export type DemoBackupFrequency = "daily" | "weekly" | "monthly";

/** Retention and backup settings of the demo instance. */
export interface DemoRetentionSettings {
  readingRetentionDays: number;
  automaticBackupsEnabled: boolean;
  backupFrequency: DemoBackupFrequency;
  backupTime: string;
  backupWeekday: number;
  backupDayOfMonth: number;
  lastBackupAt: string | null;
  lastBackupBytes: number | null;
  updatedAt: string;
}

/** Actors recorded in the audit trail. */
export const AUDIT_ACTOR_LABELS = {
  anonymous: "Anonym",
  user: "Benutzer",
  api_credential: "API-Schlüssel",
  system: "System",
  worker: "Hintergrunddienst",
} as const;

/** Audit trail actor type. */
export type DemoAuditActorType = keyof typeof AUDIT_ACTOR_LABELS;

/** Result of an audited action. */
export const AUDIT_OUTCOME_LABELS = {
  succeeded: "Erfolgreich",
  denied: "Abgelehnt",
  failed: "Fehlgeschlagen",
} as const;

/** Audit trail outcome. */
export type DemoAuditOutcome = keyof typeof AUDIT_OUTCOME_LABELS;

/** One audit trail entry. */
export interface DemoAuditEvent {
  id: string;
  timestamp: string;
  actorType: DemoAuditActorType;
  actorName: string;
  action: string;
  target: string;
  outcome: DemoAuditOutcome;
}

/** Complete in-memory administration state of the demo. */
export interface DemoAdministrationState {
  users: DemoAdminUser[];
  roles: DemoRole[];
  connectors: DemoConnector[];
  alertRules: DemoAlertRule[];
  webhooks: DemoWebhook[];
  weatherFeed: DemoWeatherFeedSettings;
  email: DemoEmailSettings;
  retention: DemoRetentionSettings;
  auditEvents: DemoAuditEvent[];
}

/** State updater accepted by administration sections. */
export type DemoAdministrationUpdater = (
  current: DemoAdministrationState,
) => DemoAdministrationState;

/** Shared props of every administration section panel. */
export interface AdministrationSectionProps {
  state: DemoAdministrationState;
  onChange: (updater: DemoAdministrationUpdater) => void;
}

const ALL_PERMISSIONS: DemoPermission[] = PERMISSION_OPTIONS.map(
  (permission) => permission.key,
);

const DEMO_ROLES: DemoRole[] = [
  {
    id: "role-instance-admin",
    name: "Instanzadministrator",
    kind: "built_in",
    permissions: [...ALL_PERMISSIONS],
  },
  {
    id: "role-owner",
    name: "Eigentümer",
    kind: "built_in",
    permissions: [
      "account_read",
      "account_manage",
      "membership_manage",
      "role_manage",
      "system_read",
      "system_manage",
      "telemetry_read",
      "telemetry_write",
      "credential_manage",
      "integration_manage",
      "audit_read",
    ],
  },
  {
    id: "role-admin",
    name: "Administrator",
    kind: "built_in",
    permissions: [
      "account_read",
      "account_manage",
      "membership_manage",
      "role_manage",
      "system_read",
      "system_manage",
      "telemetry_read",
      "telemetry_write",
      "credential_manage",
      "integration_manage",
      "audit_read",
    ],
  },
  {
    id: "role-manager",
    name: "Manager",
    kind: "built_in",
    permissions: [
      "system_read",
      "system_manage",
      "telemetry_read",
      "credential_manage",
      "integration_manage",
    ],
  },
  {
    id: "role-contributor",
    name: "Mitwirkender",
    kind: "built_in",
    permissions: ["system_read", "system_manage", "telemetry_read"],
  },
  {
    id: "role-viewer",
    name: "Betrachter",
    kind: "built_in",
    permissions: ["system_read", "telemetry_read"],
  },
  {
    id: "role-auditor",
    name: "Prüfer",
    kind: "built_in",
    permissions: ["account_read", "system_read", "audit_read"],
  },
  {
    id: "role-analyst",
    name: "Datenanalyst",
    kind: "custom",
    permissions: ["telemetry_read", "audit_read"],
  },
];

const DEMO_USERS: DemoAdminUser[] = [
  {
    id: "user-dev",
    displayName: "PVLog Developer",
    email: "dev@pvlog.local",
    roleId: "role-instance-admin",
    status: "active",
    createdAt: "15.11.2026",
    lastActivity: "Heute, 16:05",
  },
  {
    id: "user-demo",
    displayName: "Demo",
    email: "demo@pvlog.local",
    roleId: "role-owner",
    status: "active",
    createdAt: "15.11.2026",
    lastActivity: "Heute, 15:40",
  },
  {
    id: "user-anna",
    displayName: "Anna Weber",
    email: "anna.weber@example.test",
    roleId: "role-manager",
    status: "invited",
    createdAt: "17.12.2026",
    lastActivity: "Einladung versendet",
  },
  {
    id: "user-markus",
    displayName: "Markus Klein",
    email: "markus.klein@example.test",
    roleId: "role-viewer",
    status: "disabled",
    createdAt: "02.11.2026",
    lastActivity: "Deaktiviert am 02.12.2026",
  },
  {
    id: "user-lea",
    displayName: "Lea Sommer",
    email: "lea.sommer@example.test",
    roleId: "role-analyst",
    status: "active",
    createdAt: "10.12.2026",
    lastActivity: "Heute, 14:20",
  },
];

const DEMO_CONNECTORS: DemoConnector[] = [
  {
    id: "connector-google",
    displayName: "Google Workspace",
    protocol: "oidc",
    preset: "Google",
    enabled: true,
    authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    scopes: ["openid", "email", "profile"],
  },
  {
    id: "connector-github",
    displayName: "GitHub",
    protocol: "oauth2",
    preset: "GitHub",
    enabled: true,
    authorizationEndpoint: "https://github.com/login/oauth/authorize",
    scopes: ["read:user", "user:email"],
  },
  {
    id: "connector-facebook",
    displayName: "Facebook",
    protocol: "oauth2",
    preset: "Facebook",
    enabled: false,
    authorizationEndpoint: "https://www.facebook.com/v19.0/dialog/oauth",
    scopes: ["email", "public_profile"],
  },
  {
    id: "connector-x",
    displayName: "X",
    protocol: "oauth2",
    preset: "X",
    enabled: false,
    authorizationEndpoint: "https://x.com/i/oauth2/authorize",
    scopes: ["users.read"],
  },
];

const DEMO_ALERT_RULES: DemoAlertRule[] = [
  {
    id: "rule-idle",
    name: "Keine Erzeugung",
    kind: "idle",
    threshold: "30 Minuten",
    systemName: "PV Gehann",
    timezone: "Europe/Berlin",
    enabled: true,
  },
  {
    id: "rule-generation",
    name: "Erzeugung unter Schwelle",
    kind: "generation_below",
    threshold: "< 0,5 kW",
    systemName: "PV Gehann",
    timezone: "Europe/Berlin",
    enabled: true,
  },
  {
    id: "rule-performance",
    name: "Prognose verfehlt",
    kind: "performance_below",
    threshold: "< 70 %",
    systemName: "PV Gehann",
    timezone: "Europe/Berlin",
    enabled: true,
  },
  {
    id: "rule-battery",
    name: "Batterie niedrig",
    kind: "battery_below",
    threshold: "< 20 %",
    systemName: "Demo Live",
    timezone: "Europe/Berlin",
    enabled: false,
  },
  {
    id: "rule-grid",
    name: "Netzbezug hoch",
    kind: "net_power_above",
    threshold: "> 5,0 kW",
    systemName: "Demo Live",
    timezone: "Europe/Berlin",
    enabled: false,
  },
];

const DEMO_WEBHOOKS: DemoWebhook[] = [
  {
    id: "webhook-ops",
    endpoint: "https://ops.example.test/pvlog",
    events: ["alert_opened", "alert_resolved"],
    state: "active",
  },
  {
    id: "webhook-chat",
    endpoint: "https://hooks.chat.example.test/services/T8H2/B42/xyz",
    events: ["alert_opened", "alert_resolved", "system_offline"],
    state: "pending_verification",
  },
  {
    id: "webhook-legacy",
    endpoint: "https://legacy.example.test/hooks/pvlog",
    events: ["alert_opened"],
    state: "disabled",
  },
];

const DEMO_WEATHER_FEED: DemoWeatherFeedSettings = {
  enabled: true,
  endpoint: "https://weather.example.test/v1/forecast",
  credentialSecretRef: "secret://weather/primary",
  updatedAt: "18.12.2026, 09:15",
};

const DEMO_EMAIL: DemoEmailSettings = {
  enabled: true,
  recipient: "alerts@pvlog.example",
  host: "smtp.pvlog.example",
  port: 587,
  username: "alerts@pvlog.example",
  credentialSecretRef: "secret://smtp/alerts",
  encryption: "starttls",
  updatedAt: "15.12.2026, 11:30",
};

const DEMO_RETENTION: DemoRetentionSettings = {
  readingRetentionDays: 365,
  automaticBackupsEnabled: true,
  backupFrequency: "daily",
  backupTime: "02:00",
  backupWeekday: 1,
  backupDayOfMonth: 1,
  lastBackupAt: "Heute, 02:00",
  lastBackupBytes: 1_284_833_280,
  updatedAt: "10.12.2026, 08:00",
};

const DEMO_AUDIT_EVENTS: DemoAuditEvent[] = [
  {
    id: "audit-1",
    timestamp: "19.12.2026, 16:05",
    actorType: "user",
    actorName: "PVLog Developer",
    action: "Benutzer anzeigen",
    target: "Instanz",
    outcome: "succeeded",
  },
  {
    id: "audit-2",
    timestamp: "19.12.2026, 15:58",
    actorType: "worker",
    actorName: "Forecast-Worker",
    action: "Prognose berechnet",
    target: "Anlage PV Gehann",
    outcome: "succeeded",
  },
  {
    id: "audit-3",
    timestamp: "19.12.2026, 15:42",
    actorType: "user",
    actorName: "Demo",
    action: "API-Schlüssel erstellt",
    target: "API-Schlüssel smalog · PV Gehann",
    outcome: "succeeded",
  },
  {
    id: "audit-4",
    timestamp: "19.12.2026, 14:20",
    actorType: "user",
    actorName: "Lea Sommer",
    action: "Audit-Protokoll gelesen",
    target: "Konto",
    outcome: "succeeded",
  },
  {
    id: "audit-5",
    timestamp: "19.12.2026, 13:05",
    actorType: "user",
    actorName: "PVLog Developer",
    action: "Alarmregel aktualisiert",
    target: "Alarmregel Prognose verfehlt",
    outcome: "succeeded",
  },
  {
    id: "audit-6",
    timestamp: "19.12.2026, 11:47",
    actorType: "api_credential",
    actorName: "smalog · PV Gehann",
    action: "Messwerte geschrieben",
    target: "Anlage PV Gehann",
    outcome: "succeeded",
  },
  {
    id: "audit-7",
    timestamp: "19.12.2026, 10:12",
    actorType: "anonymous",
    actorName: "Unbekannt",
    action: "Anmeldung fehlgeschlagen",
    target: "Konto",
    outcome: "failed",
  },
  {
    id: "audit-8",
    timestamp: "18.12.2026, 22:30",
    actorType: "user",
    actorName: "Markus Klein",
    action: "Auf Anlage zugegriffen",
    target: "Anlage PV Gehann",
    outcome: "denied",
  },
  {
    id: "audit-9",
    timestamp: "18.12.2026, 09:15",
    actorType: "user",
    actorName: "PVLog Developer",
    action: "Wettereinstellungen gespeichert",
    target: "Instanz",
    outcome: "succeeded",
  },
];

let generatedId = 0;

/** Generates a unique demo identifier for a newly created item. @param prefix - Readable identifier prefix. @returns A unique identifier. */
export function nextDemoId(prefix: string): string {
  generatedId += 1;
  return `${prefix}-${String(generatedId)}`;
}

/** Creates a fresh copy of the deterministic demo administration state. @returns Independent initial state. */
export function createInitialAdministration(): DemoAdministrationState {
  return {
    users: DEMO_USERS.map((user) => ({ ...user })),
    roles: DEMO_ROLES.map((role) => ({
      ...role,
      permissions: [...role.permissions],
    })),
    connectors: DEMO_CONNECTORS.map((connector) => ({
      ...connector,
      scopes: [...connector.scopes],
    })),
    alertRules: DEMO_ALERT_RULES.map((rule) => ({ ...rule })),
    webhooks: DEMO_WEBHOOKS.map((webhook) => ({
      ...webhook,
      events: [...webhook.events],
    })),
    weatherFeed: { ...DEMO_WEATHER_FEED },
    email: { ...DEMO_EMAIL },
    retention: { ...DEMO_RETENTION },
    auditEvents: DEMO_AUDIT_EVENTS.map((event) => ({ ...event })),
  };
}

/** Prepends an audit event to the demo audit trail. @param state - Current state. @param event - Audited action details. @returns State with the new audit entry. */
export function appendAuditEvent(
  state: DemoAdministrationState,
  event: Omit<DemoAuditEvent, "id" | "timestamp">,
): DemoAdministrationState {
  return {
    ...state,
    auditEvents: [
      { id: nextDemoId("audit"), timestamp: DEMO_ACTION_TIMESTAMP, ...event },
      ...state.auditEvents,
    ],
  };
}

/** Formats a permission count for German UI copy. @param count - Number of permissions. @returns Singular or plural label. */
export function permissionCountLabel(count: number): string {
  return count === 1 ? "1 Berechtigung" : `${String(count)} Berechtigungen`;
}

/** Formats a connector scope count for German UI copy. @param count - Number of configured scopes. @returns Singular or plural label. */
export function scopeCountLabel(count: number): string {
  return count === 1
    ? "1 konfigurierte Berechtigung"
    : `${String(count)} konfigurierte Berechtigungen`;
}

/** Formats a subscribed event count for German UI copy. @param count - Number of subscribed events. @returns Singular or plural label. */
export function eventCountLabel(count: number): string {
  return count === 1
    ? "1 abonniertes Ereignis"
    : `${String(count)} abonnierte Ereignisse`;
}

/** German labels for the weekly backup weekday selector, indexed 1-7. */
export const BACKUP_WEEKDAY_LABELS = [
  "Montag",
  "Dienstag",
  "Mittwoch",
  "Donnerstag",
  "Freitag",
  "Samstag",
  "Sonntag",
] as const;

/** Selectable cadence labels for automatic backups. */
export const BACKUP_FREQUENCY_LABELS: Record<DemoBackupFrequency, string> = {
  daily: "Täglich",
  weekly: "Wöchentlich",
  monthly: "Monatlich",
};

/** Formats a byte count using German number formatting. @param bytes - Size in bytes. @returns Localized transfer size. */
export function formatDemoBytes(bytes: number): string {
  if (bytes >= 1_000_000_000) {
    return `${(bytes / 1_000_000_000).toLocaleString("de-DE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} GB`;
  }
  if (bytes >= 1_000_000) {
    return `${(bytes / 1_000_000).toLocaleString("de-DE", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} MB`;
  }
  return `${bytes.toLocaleString("de-DE")} B`;
}

/** Generates a one-time activation token for an invited demo user. @returns A non-secret demo token string. */
export function generateDemoInviteToken(): string {
  return `pvlog_invite_${Math.random().toString(36).slice(2, 10)}`;
}
