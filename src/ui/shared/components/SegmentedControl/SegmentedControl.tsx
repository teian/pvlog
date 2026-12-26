import { ToggleGroup, ToggleGroupItem } from "@/shared/components";

/** One choice of a segmented single-select control. */
export interface SegmentOption<T extends string> {
  /** Stable value submitted when the option is chosen. */
  value: T;
  /** Visible option label. */
  label: string;
}

/**
 * Accessible single-choice control built on the shared shadcn ToggleGroup.
 *
 * @param props - Control properties.
 * @param props.ariaLabel - Accessible group name.
 * @param props.onValueChange - Called with the selected value.
 * @param props.options - Available choices in display order.
 * @param props.value - Currently selected value.
 * @returns The segmented control.
 */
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
          className="h-8 min-w-0 rounded-sm px-3 py-1.5 text-xs text-foreground/80 data-[state=on]:bg-card data-[state=on]:text-primary data-[state=on]:shadow-sm"
          key={option.value}
          value={option.value}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
