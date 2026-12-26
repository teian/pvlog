/**
 * Explains below a report how its values are calculated.
 *
 * @param props - Component properties.
 * @param props.notes - Localized paragraphs.
 * @param props.title - Localized question or subject.
 * @returns A collapsed explanation.
 */
export function ReportNotes({
  notes,
  title,
}: {
  notes: string[];
  title: string;
}) {
  return (
    <details className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
      <summary className="cursor-pointer font-semibold">{title}</summary>
      {notes.map((note) => (
        <p className="mt-2 text-xs text-muted-foreground" key={note}>
          {note}
        </p>
      ))}
    </details>
  );
}
