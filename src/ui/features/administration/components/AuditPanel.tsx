import { useAuditEvents } from "@/features/administration/hooks/useAdministration";
import {
  Badge,
  Button,
  Input,
  SegmentedControl,
  ViewerPanel,
} from "@/shared/components";
import { ScrollTextIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AuditEvent } from "@/features/administration/types/administration.types";
import { AdministrationQueryState } from "./AdministrationQueryState";

type OutcomeFilter = "all" | "succeeded" | "denied" | "failed";

const OUTCOME_VARIANT: Record<
  OutcomeFilter,
  "success" | "warning" | "fault" | "secondary"
> = {
  all: "secondary",
  succeeded: "success",
  denied: "warning",
  failed: "fault",
};

const ROW_GRID =
  "sm:grid sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(9rem,0.55fr)_7.5rem] sm:items-center sm:gap-3";

function translationSegment(value: string): string {
  return value.replaceAll(".", "_");
}

function dayKey(epochMillis: number, locale: string): string {
  const date = new Date(epochMillis);
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function timeKey(epochMillis: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(epochMillis));
}

function groupByDay(
  events: AuditEvent[],
  locale: string,
): { key: string; events: AuditEvent[] }[] {
  const groups = new Map<string, AuditEvent[]>();
  for (const event of events) {
    const key = dayKey(event.occurredAt, locale);
    const bucket = groups.get(key);
    if (bucket) bucket.push(event);
    else groups.set(key, [event]);
  }
  return [...groups].map(([key, items]) => ({ key, events: items }));
}

/**
 * Compact, filterable audit ledger grouped by day.
 *
 * @param props - Active account context.
 * @param props.accountId - Active account, or none when the session has no account.
 * @returns Audit panel with summary statistics, search, actor/outcome filters, and grouped rows.
 */
export function AuditPanel({
  accountId,
}: {
  accountId: string | null | undefined;
}) {
  const { i18n, t } = useTranslation();
  const audit = useAuditEvents(accountId);
  const [search, setSearch] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const [actorFilter, setActorFilter] = useState("all");

  const events = audit.data ?? [];
  const locale = i18n.language === "de" ? "de-DE" : "en-US";
  const actorTypes = [
    ...new Set(events.map((event) => event.actorType)),
  ].toSorted();
  const term = search.trim().toLocaleLowerCase(locale);
  const filtered = events.filter((event) => {
    const matchesTerm = [
      event.action,
      event.targetType,
      event.actorType,
      t(`administration.audit.actions.${translationSegment(event.action)}`, {
        defaultValue: event.action,
      }),
      t(
        `administration.audit.targets.${translationSegment(event.targetType)}`,
        {
          defaultValue: event.targetType,
        },
      ),
    ].some((value) => value.toLocaleLowerCase(locale).includes(term));
    return (
      (outcomeFilter === "all" || event.outcome === outcomeFilter) &&
      (actorFilter === "all" || event.actorType === actorFilter) &&
      matchesTerm
    );
  });
  const groups = groupByDay(filtered, locale);
  const succeededCount = events.filter(
    (event) => event.outcome === "succeeded",
  ).length;
  const issueCount = events.length - succeededCount;
  const filterActive =
    search.trim() !== "" || outcomeFilter !== "all" || actorFilter !== "all";

  return (
    <ViewerPanel
      actions={
        audit.data ? (
          <>
            <Input
              aria-label={t("administration.audit.search")}
              className="h-8 w-44"
              onChange={(event) => {
                setSearch(event.target.value);
              }}
              placeholder={t("administration.audit.searchPlaceholder")}
              type="search"
              value={search}
            />
            <select
              aria-label={t("administration.audit.actorFilter")}
              className="h-8 w-auto rounded-md border border-input bg-background px-2 text-xs"
              onChange={(event) => {
                setActorFilter(event.target.value);
              }}
              value={actorFilter}
            >
              <option value="all">{t("administration.audit.allActors")}</option>
              {actorTypes.map((actor) => (
                <option key={actor} value={actor}>
                  {t(
                    `administration.audit.actors.${translationSegment(actor)}`,
                    {
                      defaultValue: actor,
                    },
                  )}
                </option>
              ))}
            </select>
            {filterActive ? (
              <Button
                aria-label={t("administration.audit.clearFilters")}
                onClick={() => {
                  setSearch("");
                  setOutcomeFilter("all");
                  setActorFilter("all");
                }}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <XIcon aria-hidden="true" />
              </Button>
            ) : null}
          </>
        ) : null
      }
      description={t("administration.audit.description")}
      flush
      title={t("administration.audit.title")}
    >
      <AdministrationQueryState
        className="p-4 sm:p-5"
        missingAccount={!accountId}
        query={audit}
      />
      {audit.data ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-4 py-2.5 sm:px-5">
            <SegmentedControl
              ariaLabel={t("administration.audit.outcomeFilter")}
              onValueChange={setOutcomeFilter}
              options={[
                { value: "all", label: t("administration.audit.allOutcomes") },
                {
                  value: "succeeded",
                  label: t("administration.audit.outcomes.succeeded"),
                },
                {
                  value: "denied",
                  label: t("administration.audit.outcomes.denied"),
                },
                {
                  value: "failed",
                  label: t("administration.audit.outcomes.failed"),
                },
              ]}
              value={outcomeFilter}
            />
            <dl className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
              <div className="flex items-baseline gap-1.5">
                <dt className="text-muted-foreground">
                  {t("administration.audit.total")}
                </dt>
                <dd className="font-semibold tabular-nums text-foreground">
                  {events.length}
                </dd>
              </div>
              <div className="flex items-baseline gap-1.5">
                <dt className="text-muted-foreground">
                  {t("administration.audit.succeeded")}
                </dt>
                <dd className="font-semibold tabular-nums text-success">
                  {succeededCount}
                </dd>
              </div>
              <div className="flex items-baseline gap-1.5">
                <dt className="text-muted-foreground">
                  {t("administration.audit.attention")}
                </dt>
                <dd
                  className={
                    issueCount > 0
                      ? "font-semibold tabular-nums text-warning"
                      : "font-semibold tabular-nums text-muted-foreground"
                  }
                >
                  {issueCount}
                </dd>
              </div>
            </dl>
          </div>
          {groups.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground sm:px-5">
              {filterActive
                ? t("administration.audit.noMatches")
                : t("administration.audit.empty")}
            </p>
          ) : null}
          {groups.map((group) => (
            <section
              aria-label={`${group.key}: ${String(group.events.length)}`}
              key={group.key}
            >
              <div className="flex items-center justify-between border-b bg-muted/30 px-4 py-1.5 sm:px-5">
                <h3 className="text-xs font-semibold text-foreground">
                  {group.key}
                </h3>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {t("administration.audit.eventCount", {
                    count: group.events.length,
                  })}
                </span>
              </div>
              <ul aria-label={t("administration.audit.title")}>
                {group.events.map((event) => (
                  <li
                    className={`${ROW_GRID} border-b border-border/60 px-4 py-2 last:border-0 sm:px-5`}
                    key={event.id}
                  >
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {timeKey(event.occurredAt, locale)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {t(
                          `administration.audit.actions.${translationSegment(event.action)}`,
                          {
                            defaultValue: event.action,
                          },
                        )}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {t(
                          `administration.audit.targets.${translationSegment(event.targetType)}`,
                          {
                            defaultValue: event.targetType,
                          },
                        )}
                      </p>
                    </div>
                    <div className="min-w-0 sm:contents">
                      <p className="truncate text-xs text-foreground">
                        {event.actorId ? event.actorId.slice(0, 8) : "—"}
                        <span className="ml-1.5 text-muted-foreground">
                          {t(
                            `administration.audit.actors.${translationSegment(event.actorType)}`,
                            {
                              defaultValue: event.actorType,
                            },
                          )}
                        </span>
                      </p>
                      <div>
                        <Badge
                          variant={
                            OUTCOME_VARIANT[event.outcome as OutcomeFilter] ??
                            "secondary"
                          }
                        >
                          {t(
                            `administration.audit.outcomes.${translationSegment(event.outcome)}`,
                            { defaultValue: event.outcome },
                          )}
                        </Badge>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-xs sm:px-5 text-muted-foreground">
            <span className="tabular-nums">
              {t("administration.audit.shownCount", {
                shown: filtered.length,
                total: events.length,
              })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ScrollTextIcon aria-hidden="true" className="size-3.5" />
              {t("administration.audit.readOnly")}
            </span>
          </div>
        </>
      ) : null}
    </ViewerPanel>
  );
}
