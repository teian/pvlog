import {
  Button,
  Field,
  FieldLabel,
  Input,
} from "@/shared/components";
import { useState } from "react";
import { EquipmentEditor } from "../../components/EquipmentEditor";
import { FieldGrid } from "../../components/FieldGrid";
import { WizardShell } from "../../components/WizardShell";
import type { DeviceConfig } from "../../types";
import { hasStringConfig } from "../../utils/stringConfig";
import {
  capacityFromDevices,
  createBlankSystem,
  type DemoSystem,
} from "../systems";

const STEPS = [
  { key: "system", title: "Anlage" },
  { key: "inverter", title: "Wechselrichter" },
] as const;

type StepKey = (typeof STEPS)[number]["key"];

function parseNumberInput(raw: string): number | "" {
  if (raw.trim() === "") return "";
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : "";
}

/** Two-step system creation wizard: Anlage and Wechselrichter only. */
export function WizardPage({
  onCreate,
  onCancel,
}: {
  onCreate: (system: DemoSystem) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<DemoSystem>(createBlankSystem);
  const [step, setStep] = useState<StepKey>("system");
  const [discovery, setDiscovery] = useState<"manual" | "auto">("manual");
  const [error, setError] = useState("");
  const patch = (next: Partial<DemoSystem>) => {
    setDraft((current) => ({ ...current, ...next }));
    setError("");
  };
  const updateDevices = (devices: DeviceConfig[]) => {
    patch({ devices });
  };
  const inverters = draft.devices.filter((device) => device.kind === "inverter");
  const trackerCount = inverters.reduce(
    (sum, device) => sum + device.trackers.length,
    0,
  );
  const configuredStrings = inverters.reduce(
    (sum, device) =>
      sum +
      device.trackers.filter((tracker) =>
        hasStringConfig(tracker.stringConfig),
      ).length,
    0,
  );
  const choiceClass = (active: boolean) =>
    active
      ? "flex cursor-pointer items-start gap-2.5 rounded-md border border-primary bg-accent/60 p-3 text-sm"
      : "flex cursor-pointer items-start gap-2.5 rounded-md border border-border p-3 text-sm transition-colors hover:bg-muted/30";

  return (
    <WizardShell currentStep={step} steps={[...STEPS]}>
      {step === "system" ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.name.trim()) {
              setError("Bitte gib einen Anlagennamen ein.");
              return;
            }
            setStep("inverter");
          }}
        >
          <h2 className="text-base font-semibold text-foreground">Stammdaten</h2>
          <FieldGrid columns={3}>
            <Field>
              <FieldLabel htmlFor="wiz-name">Anlagenname</FieldLabel>
              <Input
                id="wiz-name"
                onChange={(event) => {
                  patch({ name: event.target.value });
                }}
                placeholder="Meine PV-Anlage"
                required
                value={draft.name}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="wiz-description">Beschreibung</FieldLabel>
              <Input
                id="wiz-description"
                onChange={(event) => {
                  patch({ description: event.target.value });
                }}
                placeholder="z. B. PV-Anlage mit 2 Wechselrichtern"
                value={draft.description}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="wiz-location">Standort</FieldLabel>
              <Input
                id="wiz-location"
                onChange={(event) => {
                  patch({ location: event.target.value });
                }}
                placeholder="Ort oder Region"
                value={draft.location}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="wiz-capacity">
                Installierte Leistung (kWp, optional)
              </FieldLabel>
              <Input
                id="wiz-capacity"
                min={0}
                onChange={(event) => {
                  const value = parseNumberInput(event.target.value);
                  patch({ capacity: value === "" ? null : value });
                }}
                placeholder="z. B. 10,5"
                step="0.01"
                type="number"
                value={draft.capacity === null ? "" : String(draft.capacity)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="wiz-timezone">Zeitzone</FieldLabel>
              <Input
                id="wiz-timezone"
                onChange={(event) => {
                  patch({ timezone: event.target.value });
                }}
                required
                value={draft.timezone}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="wiz-commissioning">Inbetriebnahme</FieldLabel>
              <Input
                id="wiz-commissioning"
                onChange={(event) => {
                  patch({ commissioning: event.target.value });
                }}
                type="date"
                value={draft.commissioning}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="wiz-interval">
                Meldeintervall (Sekunden)
              </FieldLabel>
              <Input
                id="wiz-interval"
                min={1}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (Number.isFinite(next) && next > 0)
                    patch({ interval: next });
                }}
                required
                type="number"
                value={draft.interval}
              />
            </Field>
          </FieldGrid>
          <p className="text-xs text-muted-foreground">
            Die Anlagenleistung wird später aus den zugeordneten Wechselrichtern
            abgeleitet, sofern deren PV-Leistung vollständig erfasst ist.
          </p>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button onClick={onCancel} type="button" variant="outline">
              Abbrechen
            </Button>
            <Button type="submit">Weiter</Button>
          </div>
        </form>
      ) : null}
      {step === "inverter" ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (discovery === "manual") {
              const serials = draft.devices
                .map((device) => device.serial.trim())
                .filter(Boolean);
              const invalid = draft.devices.some(
                (device) =>
                  !device.name.trim() ||
                  device.trackers.some(
                    (tracker) =>
                      !Number.isInteger(tracker.number) ||
                      tracker.number < 1 ||
                      tracker.number > 255,
                  ) ||
                  new Set(device.trackers.map((tracker) => tracker.number))
                    .size !== device.trackers.length,
              );
              if (invalid || new Set(serials).size !== serials.length) {
                setError(
                  "Bitte eindeutige Seriennummern und MPPT-Nummern je Wechselrichter verwenden.",
                );
                return;
              }
            }
            const next: DemoSystem = {
              ...draft,
              discover: discovery === "auto",
              source: "API-Push",
              sourceProfile: "generic",
              sharedLogger: true,
              devices:
                discovery === "auto"
                  ? draft.devices
                  : draft.devices.map((device) => ({
                      ...device,
                      source: "API-Push" as const,
                      profile: "generic" as const,
                    })),
            };
            const derived = capacityFromDevices(next);
            onCreate({
              ...next,
              capacity: derived ?? next.capacity,
            });
          }}
        >
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Welche Wechselrichter gehören zur Anlage?
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Jeder Wechselrichter liefert eigene Messwerte. MPPTs werden über
              ihre Gerätenummer zugeordnet. Modul- und Stringdaten sind optional.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className={choiceClass(discovery === "manual")}>
              <input
                checked={discovery === "manual"}
                className="mt-0.5 accent-primary"
                name="discovery"
                onChange={() => {
                  setDiscovery("manual");
                }}
                type="radio"
              />
              <span>
                <strong className="block text-sm font-semibold">
                  Wechselrichter manuell erfassen
                </strong>
                <span className="text-xs text-muted-foreground">
                  Gerätedaten, MPPT-Nummern und optionale Stringkonfiguration
                  eingeben.
                </span>
              </span>
            </label>
            <label className={choiceClass(discovery === "auto")}>
              <input
                checked={discovery === "auto"}
                className="mt-0.5 accent-primary"
                name="discovery"
                onChange={() => {
                  setDiscovery("auto");
                }}
                type="radio"
              />
              <span>
                <strong className="block text-sm font-semibold">
                  Automatisch beim Datenempfang erkennen
                </strong>
                <span className="text-xs text-muted-foreground">
                  PVLog ordnet übermittelte Seriennummern und MPPT-Nummern zuerst
                  als erkannte Geräte zu.
                </span>
              </span>
            </label>
          </div>
          {discovery === "manual" ? (
            <EquipmentEditor
              devices={draft.devices}
              onChange={updateDevices}
            />
          ) : (
            <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
              Wechselrichter und MPPT-Eingänge werden beim ersten Datenempfang
              erkannt.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Modul- und Stringdaten (Module, Anzahl, Ausrichtung, Neigung,
            Verschattung) sind optional und können hier oder später unter
            Einstellungen → Anlagenkomponenten ergänzt werden.
          </p>
          <p className="text-xs text-muted-foreground">
            Messwerte werden immer über die API übertragen. Ein historischer
            Import kann später in den Einstellungen ergänzt werden.
          </p>
          <p className="text-xs text-muted-foreground">
            {String(inverters.length)} Wechselrichter · {String(trackerCount)}{" "}
            MPPTs · {String(configuredStrings)} Stringkonfigurationen
          </p>
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              onClick={() => {
                setStep("system");
              }}
              type="button"
              variant="outline"
            >
              Zurück
            </Button>
            <Button type="submit">Anlage hinzufügen</Button>
          </div>
        </form>
      ) : null}
    </WizardShell>
  );
}
