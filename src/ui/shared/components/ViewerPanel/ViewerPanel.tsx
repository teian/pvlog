import { Card } from "@/shared/components";
import { cn } from "@/shared/lib/utils";
import type { ReactNode } from "react";

/** Bordered content panel with an optional toolbar-like header. */
export function ViewerPanel({
  title,
  description,
  actions,
  children,
  className,
  contentClassName,
  flush = false,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  flush?: boolean;
}) {
  const hasHeader = Boolean(title || description || actions);
  return (
    <Card className={cn("min-w-0 gap-0 overflow-hidden py-0", className)}>
      {hasHeader ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {title ? (
              <h2 className="text-base font-semibold text-foreground">
                {title}
              </h2>
            ) : null}
            {description ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>
          {actions ? (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </div>
      ) : null}
      <div
        className={cn(
          // The outer cells of a flush table line up with the panel header.
          flush
            ? "[&_:is(th,td):first-child]:pl-4 sm:[&_:is(th,td):first-child]:pl-5 [&_:is(th,td):last-child]:pr-4 sm:[&_:is(th,td):last-child]:pr-5"
            : "p-4 sm:p-5",
          contentClassName,
        )}
      >
        {children}
      </div>
    </Card>
  );
}
