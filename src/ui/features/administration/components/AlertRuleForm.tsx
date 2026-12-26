import { useCreateAlertRule } from "@/features/administration/hooks/useAdministration";
import {
  alertCondition,
  RULE_KINDS,
  type RuleKind,
} from "@/features/administration/utils/alertCondition";
import { useSession } from "@/features/auth";
import { useSystemOverviews } from "@/features/reporting";
import {
  Button,
  Field,
  FieldLabel,
  Input,
  SelectInput,
} from "@/shared/components";
import { PlusIcon } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";

const THRESHOLD_EXAMPLES: Partial<Record<RuleKind, string>> = {
  idle: "300",
  generation_below: "500",
};

/**
 * Creates an alert rule with one threshold for one system.
 *
 * @param props - Component properties.
 * @param props.accountId - Account that owns the rule.
 * @returns The form for a new rule.
 */
export function AlertRuleForm({
  accountId,
}: {
  accountId: string | null | undefined;
}) {
  const { t } = useTranslation();
  const createRule = useCreateAlertRule(accountId);
  const systemIds = useSession().data?.systemIds ?? [];
  const overviews = useSystemOverviews(systemIds);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<RuleKind>("generation_below");
  const [threshold, setThreshold] = useState("");
  const [chosenSystemId, setSystemId] = useState("");
  // The session may arrive after the first render, so the first system is
  // chosen here and not as the initial state.
  const systemId = chosenSystemId || (systemIds[0] ?? "");
  const value = Number(threshold);
  const valid =
    name.trim() !== "" &&
    Number.isFinite(value) &&
    value > 0 &&
    systemId !== "";

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid) return;
    createRule.mutate(
      {
        name: name.trim(),
        kind,
        timezone:
          overviews[systemIds.indexOf(systemId)]?.data?.timezone ??
          Intl.DateTimeFormat().resolvedOptions().timeZone,
        enabled: true,
        condition: alertCondition(kind, value),
        systemId,
      },
      {
        onSuccess: () => {
          setName("");
          setThreshold("");
        },
      },
    );
  }

  return (
    <form className="grid gap-4 md:grid-cols-2" onSubmit={submit}>
      <Field>
        <FieldLabel htmlFor="alert-name">
          {t("administration.alertRules.name")}
        </FieldLabel>
        <Input
          id="alert-name"
          onChange={(event) => {
            setName(event.target.value);
          }}
          required
          value={name}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="alert-kind">
          {t("administration.alertRules.kind")}
        </FieldLabel>
        <SelectInput
          id="alert-kind"
          onChange={(event) => {
            setKind(event.target.value as RuleKind);
          }}
          value={kind}
        >
          {RULE_KINDS.map((entry) => (
            <option key={entry} value={entry}>
              {t(`administration.alertRules.kinds.${entry}`)}
            </option>
          ))}
        </SelectInput>
      </Field>
      <Field>
        <FieldLabel htmlFor="alert-threshold">
          {t("administration.alertRules.threshold")}
        </FieldLabel>
        <Input
          id="alert-threshold"
          min={1}
          onChange={(event) => {
            setThreshold(event.target.value);
          }}
          placeholder={THRESHOLD_EXAMPLES[kind] ?? "70"}
          required
          type="number"
          value={threshold}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="alert-system">
          {t("administration.alertRules.system")}
        </FieldLabel>
        <SelectInput
          id="alert-system"
          onChange={(event) => {
            setSystemId(event.target.value);
          }}
          required
          value={systemId}
        >
          {systemIds.map((id, index) => (
            <option key={id} value={id}>
              {overviews[index]?.data?.name ?? id.slice(0, 8)}
            </option>
          ))}
        </SelectInput>
      </Field>
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <Button disabled={createRule.isPending || !valid} type="submit">
          <PlusIcon aria-hidden="true" className="size-4" />
          {t("administration.alertRules.create")}
        </Button>
        {createRule.isSuccess ? (
          <span className="text-sm text-success" role="status">
            {t("administration.alertRules.created")}
          </span>
        ) : null}
        {createRule.isError ? (
          <span className="text-sm text-destructive" role="alert">
            {t("administration.alertRules.createError")}
          </span>
        ) : null}
      </div>
    </form>
  );
}
