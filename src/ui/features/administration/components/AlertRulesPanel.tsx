import {
  useAlertRules,
  useDeleteAlertRule,
  useUpdateAlertRule,
} from "@/features/administration/hooks/useAdministration";
import { useSession } from "@/features/auth";
import { Badge, ViewerPanel } from "@/shared/components";
import { useTranslation } from "react-i18next";
import { AdministrationQueryState } from "./AdministrationQueryState";
import { AlertRuleForm } from "./AlertRuleForm";
import { AlertRuleRow } from "./AlertRuleRow";

/**
 * Lists the account's alert rules and, for a manager, changes and adds them.
 *
 * @param props - Component properties.
 * @param props.accountId - Active account, or none for an instance session.
 * @returns The panels of the alert rules section.
 */
export function AlertRulesPanel({
  accountId,
}: {
  accountId: string | null | undefined;
}) {
  const { t } = useTranslation();
  const canManage =
    useSession().data?.permissions.includes("integration_manage") ?? false;
  const rules = useAlertRules(accountId);
  const updateRule = useUpdateAlertRule(accountId);
  const deleteRule = useDeleteAlertRule(accountId);

  return (
    <>
      <ViewerPanel
        actions={
          rules.data ? (
            <Badge variant="secondary">
              {t("administration.alertRules.activeCount", {
                active: rules.data.filter((rule) => rule.enabled).length,
                total: rules.data.length,
              })}
            </Badge>
          ) : null
        }
        description={t("administration.alertRules.description")}
        flush
        title={t("administration.alertRules.title")}
      >
        <AdministrationQueryState
          className="p-4 sm:p-5"
          missingAccount={!accountId}
          query={rules}
        />
        {rules.data?.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground sm:p-5">
            {t("administration.alertRules.empty")}
          </p>
        ) : null}
        {rules.data?.length ? (
          <ul aria-label={t("administration.alertRules.title")}>
            {rules.data.map((rule) => (
              <AlertRuleRow
                busy={updateRule.isPending || deleteRule.isPending}
                canManage={canManage}
                key={rule.id}
                onDelete={() => {
                  deleteRule.mutate(rule.id);
                }}
                onToggle={(enabled) => {
                  updateRule.mutate({ ...rule, enabled });
                }}
                rule={rule}
              />
            ))}
          </ul>
        ) : null}
        {updateRule.isError || deleteRule.isError ? (
          <p
            className="border-t px-4 py-3 text-sm text-destructive sm:px-5"
            role="alert"
          >
            {t("administration.alertRules.updateError")}
          </p>
        ) : null}
      </ViewerPanel>
      {rules.data && canManage ? (
        <ViewerPanel
          description={t("administration.alertRules.createDescription")}
          title={t("administration.alertRules.createTitle")}
        >
          <AlertRuleForm accountId={accountId} />
        </ViewerPanel>
      ) : null}
    </>
  );
}
