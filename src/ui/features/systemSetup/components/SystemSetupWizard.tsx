import { SystemEquipmentEditor } from "@/features/systemManagement";
import { Button } from "@/shared/components";
import type { DataSource } from "@/entities/dataSource";
import { useCreateSystem } from "@/entities/system";
import { SetupDataSourceStep } from "@/features/systemSetup/components/SetupDataSourceStep";
import {
  SetupStepper,
  type SetupStep,
} from "@/features/systemSetup/components/SetupStepper";
import { SetupSystemStep } from "@/features/systemSetup/components/SetupSystemStep";
import { SetupVerifyStep } from "@/features/systemSetup/components/SetupVerifyStep";
import {
  createSystemInput,
  emptySetupSystemDraft,
} from "@/features/systemSetup/utils/setupValues";
import { SessionRequestError } from "@/shared/api/sessionRequest";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** Explains why a system could not be created in the user's language. */
function createError(error: unknown, t: TFunction): string | null {
  if (!error) return null;
  if (error instanceof SessionRequestError) {
    if (error.status === 403) return t("setup.system.errors.forbidden");
    if (error.status === 422)
      return t(`setup.system.errors.fields.${error.detail ?? ""}`, {
        defaultValue: t("setup.system.errors.invalid"),
      });
  }
  return t("setup.system.errors.unavailable");
}

/**
 * Guides from nothing to a system that verifiably receives data.
 *
 * The system exists as soon as the first step is submitted, so the later
 * steps can be skipped and resumed from the system's settings.
 *
 * @param props - Component properties.
 * @param props.onCancel - Leaves the setup before a system exists.
 * @param props.onFinished - Receives the system once the setup ends.
 * @param props.resumeSystemId - An existing system to resume with.
 * @returns The two-step guided setup, or the resumed data-source flow.
 */
export function SystemSetupWizard({
  resumeSystemId,
  onCancel,
  onFinished,
}: {
  resumeSystemId?: string;
  onCancel: () => void;
  onFinished: (systemId: string) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(emptySetupSystemDraft);
  const [systemId, setSystemId] = useState(resumeSystemId);
  const [step, setStep] = useState<SetupStep>(
    resumeSystemId ? "dataSource" : "system",
  );
  const [manual, setManual] = useState(true);
  const [dataSource, setDataSource] = useState<DataSource>();
  const create = useCreateSystem();

  return (
    <Card>
      <CardHeader className="gap-4">
        <div className="flex flex-col gap-1">
          <CardTitle>
            <h2>{t(`setup.steps.${step}`)}</h2>
          </CardTitle>
          <CardDescription>{t(`setup.descriptions.${step}`)}</CardDescription>
        </div>
        <SetupStepper current={step} legacy={Boolean(resumeSystemId)} />
      </CardHeader>
      <CardContent>
        {step === "system" ? (
          <SetupSystemStep
            draft={draft}
            errorMessage={createError(create.error, t)}
            onCancel={onCancel}
            onChange={(next) => {
              setDraft((current) => ({ ...current, ...next }));
            }}
            onSubmit={() => {
              create.mutate(
                createSystemInput(
                  draft,
                  Intl.DateTimeFormat().resolvedOptions().timeZone,
                ),
                {
                  onSuccess: (record) => {
                    setSystemId(record.id);
                    setStep("equipment");
                  },
                },
              );
            }}
            pending={create.isPending}
          />
        ) : null}
        {step === "equipment" && systemId ? (
          <div className="flex flex-col gap-4">
            <div className="grid gap-2 sm:grid-cols-2">
              {[true, false].map((choice) => (
                <label
                  aria-label={t(
                    choice ? "setup.equipment.manual" : "setup.equipment.auto",
                  )}
                  key={String(choice)}
                  className={
                    choice === manual
                      ? "flex cursor-pointer items-start gap-2 rounded-md border border-primary bg-accent/60 p-3 text-sm"
                      : "flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm"
                  }
                >
                  <input
                    type="radio"
                    name="discovery"
                    className="mt-1 accent-primary"
                    checked={manual === choice}
                    onChange={() => setManual(choice)}
                  />
                  <span>
                    <strong className="block">
                      {t(
                        choice
                          ? "setup.equipment.manual"
                          : "setup.equipment.auto",
                      )}
                    </strong>
                    <span className="text-xs text-muted-foreground">
                      {t(
                        choice
                          ? "setup.equipment.manualDescription"
                          : "setup.equipment.autoDescription",
                      )}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {manual ? (
              <SystemEquipmentEditor
                systemId={systemId}
                readOnly={false}
                detailed
                onSaved={() => onFinished(systemId)}
              />
            ) : (
              <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                {t("setup.equipment.autoDescription")}
              </p>
            )}
            {!manual ? (
              <div className="flex justify-end">
                <Button onClick={() => onFinished(systemId)}>
                  {t("setup.equipment.finish")}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        {step === "dataSource" && systemId ? (
          <SetupDataSourceStep
            onConnected={(source) => {
              setDataSource(source);
              setStep("verify");
            }}
            onSkip={() => {
              onFinished(systemId);
            }}
            systemId={systemId}
          />
        ) : null}
        {step === "verify" && systemId ? (
          <SetupVerifyStep
            dataSource={dataSource}
            onFinish={() => {
              onFinished(systemId);
            }}
            systemId={systemId}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
