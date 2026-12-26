import { ToggleGroup, ToggleGroupItem } from "@/shared/components";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

/** Accessible single-choice control built on the shared shadcn ToggleGroup primitive. */
export function SegmentedControl<T extends string>({
  ariaLabel,
  onValueChange,
  options,
  value,
}: {
  ariaLabel: string;
  onValueChange: (value: T) => void;
  options: SegmentOption<T>[];
  value: T;
}) {
  return (
    <ToggleGroup
      aria-label={ariaLabel}
      className="flex w-fit max-w-full flex-wrap rounded-md bg-muted p-0.5"
      onValueChange={(next) => {
        if (next) onValueChange(next as T);
      }}
      type="single"
      value={value}
    >
      {options.map((option) => (
        <ToggleGroupItem
          className="h-8 min-w-0 rounded-sm px-3 py-1.5 text-xs text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-primary data-[state=on]:shadow-sm"
          key={option.value}
          value={option.value}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
