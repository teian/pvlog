import { useConnectors } from "@/features/administration/hooks/useAdministration";
import { Badge, ViewerPanel } from "@/shared/components";
import { useTranslation } from "react-i18next";
import { AdministrationQueryState } from "./AdministrationQueryState";

/** Renders non-secret connector metadata when the browser session has instance-admin access. @returns The connector administration panel. */
export function ConnectorPanel() {
  const { t } = useTranslation();
  const connectors = useConnectors();
  return (
    <ViewerPanel
      description={t("administration.connectors.description")}
      flush
      title={t("administration.connectors.title")}
    >
      <AdministrationQueryState className="p-4 sm:p-5" query={connectors} />
      {connectors.data?.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground sm:p-5">
          {t("administration.connectors.empty")}
        </p>
      ) : null}
      {connectors.data?.length ? (
        <ul aria-label={t("administration.connectors.title")}>
          {connectors.data.map((connector) => (
            <li
              className="border-b px-4 py-3.5 last:border-0 sm:px-5"
              key={connector.id}
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold">{connector.displayName}</p>
                <Badge variant="secondary">
                  {t(
                    `administration.connectors.protocols.${connector.protocol}`,
                    { defaultValue: connector.protocol },
                  )}
                </Badge>
                <Badge variant={connector.enabled ? "success" : "outline"}>
                  {connector.enabled
                    ? t("administration.connectors.enabled")
                    : t("administration.connectors.disabled")}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("administration.connectors.scopes", {
                  count: connector.scopes.length,
                })}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </ViewerPanel>
  );
}
