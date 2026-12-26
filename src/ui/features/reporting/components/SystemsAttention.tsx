import type { SystemOverview } from "@/features/reporting/api/reportingApi";
import { attentionReason } from "@/features/reporting/utils/systemsList";
import { Badge, Button, ViewerPanel } from "@/shared/components";
import { formatInstant } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

/**
 * Lists the active systems that need attention, each with the reason.
 *
 * @param props - Component properties.
 * @param props.systems - Systems visible to the session.
 * @returns The attention panel.
 */
export function SystemsAttention({ systems }: { systems: SystemOverview[] }) {
  const { i18n, t } = useTranslation();
  const attention = systems.flatMap((system) => {
    const reason = attentionReason(system);
    return reason ? [{ system, reason }] : [];
  });
  return (
    <ViewerPanel
      description={t("reporting.systems.attention.description")}
      title={t("reporting.systems.attention.title")}
    >
      {attention.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("reporting.systems.attention.allCurrent")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {attention.map(({ reason, system }) => (
            <li
              className="flex flex-wrap items-center gap-3 border-b border-border pb-3 last:border-0 last:pb-0"
              key={system.id}
            >
              <Badge variant="warning">
                {t(
                  reason === "noSource"
                    ? "reporting.systems.attention.noSource.label"
                    : `system.dataState.${reason}`,
                )}
              </Badge>
              <div className="min-w-0 flex-1 basis-48">
                <h3 className="text-sm font-semibold">{system.name}</h3>
                <p className="text-xs text-muted-foreground">
                  {t(`reporting.systems.attention.${reason}.hint`, {
                    time: formatInstant(
                      system.lastSeenEpochMillis,
                      i18n.language,
                      system.timezone,
                    ),
                  })}
                </p>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link
                  aria-label={t(
                    `reporting.systems.attention.${reason}.actionLabel`,
                    { name: system.name },
                  )}
                  to={`/systems/${system.id}/settings/data-sources`}
                >
                  {t(`reporting.systems.attention.${reason}.action`)}
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </ViewerPanel>
  );
}
