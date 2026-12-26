import { sessionJsonRequest } from "@/shared/api/sessionRequest";
import { Badge, ViewerPanel } from "@/shared/components";
import { formatInstant } from "@/shared/lib/format";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { z } from "zod";

const eventsSchema = z.array(
  z.object({
    id: z.string(),
    occurredAtEpochMillis: z.number(),
    code: z.number().nullable().optional(),
    message: z.string().nullable().optional(),
    type: z.string().nullable().optional(),
    category: z.string().nullable().optional(),
  }),
);

/** Shows events recorded by a selected inverter during the displayed day. */
export function InverterEvents({
  systemId,
  inverterId,
  from,
  timezone,
  to,
}: {
  systemId: string;
  inverterId: string;
  from: number;
  timezone: string;
  to: number;
}) {
  const { t, i18n } = useTranslation();
  const events = useQuery({
    queryKey: ["inverter-events", systemId, inverterId, from, to],
    queryFn: async () =>
      eventsSchema.parse(
        await sessionJsonRequest(
          `/api/v1/systems/${systemId}/inverters/${inverterId}/device-events?${new URLSearchParams({ from: String(from), to: String(to), limit: "100" })}`,
        ),
      ),
  });
  return (
    <ViewerPanel
      title={t("fleet.events")}
      description={t("tabsDesign.eventsDescription")}
    >
      {events.isPending ? (
        <p className="text-sm text-muted-foreground">
          {t("reporting.loading")}
        </p>
      ) : null}
      {events.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("charts.loadErrorDescription")}
        </p>
      ) : null}
      {events.isSuccess && !events.data.length ? (
        <p className="text-sm text-muted-foreground">{t("fleet.noEvents")}</p>
      ) : null}
      {events.data?.map((event) => (
        <div
          key={event.id}
          className="flex items-start justify-between gap-2 border-b py-2 last:border-0"
        >
          <div>
            <strong className="text-sm">
              {event.message ?? event.code ?? "—"}
            </strong>
            <p className="text-xs text-muted-foreground">
              {formatInstant(
                event.occurredAtEpochMillis,
                i18n.language,
                timezone,
                { timeStyle: "short" },
              )}
            </p>
          </div>
          {event.type || event.category ? (
            <Badge variant="outline">{event.type ?? event.category}</Badge>
          ) : null}
        </div>
      ))}
    </ViewerPanel>
  );
}
