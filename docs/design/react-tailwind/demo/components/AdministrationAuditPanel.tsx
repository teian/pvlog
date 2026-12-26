import { Badge, Button, Input } from "@/shared/components";
import { ScrollTextIcon, XIcon } from "lucide-react";
import { useState } from "react";
import {
  AUDIT_ACTOR_LABELS,
  AUDIT_OUTCOME_LABELS,
  type AdministrationSectionProps,
  type DemoAuditActorType,
  type DemoAuditEvent,
  type DemoAuditOutcome,
} from "../administration";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SelectInput } from "../../components/SelectInput";
import { ViewerPanel } from "../../components/ViewerPanel";

type OutcomeFilter = "all" | DemoAuditOutcome;

const OUTCOME_VARIANT: Record<
  DemoAuditOutcome,
  "success" | "warning" | "fault"
> = {
  succeeded: "success",
  denied: "warning",
  failed: "fault",
};

const OUTCOME_OPTIONS: { value: OutcomeFilter; label: string }[] = [
  { value: "all", label: "Alle" },
  { value: "succeeded", label: "Erfolgreich" },
  { value: "denied", label: "Abgelehnt" },
  { value: "failed", label: "Fehlgeschlagen" },
];

const ROW_GRID =
  "sm:grid sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(9rem,0.55fr)_7.5rem] sm:items-center sm:gap-3";

/** Splits the demo timestamp "19.12.2026, 16:05" into date and time parts. */
function splitTimestamp(timestamp: string): { date: string; time: string } {
  const [date = timestamp, time = ""] = timestamp.split(", ");
  return { date, time };
}

/** Groups audit events by calendar date preserving order. */
function groupByDate(
  events: DemoAuditEvent[],
): { date: string; events: DemoAuditEvent[] }[] {
  const groups = new Map<string, DemoAuditEvent[]>();
  for (const event of events) {
    const { date } = splitTimestamp(event.timestamp);
    const bucket = groups.get(date);
    if (bucket) bucket.push(event);
    else groups.set(date, [event]);
  }
  return [...groups].map(([date, items]) => ({ date, events: items }));
}

/** Searchable, compact audit ledger grouped by day. */
export function AdministrationAuditPanel({ state }: AdministrationSectionProps) {
  const [search, setSearch] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const [actorFilter, setActorFilter] = useState<"all" | DemoAuditActorType>(
    "all",
  );

  const term = search.trim().toLocaleLowerCase("de-DE");
  const filtered = state.auditEvents.filter((event) => {
    const matchesTerm = [
      event.actorName,
      event.action,
      event.target,
      event.timestamp,
    ].some((value) => value.toLocaleLowerCase("de-DE").includes(term));
    return (
      (outcomeFilter === "all" || event.outcome === outcomeFilter) &&
      (actorFilter === "all" || event.actorType === actorFilter) &&
      matchesTerm
    );
  });
  const groups = groupByDate(filtered);

  const succeededCount = state.auditEvents.filter(
    (event) => event.outcome === "succeeded",
  ).length;
  const issueCount = state.auditEvents.length - succeededCount;
  const filterActive =
    search.trim() !== "" || outcomeFilter !== "all" || actorFilter !== "all";

  const clearFilters = () => {
    setSearch("");
    setOutcomeFilter("all");
    setActorFilter("all");
  };

  return (
    <ViewerPanel
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Protokoll durchsuchen"
            className="h-8 w-44"
            onChange={(event) => {
              setSearch(event.target.value);
            }}
            placeholder="Protokoll durchsuchen …"
            type="search"
            value={search}
          />
          <SelectInput
            aria-label="Akteur filtern"
            className="h-8 w-auto"
            onChange={(event) => {
              setActorFilter(event.target.value as "all" | DemoAuditActorType);
            }}
            value={actorFilter}
          >
            <option value="all">Alle Akteure</option>
            {(Object.keys(AUDIT_ACTOR_LABELS) as DemoAuditActorType[]).map(
              (actor) => (
                <option key={actor} value={actor}>
                  {AUDIT_ACTOR_LABELS[actor]}
                </option>
              ),
            )}
          </SelectInput>
          {filterActive ? (
            <Button
              aria-label="Filter zurücksetzen"
              onClick={clearFilters}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
              <XIcon aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      }
      description="Konfigurationsänderungen und Systemereignisse."
      flush
      title="System- / Audit-Protokolle"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/20 px-4 py-2.5 sm:px-5">
        <SegmentedControl
          ariaLabel="Ergebnis filtern"
          onValueChange={setOutcomeFilter}
          options={OUTCOME_OPTIONS}
          value={outcomeFilter}
        />
        <dl className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
          <div className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">Gesamt</dt>
            <dd className="font-semibold tabular-nums text-foreground">
              {state.auditEvents.length}
            </dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">Erfolgreich</dt>
            <dd className="font-semibold tabular-nums text-success">
              {succeededCount}
            </dd>
          </div>
          <div className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">Auffällig</dt>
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
          Keine Audit-Ereignisse für diesen Filter.
        </p>
      ) : (
        <div aria-label="Audit-Protokoll">
          {groups.map((group) => (
            <section
              aria-label={`${group.date}: ${String(group.events.length)} Ereignisse`}
              key={group.date}
            >
              <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-1.5 sm:px-5">
                <h3 className="text-xs font-semibold text-foreground">
                  {group.date}
                </h3>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {group.events.length === 1
                    ? "1 Ereignis"
                    : `${String(group.events.length)} Ereignisse`}
                </span>
              </div>
              <ul>
                {group.events.map((event) => {
                  const { time } = splitTimestamp(event.timestamp);
                  return (
                    <li
                      className={`${ROW_GRID} border-b border-border/60 px-4 py-2 last:border-b-0 sm:px-5`}
                      key={event.id}
                    >
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {time}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {event.action}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {event.target}
                        </p>
                      </div>
                      <div className="min-w-0 sm:contents">
                        <p className="truncate text-xs text-foreground">
                          {event.actorName}
                          <span className="ml-1.5 text-muted-foreground">
                            {AUDIT_ACTOR_LABELS[event.actorType]}
                          </span>
                        </p>
                        <div>
                          <Badge variant={OUTCOME_VARIANT[event.outcome]}>
                            {AUDIT_OUTCOME_LABELS[event.outcome]}
                          </Badge>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground sm:px-5">
        <span className="tabular-nums">
          {filtered.length} von {state.auditEvents.length} Ereignissen
        </span>
        <span className="inline-flex items-center gap-1.5">
          <ScrollTextIcon aria-hidden="true" className="size-3.5" />
          Nur lesbar · Beispieldaten
        </span>
      </div>
    </ViewerPanel>
  );
}
