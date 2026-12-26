import { useSystem } from "@/entities/system";
import { useSession } from "@/features/auth";
import { DataSourceManager } from "@/features/dataSources";
import { DeviceSchemaManager } from "@/features/deviceSchemas";
import { ChannelManager } from "@/features/measurementChannels";
import { SharingSettings } from "@/features/sharing";
import { SystemEquipmentEditor } from "@/features/systemManagement";
import { SystemGeneralSettings } from "@/features/systemSettings";
import { TariffManager } from "@/features/tariffs";
import { Badge, SectionNavigation, ViewerPanel } from "@/shared/components";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router";

/** Properties every settings section receives. */
interface SectionProps {
  systemId: string;
  /** True when the session may read the system but not manage it. */
  readOnly: boolean;
}

/**
 * The sections of a system's settings, in the order they are offered.
 *
 * Every per-system setting is edited in exactly one of them, and each has its
 * own address so a checklist or an empty state can link straight to it.
 */
const SECTIONS: { key: string; component: ComponentType<SectionProps> }[] = [
  { key: "general", component: SystemGeneralSettings },
  { key: "data-sources", component: DataSourceManager },
  { key: "equipment", component: SystemEquipmentEditor },
  { key: "channels", component: ChannelManager },
  { key: "device-schemas", component: DeviceSchemaManager },
  { key: "tariffs", component: TariffManager },
  { key: "sharing", component: SharingSettings },
];

/** Shows one section of a system's settings in the redesigned settings workspace. @returns The settings area of a system. */
export function SystemSettingsPage() {
  const { t } = useTranslation();
  const session = useSession();
  const { systemId, section } = useParams();
  const system = useSystem(systemId ?? "");
  if (!systemId) return null;
  const current = SECTIONS.find(
    (entry) => entry.key === (section ?? "general"),
  );
  if (!current)
    return <Navigate replace to={`/systems/${systemId}/settings/general`} />;
  const Section = current.component;
  const readOnly = !session.data?.permissions.includes("system_manage");
  return (
    <div className="grid gap-4 md:grid-cols-[13rem_minmax(0,1fr)]">
      <SectionNavigation
        active={current.key}
        label={t("systemSettings.sectionsLabel")}
        sections={SECTIONS.map(({ key }) => ({
          key,
          label: t(`systemSettings.sections.${key}.title`),
          to: `/systems/${systemId}/settings/${key}`,
        }))}
      />
      <section
        aria-labelledby="settings-section-title"
        className="flex min-w-0 flex-col"
      >
        <ViewerPanel
          description={t(`systemSettings.sections.${current.key}.description`)}
          title={t(`systemSettings.sections.${current.key}.title`)}
          actions={
            system.data ? (
              <Badge
                variant={
                  system.data.lifecycle === "archived" ? "outline" : "success"
                }
              >
                {system.data.name}
              </Badge>
            ) : null
          }
        >
          <div id="settings-section-title">
            {readOnly ? (
              <p className="mb-4 text-sm text-muted-foreground">
                {t("systemSettings.readOnly")}
              </p>
            ) : null}
            <Section readOnly={readOnly} systemId={systemId} />
          </div>
        </ViewerPanel>
      </section>
    </div>
  );
}
