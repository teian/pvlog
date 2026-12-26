import {
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { useState } from "react";
import { FieldGrid } from "../../components/FieldGrid";
import { SelectInput } from "../../components/SelectInput";
import { StatsGrid } from "../../components/StatsGrid";
import { ViewerPanel } from "../../components/ViewerPanel";
import {
  INITIAL_ISSUES,
  type IssueKind,
  type QualityIssue,
} from "../fleet";
import { NOW, addDays, de, longDate } from "../time";

/** Data quality overview with issue filter, day grid and simulated correction. */
export function QualityPage({
  onOpenDate,
}: {
  onOpenDate: (date: Date) => void;
}) {
  const [issues, setIssues] = useState<QualityIssue[]>(() =>
    INITIAL_ISSUES.map((issue) => ({ ...issue })),
  );
  const [range, setRange] = useState(7);
  const [filter, setFilter] = useState<"all" | IssueKind>("all");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [correctionId, setCorrectionId] = useState("");
  const [correctionPower, setCorrectionPower] = useState("");
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState("");

  const visible = issues.filter(
    (issue) => issue.date > 19 - range && !issue.corrected,
  );
  const filtered = visible.filter(
    (issue) => filter === "all" || issue.kind === filter,
  );
  const gaps = visible.filter((issue) => issue.kind === "gap");
  const suspects = visible.filter((issue) => issue.kind === "suspect");
  const missing = gaps.reduce(
    (count, issue) => count + (issue.date === 19 ? 2 : 3),
    0,
  );
  const days = Array.from({ length: range }, (_, index) =>
    addDays(NOW, index - range + 1),
  );
  return (
    <div className="flex flex-col gap-3">
      <ViewerPanel
        actions={
          <label className="flex items-center gap-2 text-xs">
            Zeitraum
            <SelectInput
              className="h-8 w-auto"
              onChange={(event) => {
                setRange(Number(event.target.value));
              }}
              value={String(range)}
            >
              <option value="7">Letzte 7 Tage</option>
              <option value="1">Heute</option>
              <option value="30">Letzte 30 Tage</option>
            </SelectInput>
          </label>
        }
        description="Abweichungen und fehlende Messwerte"
        title="Messdaten im Überblick"
      >
        <div className="flex flex-col gap-4">
          <StatsGrid
            items={[
              {
                label: "Erfasste Intervalle",
                value: de(100 * (1 - missing / (range * 288)), 1),
                unit: "%",
                detail: `${String(missing)} fehlende 5-Minuten-Werte (Demo)`,
                valueClassName: "text-success",
              },
              {
                label: "Messlücken",
                value: String(gaps.length),
                detail: "Zeiträume mit fehlenden Daten",
              },
              {
                label: "Verdächtige Messwerte",
                value: String(suspects.length),
                detail: "Zur Prüfung",
                valueClassName: suspects ? "text-destructive" : undefined,
              },
            ]}
          />
          <div>
            <h3 className="text-sm font-semibold">Verlauf der Datenqualität</h3>
            <div
              className={
                range > 7
                  ? "mt-2 grid grid-cols-10 gap-1"
                  : "mt-2 flex flex-wrap gap-1.5"
              }
            >
              {days.map((date) => {
                const matches = visible.filter(
                  (issue) => date.getMonth() === 11 && issue.date === date.getDate(),
                );
                const statusClass = matches.some(
                  (issue) => issue.kind === "suspect",
                )
                  ? "bg-destructive/15 text-destructive border-destructive/40"
                  : matches.length
                    ? "bg-warning/15 text-warning border-warning/40"
                    : "bg-success/15 text-success border-success/40";
                const label = `${longDate(date)}: ${String(matches.length)} Auffälligkeiten`;
                return (
                  <button
                    aria-label={label}
                    className={`min-h-8 min-w-8 rounded-md border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${statusClass}`}
                    key={date.getTime()}
                    onClick={() => {
                      onOpenDate(date);
                    }}
                    title={label}
                    type="button"
                  >
                    {date.getDate()}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block size-2.5 rounded-full bg-success" />
                Unauffällig
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block size-2.5 rounded-full bg-warning" />
                Messlücke
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block size-2.5 rounded-full bg-destructive" />
                Auffälliger Messwert
              </span>
            </div>
          </div>
        </div>
      </ViewerPanel>

      <ViewerPanel
        actions={
          <label className="flex items-center gap-2 text-xs">
            Art
            <SelectInput
              className="h-8 w-auto"
              onChange={(event) => {
                setFilter(event.target.value as "all" | IssueKind);
              }}
              value={filter}
            >
              <option value="all">Alle Auffälligkeiten</option>
              <option value="gap">Messlücke</option>
              <option value="suspect">Verdächtiger Messwert</option>
              <option value="conflict">Quellenkonflikt</option>
              <option value="reset">Zähler zurückgesetzt</option>
              <option value="rejected">Abgewiesene Daten</option>
              <option value="lag">Verzögerte Auswertung</option>
            </SelectInput>
          </label>
        }
        description={`${String(filtered.length)} Auffälligkeiten im gewählten Zeitraum`}
        flush
        title="Aufgefallene Messwerte"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Art</TableHead>
              <TableHead>Zeitpunkt</TableHead>
              <TableHead>Datenquelle</TableHead>
              <TableHead>Details</TableHead>
              <TableHead>Aktion</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5}>
                  Keine Auffälligkeiten für diesen Filter.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((issue) => (
                <TableRow key={`${issue.kind}-${String(issue.date)}-${issue.time}`}>
                  <TableCell>
                    <Badge
                      variant={issue.kind === "suspect" ? "fault" : "warning"}
                    >
                      {issue.label}
                    </Badge>
                  </TableCell>
                  <TableCell>{`${String(issue.date)}.12.2026 · ${issue.time}`}</TableCell>
                  <TableCell>{issue.source}</TableCell>
                  <TableCell>{issue.detail}</TableCell>
                  <TableCell>
                    {issue.id ? (
                      <Button
                        onClick={() => {
                          setCorrectionId(issue.id ?? "");
                          setCorrectionPower("");
                          setDetailsOpen(true);
                        }}
                        size="sm"
                        variant="outline"
                      >
                        Prüfen
                      </Button>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </ViewerPanel>

      <details
        className="rounded-lg border border-border bg-card px-4 py-3 text-sm"
        onToggle={(event) => {
          setDetailsOpen(event.currentTarget.open);
        }}
        open={detailsOpen}
      >
        <summary className="cursor-pointer font-semibold">
          Messwert korrigieren
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          Eine Korrektur wird mit Begründung dokumentiert. Die Demo simuliert die
          Änderung.
        </p>
        <form
          className="mt-3 flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const issue = issues.find((item) => item.id === correctionId);
            if (issue) {
              setIssues((current) =>
                current.map((item) =>
                  item.id === correctionId
                    ? { ...item, corrected: true }
                    : item,
                ),
              );
              setStatus("Demo-Korrektur gespeichert.");
            } else {
              setStatus("Messwert-ID in der Demo nicht gefunden.");
            }
          }}
        >
          <FieldGrid columns={2}>
            <Field>
              <FieldLabel htmlFor="correction-id">Messwert-ID</FieldLabel>
              <Input
                id="correction-id"
                onChange={(event) => {
                  setCorrectionId(event.target.value);
                }}
                placeholder="z. B. obs-1512"
                required
                value={correctionId}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="correction-version">
                Erwartete Version
              </FieldLabel>
              <Input
                defaultValue="1"
                id="correction-version"
                min={1}
                required
                type="number"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="correction-power">
                Erzeugungsleistung (W)
              </FieldLabel>
              <Input
                id="correction-power"
                min={0}
                onChange={(event) => {
                  setCorrectionPower(event.target.value);
                }}
                required
                type="number"
                value={correctionPower}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="correction-reason">Begründung</FieldLabel>
              <Input
                id="correction-reason"
                onChange={(event) => {
                  setReason(event.target.value);
                }}
                placeholder="Grund der Korrektur"
                required
                value={reason}
              />
            </Field>
          </FieldGrid>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit">Korrektur speichern</Button>
            {status ? (
              <span className="text-sm text-success" role="status">
                {status}
              </span>
            ) : null}
          </div>
        </form>
      </details>
    </div>
  );
}
