import { MISSING_VALUE } from "@/shared/lib/format";
import { cn } from "@/shared/lib/utils";

export interface StatItem {
  label: string;
  value: string;
  unit?: string | undefined;
  detail?: string | undefined;
  accent?: boolean | undefined;
  valueClassName?: string | undefined;
}

/** Four-column KPI row with dividers on desktop and two columns on mobile. */
export function StatsGrid({ items }: { items: StatItem[] }) {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:[&>*+*]:border-l md:[&>*+*]:border-border md:[&>*+*]:pl-5">
      {items.map((item) => (
        <div className="flex min-w-0 flex-col" key={item.label}>
          <span className="text-xs text-muted-foreground">{item.label}</span>
          <strong
            className={cn(
              "mt-1 text-2xl leading-tight font-bold tracking-tight tabular-nums sm:text-[27px]",
              item.accent ? "text-brand-foreground" : "text-foreground",
              item.valueClassName,
            )}
          >
            {item.value}
            {item.unit && item.value !== MISSING_VALUE ? (
              <small className="ml-1 text-sm font-normal text-muted-foreground">
                {item.unit}
              </small>
            ) : null}
          </strong>
          {item.detail ? (
            <span className="mt-1 text-xs text-muted-foreground">
              {item.detail}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}
