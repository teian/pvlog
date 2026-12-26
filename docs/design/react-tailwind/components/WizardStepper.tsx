import { cn } from "@/shared/lib/utils";
import { CheckIcon } from "lucide-react";

export interface WizardStepDefinition {
  key: string;
  title: string;
}

/** Four-step underline stepper used by the guided system setup. */
export function WizardStepper({
  steps,
  currentKey,
}: {
  steps: WizardStepDefinition[];
  currentKey: string;
}) {
  const currentIndex = steps.findIndex((step) => step.key === currentKey);
  return (
    <ol
      aria-label="Einrichtungsschritte"
      className="grid grid-cols-2 gap-x-2 gap-y-2 sm:grid-cols-4"
    >
      {steps.map((step, index) => {
        const active = index === currentIndex;
        const done = index < currentIndex;
        return (
          <li
            aria-current={active ? "step" : undefined}
            className={cn(
              "flex items-center gap-1.5 border-b-2 pb-2 text-xs text-muted-foreground sm:text-[13px]",
              active && "border-primary font-semibold text-primary",
              done && "border-success text-success",
            )}
            key={step.key}
          >
            <span
              aria-hidden="true"
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] text-muted-foreground",
                active && "text-primary",
                done && "text-success",
              )}
            >
              {done ? <CheckIcon className="size-3" /> : index + 1}
            </span>
            <span className="min-w-0 truncate">{step.title}</span>
          </li>
        );
      })}
    </ol>
  );
}
