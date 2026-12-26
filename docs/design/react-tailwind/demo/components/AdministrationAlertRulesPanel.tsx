import {
  Badge,
  Field,
  FieldLabel,
  Input,
  Switch,
} from "@/shared/components";
import { BellRingIcon } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import {
  ALERT_RULE_KIND_DESCRIPTIONS,
  appendAuditEvent,
  nextDemoId,
  type AdministrationSectionProps,
  type DemoAlertRule,
  type DemoAlertRuleKind,
  type DemoStatus,
} from "../administration";
import { SelectInput } from "../../components/SelectInput";
import { ViewerPanel } from "../../components/ViewerPanel";

const RULE_KINDS = Object.keys(
  ALERT_RULE_KIND_DESCRIPTIONS,
) as DemoAlertRuleKind[];

/** Account alert rules with toggles and a create form. */
export function AdministrationAlertRulesPanel({
  state,
  onChange,
}: AdministrationSectionProps) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<DemoAlertRuleKind>("generation_below");
  const [threshold, setThreshold] = useState("");
  const [feedback, setFeedback] = useState<DemoStatus | null>(null);

  const toggleRule = (rule: DemoAlertRule) => {
    onChange((current) =>
      appendAuditEvent(
        {
          ...current,
          alertRules: current.alertRules.map((item) =>
            item.id === rule.id ? { ...item, enabled: !item.enabled } : item,
          ),
        },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Alarmregel aktualisiert",
          target: `Alarmregel ${rule.name}`,
          outcome: "succeeded",
        },
      ),
    );
  };

  const createRule = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ruleName = name.trim();
    const limit = threshold.trim();
    if (!ruleName || !limit) {
      setFeedback({
        tone: "error",
        message: "Name und Schwellenwert sind erforderlich.",
      });
      return;
    }
    const rule: DemoAlertRule = {
      id: nextDemoId("rule"),
      name: ruleName,
      kind,
      threshold: limit,
      systemName: "PV Gehann",
      timezone: "Europe/Berlin",
      enabled: true,
    };
    onChange((current) =>
      appendAuditEvent(
        { ...current, alertRules: [...current.alertRules, rule] },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Alarmregel erstellt",
          target: `Alarmregel ${ruleName}`,
          outcome: "succeeded",
        },
      ),
    );
    setName("");
    setThreshold("");
    setFeedback({
      tone: "success",
      message: `Alarmregel „${ruleName}“ wurde erstellt.`,
    });
  };

  const activeCount = state.alertRules.filter((rule) => rule.enabled).length;

  return (
    <div className="flex flex-col gap-4">
      <ViewerPanel
        actions={
          <Badge variant="secondary">
            {activeCount} von {state.alertRules.length} aktiv
          </Badge>
        }
        description="Bedingungen, die einen Anlagenalarm auslösen."
        flush
        title="Alarmregeln & Schwellenwerte"
      >
        {state.alertRules.length === 0 ? (
          <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">
            Für dieses Konto sind keine Alarmregeln konfiguriert.
          </p>
        ) : (
          <ul aria-label="Alarmregeln" className="divide-y divide-border">
            {state.alertRules.map((rule) => (
              <li
                className="flex flex-wrap items-center gap-4 px-4 py-4 sm:px-5"
                key={rule.id}
              >
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
                >
                  <BellRingIcon className="size-4" />
                </span>
                <label className="min-w-0 flex-1" htmlFor={`admin-rule-${rule.id}`}>
                  <span className="block text-sm font-semibold">{rule.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {ALERT_RULE_KIND_DESCRIPTIONS[rule.kind]}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    Anlage {rule.systemName} · Schwellenwert {rule.threshold} ·{" "}
                    {rule.timezone}
                  </span>
                </label>
                <Switch
                  aria-label={rule.name}
                  checked={rule.enabled}
                  id={`admin-rule-${rule.id}`}
                  onCheckedChange={() => {
                    toggleRule(rule);
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </ViewerPanel>

      <ViewerPanel
        description="Lege eine neue Alarmregel für die Anlage PV Gehann an."
        title="Alarmregel hinzufügen"
      >
        <form className="grid gap-4 md:grid-cols-3" onSubmit={createRule}>
          <Field>
            <FieldLabel htmlFor="admin-rule-name">Name</FieldLabel>
            <Input
              id="admin-rule-name"
              onChange={(event) => {
                setName(event.target.value);
              }}
              placeholder="z. B. Batterie kritisch"
              required
              value={name}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-rule-kind">Art</FieldLabel>
            <SelectInput
              id="admin-rule-kind"
              onChange={(event) => {
                setKind(event.target.value as DemoAlertRuleKind);
              }}
              value={kind}
            >
              {RULE_KINDS.map((ruleKind) => (
                <option key={ruleKind} value={ruleKind}>
                  {ALERT_RULE_KIND_DESCRIPTIONS[ruleKind]}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-rule-threshold">Schwellenwert</FieldLabel>
            <Input
              id="admin-rule-threshold"
              onChange={(event) => {
                setThreshold(event.target.value);
              }}
              placeholder="z. B. < 20 %"
              required
              value={threshold}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-3 md:col-span-3">
            <button
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
              disabled={!name.trim() || !threshold.trim()}
              type="submit"
            >
              Alarmregel erstellen
            </button>
            {feedback ? (
              <span
                className={
                  feedback.tone === "error"
                    ? "text-sm text-destructive"
                    : "text-sm text-success"
                }
                role="status"
              >
                {feedback.message}
              </span>
            ) : null}
          </div>
        </form>
      </ViewerPanel>
    </div>
  );
}
