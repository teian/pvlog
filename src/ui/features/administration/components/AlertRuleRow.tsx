import type { AlertRule } from "@/features/administration/types/administration.types";
import { Button, Switch } from "@/shared/components";
import { BellRingIcon, Trash2Icon } from "lucide-react";
import { useTranslation } from "react-i18next";

/**
 * Shows one alert rule with its switch and, for a manager, its deletion.
 *
 * @param props - Component properties.
 * @param props.busy - Whether a change of the rules is being saved.
 * @param props.canManage - Whether the session may change rules.
 * @param props.onDelete - Deletes the rule.
 * @param props.onToggle - Turns the rule on or off.
 * @param props.rule - The rule to show.
 * @returns The list entry.
 */
export function AlertRuleRow({
  busy,
  canManage,
  onDelete,
  onToggle,
  rule,
}: {
  busy: boolean;
  canManage: boolean;
  onDelete: () => void;
  onToggle: (enabled: boolean) => void;
  rule: AlertRule;
}) {
  const { t } = useTranslation();
  const kind = t(`administration.alertRules.kinds.${rule.kind}`, {
    defaultValue: rule.kind,
  });
  return (
    <li className="flex flex-wrap items-center gap-3 border-b px-4 py-3.5 last:border-0 sm:px-5">
      <span
        aria-hidden="true"
        className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
      >
        <BellRingIcon className="size-4" />
      </span>
      <label className="min-w-0 flex-1" htmlFor={`rule-${rule.id}`}>
        <span className="block text-sm font-semibold">{rule.name}</span>
        <span className="block text-xs text-muted-foreground">
          {`${kind} · ${rule.timezone}`}
        </span>
      </label>
      <Switch
        aria-label={rule.name}
        checked={rule.enabled}
        disabled={busy || !canManage}
        id={`rule-${rule.id}`}
        onCheckedChange={onToggle}
      />
      {canManage ? (
        <Button
          aria-label={t("administration.alertRules.deleteLabel", {
            name: rule.name,
          })}
          className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
          disabled={busy}
          onClick={onDelete}
          size="icon"
          type="button"
          variant="outline"
        >
          <Trash2Icon aria-hidden="true" className="size-4" />
        </Button>
      ) : null}
    </li>
  );
}
