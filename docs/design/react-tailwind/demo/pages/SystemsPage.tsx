import {
  Badge,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { SelectInput } from "../../components/SelectInput";
import { ViewerPanel } from "../../components/ViewerPanel";
import type { FleetScenario } from "../fleet";
import {
  SYSTEM_STATUS_LABELS,
  systemCounts,
  systemLast,
  systemSourceLabel,
  systemStatus,
  type DemoSystem,
  type SystemStatus,
} from "../systems";
import { de } from "../time";

/** Systems management list with filters, summary, actions and attention list. */
export function SystemsPage({
  systems,
  scenario,
  onOpenSystemData,
  onOpenSystemSettings,
  onAddSystem,
}: {
  systems: DemoSystem[];
  scenario: FleetScenario;
  onOpenSystemData: (id: string) => void;
  onOpenSystemSettings: (id: string) => void;
  onAddSystem: () => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | SystemStatus>("all");
  const [sort, setSort] = useState<"name" | "capacity" | "status">("name");
  const active = systems.filter((system) => !system.archived);
  const capacity = active.reduce(
    (sum, system) => sum + (system.capacity ?? 0),
    0,
  );
  const inverterCount = active.reduce(
    (sum, system) => sum + systemCounts(system).inverters,
    0,
  );
  const attention = active.filter(
    (system) => systemStatus(system, scenario) !== "current" || !system.source,
  );
  const filtered = systems.filter((system) => {
    const status = systemStatus(system, scenario);
    const term = search.trim().toLocaleLowerCase("de-DE");
    return (
      (filter === "all" || status === filter) &&
      [
        system.name,
        system.location,
        systemSourceLabel(system),
      ].some((value) =>
        (value ?? "").toLocaleLowerCase("de-DE").includes(term),
      )
    );
  });
  const sorted = [...filtered].sort((a, b) =>
    sort === "capacity"
      ? (b.capacity ?? -1) - (a.capacity ?? -1)
      : sort === "status"
        ? systemStatus(a, scenario).localeCompare(systemStatus(b, scenario))
        : a.name.localeCompare(b.name, "de"),
  );
  const summary = (value: string, label: string) => (
    <span className="flex flex-col gap-0.5">
      <strong className="text-xl font-bold tabular-nums">{value}</strong>
      <span className="text-xs text-muted-foreground">{label}</span>
    </span>
  );
  const clearFilters = () => {
    setSearch("");
    setFilter("all");
    setSort("name");
  };
  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        badge={<Badge variant="outline">Interaktive Demo</Badge>}
        description="Stammdaten, Ausstattung und Datenquellen deiner PV-Anlagen."
        title="Anlagen"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-6">
          {summary(String(active.length), "aktive Anlagen")}
          {summary(`${de(capacity, 2)} kWp`, "installiert")}
          {summary(String(inverterCount), "Wechselrichter")}
          {summary(String(attention.length), "zu prüfen")}
        </div>
        <Button onClick={onAddSystem} type="button">
          <PlusIcon data-icon="inline-start" />
          Anlage hinzufügen
        </Button>
      </div>

      <ViewerPanel
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Anlage suchen"
              className="h-8 w-48"
              onChange={(event) => {
                setSearch(event.target.value);
              }}
              placeholder="Anlage suchen …"
              type="search"
              value={search}
            />
            <SelectInput
              aria-label="Status filtern"
              className="h-8 w-auto"
              onChange={(event) => {
                setFilter(event.target.value as "all" | SystemStatus);
              }}
              value={filter}
            >
              <option value="all">Alle Status</option>
              <option value="current">Aktuelle Daten</option>
              <option value="stale">Veraltete Daten</option>
              <option value="none">Keine Daten</option>
              <option value="archived">Archiviert</option>
            </SelectInput>
            <SelectInput
              aria-label="Sortierung"
              className="h-8 w-auto"
              onChange={(event) => {
                setSort(event.target.value as "name" | "capacity" | "status");
              }}
              value={sort}
            >
              <option value="name">Name A–Z</option>
              <option value="capacity">Leistung ↓</option>
              <option value="status">Status</option>
            </SelectInput>
          </div>
        }
        description={`${String(filtered.length)} von ${String(systems.length)} Anlagen`}
        flush
        title="PV-Anlagen"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Anlage</TableHead>
              <TableHead>Installierte Leistung</TableHead>
              <TableHead>Ausstattung</TableHead>
              <TableHead>Datenquelle</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Aktionen</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6}>
                  Keine passenden Anlagen gefunden.
                </TableCell>
              </TableRow>
            ) : (
              sorted.map((system) => {
                const status = systemStatus(system, scenario);
                const counts = systemCounts(system);
                return (
                  <TableRow key={system.id}>
                    <TableCell>
                      <strong className="block text-sm">{system.name}</strong>
                      <span className="text-xs text-muted-foreground">
                        {system.timezone}
                        {system.location ? ` · ${system.location}` : ""}
                      </span>
                    </TableCell>
                    <TableCell>
                      <strong>
                        {system.capacity === null
                          ? "—"
                          : `${de(system.capacity, 2)} kWp`}
                      </strong>
                    </TableCell>
                    <TableCell>
                      <strong>{String(counts.inverters)} Wechselrichter</strong>
                      <span className="block text-xs text-muted-foreground">
                        {counts.mppts === null
                          ? "MPPTs noch nicht erkannt"
                          : `${String(counts.mppts)} MPPTs`}
                        {counts.strings === null
                          ? ""
                          : ` · ${String(counts.strings)} Strings`}
                      </span>
                    </TableCell>
                    <TableCell>
                      {systemSourceLabel(system)}
                      <span className="block text-xs text-muted-foreground">
                        {system.source
                          ? systemLast(system, scenario)
                          : "Datenquelle hinzufügen"}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          status === "current"
                            ? "success"
                            : status === "archived"
                              ? "outline"
                              : "warning"
                        }
                      >
                        {SYSTEM_STATUS_LABELS[status]}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          onClick={() => {
                            onOpenSystemData(system.id);
                          }}
                          size="sm"
                          variant="ghost"
                        >
                          Anlagendaten
                        </Button>
                        <Button
                          onClick={() => {
                            onOpenSystemSettings(system.id);
                          }}
                          size="sm"
                          variant="outline"
                        >
                          Einstellungen
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
          <span>
            {String(active.length)} aktiv ·{" "}
            {String(systems.length - active.length)} archiviert
          </span>
          {filter !== "all" || search || sort !== "name" ? (
            <Button onClick={clearFilters} size="sm" variant="outline">
              Filter zurücksetzen
            </Button>
          ) : null}
        </div>
      </ViewerPanel>

      <ViewerPanel
        description="Diese Anlagen benötigen noch Aufmerksamkeit."
        title="Einrichtung und Datenempfang"
      >
        {attention.length === 0 ? (
          <p className="text-sm text-success">
            Alle aktiven Anlagen liefern aktuelle Daten.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {attention.map((system) => {
              const status = systemStatus(system, scenario);
              return (
                <div
                  className="flex flex-wrap items-center gap-3 border-b border-border pb-3 last:border-0 last:pb-0"
                  key={system.id}
                >
                  <Badge
                    variant={
                      !system.source
                        ? "warning"
                        : status === "stale"
                          ? "warning"
                          : "fault"
                    }
                  >
                    {!system.source
                      ? "Einrichtung offen"
                      : status === "stale"
                        ? "Daten veraltet"
                        : "Kein Empfang"}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold">{system.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      {!system.source
                        ? "Eine Datenquelle verbinden, um Messwerte zu empfangen."
                        : status === "stale"
                          ? `Letzter Datenempfang: ${systemLast(system, scenario)} · Verbindung prüfen.`
                          : "Die Verbindung prüfen und erste Messwerte empfangen."}
                    </p>
                  </div>
                  <Button
                    onClick={() => {
                      onOpenSystemSettings(system.id);
                    }}
                    size="sm"
                    variant="outline"
                  >
                    {!system.source ? "Einrichten" : "Prüfen"}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </ViewerPanel>
    </div>
  );
}
