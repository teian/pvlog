import { Card } from "@/shared/components";
import type { ReactNode } from "react";
import {
  WizardStepper,
  type WizardStepDefinition,
} from "./WizardStepper";

/** Wide, card-based frame for the guided setup and system forms. */
export function WizardShell({
  steps,
  currentStep,
  children,
}: {
  steps?: WizardStepDefinition[];
  currentStep?: string;
  children: ReactNode;
}) {
  return (
    <Card className="w-full max-w-[1600px] gap-0 overflow-hidden py-0">
      {steps && currentStep ? (
        <div className="border-b border-border px-4 pt-4 sm:px-5">
          <WizardStepper currentKey={currentStep} steps={steps} />
        </div>
      ) : null}
      <div className="p-4 sm:p-5">{children}</div>
    </Card>
  );
}
