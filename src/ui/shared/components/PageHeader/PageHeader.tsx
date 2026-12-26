import type { ReactNode } from "react";

/** Page-level heading with the inline description used by the redesigned layout. */
export function PageHeader({
  title,
  description,
  actions,
  badge,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1 md:flex-row md:items-baseline md:gap-4">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
          {title}
        </h1>
        {description ? (
          <p className="text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions || badge ? (
        <div className="flex shrink-0 items-center gap-2">
          {badge}
          {actions}
        </div>
      ) : null}
    </header>
  );
}
