import { cn } from "@/shared/lib/utils";
import type { ReactNode } from "react";

/** Responsive form grid that switches from one to two to three/four columns. */
export function FieldGrid({
  children,
  columns = 3,
  className,
}: {
  children: ReactNode;
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  const responsive =
    columns === 2
      ? "sm:grid-cols-2"
      : columns === 4
        ? "sm:grid-cols-2 xl:grid-cols-4"
        : "sm:grid-cols-2 xl:grid-cols-3";
  return (
    <div className={cn("grid gap-3", responsive, className)}>{children}</div>
  );
}
