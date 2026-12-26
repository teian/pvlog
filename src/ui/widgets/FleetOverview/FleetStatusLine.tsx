import { cn } from "@/shared/lib/utils";
import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { FleetSystem } from "./useFleetOverview";

/**
 * States whether all active systems deliver, or how many do not and why.
 *
 * @param props - Component properties.
 * @param props.systems - Active systems.
 * @returns One line above the systems table.
 */
export function FleetStatusLine({ systems }: { systems: FleetSystem[] }) {
  const { t } = useTranslation();
  if (systems.length === 0) return null;
  const inState = (state: string) =>
    systems.filter(({ overview }) => overview.dataState === state).length;
  const stale = inState("stale");
  const none = inState("none");
  const complete = stale + none === 0;
  const Icon = complete ? CircleCheckIcon : TriangleAlertIcon;
  return (
    <div
      className={cn(
        "flex items-start gap-2 border-b border-border px-4 py-2.5 text-xs sm:px-5",
        complete ? "bg-success/10" : "bg-warning/10",
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "size-4 shrink-0",
          complete ? "text-success" : "text-warning",
        )}
      />
      <span>
        {complete
          ? t("fleet.status.complete")
          : [
              stale > 0 ? t("fleet.status.stale", { count: stale }) : null,
              none > 0 ? t("fleet.status.none", { count: none }) : null,
              t("fleet.status.consequence"),
            ]
              .filter(Boolean)
              .join(" ")}
      </span>
    </div>
  );
}
