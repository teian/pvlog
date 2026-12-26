import {
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { useState, type ReactNode } from "react";
import { EquipmentEditor } from "../components/EquipmentEditor";
import { FieldGrid } from "../components/FieldGrid";
import { SelectInput } from "../components/SelectInput";
import {
  SettingsLayout,
  type SettingsSection,
} from "../components/SettingsLayout";
import type { DeviceConfig } from "../types";
import {
  DEVICE_KIND_LABELS,
  hasStringConfig,
} from "../utils/stringConfig";
import { capacityFromDevices, systemInverters, type DemoSystem } from "./systems";

export const SYSTEM_SETTING_SECTIONS: SettingsSection[] = [
  {
    key: "general",
    title: "Allgemein",
    description: "Stammdaten und Standort deiner Anlage.",
  },
  {
    key: "sources",
    title: "Datenquellen",
    description:
      "Datenübertragung, Logger und Zuordnung zu den Wechselrichtern.",
  },
  {
    key: "equipment",
    title: "Anlagenkomponenten",
    description:
      "Wechselrichter, MPPT-Eingänge, Strings und optionale Modulangaben.",
  },
  {
    key: "channels",
    title: "Messkanäle",
    description: "Zuordnung der empfangenen Messwerte.",
  },
  {
    key: "tariffs",
    title: "Tarife",
    description: "Einspeisevergütung und Stromkosten.",
  },
  {
    key: "sharing",
    title: "Freigaben",
    description: "Lege fest, wer die Anlagendaten sehen darf.",
  },
];

const CHANNEL_ROWS = [
  ["Erzeugungsleistung", "W", "Aktiv"],
  ["Erzeugungsenergie", "Wh", "Aktiv"],
  ["Temperatur", "°C", "Wettermodell"],
  ["Netz und Verbrauch", "—", "Keine Messwerte"],
] as const;

function parseNumberInput(raw: string): number | "" {
  if (raw.trim() === "") return "";
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : "";
}

/** Six-section settings workspace shared by the plant settings tab and the Anlagen page. */
export function SystemSettingsPanel({
  system,
  sectionKey,
  onSectionChange,
  onChange,
  header,
}: {
  system: DemoSystem;
  sectionKey: string;
  onSectionChange: (key: string) => void;
  onChange: (next: DemoSystem) => void;
  header?: ReactNode;
}) {
  const [saved, setSaved] = useState("");
  const patch = (next: Partial<DemoSystem>) => {
    setSaved("");
    onChange({ ...system, ...next });
  };
  const updateDevices = (devices: DeviceConfig[]) => {
    const next = { ...system, devices };
    const derived = capacityFromDevices(next);
    patch({
      devices,
      capacity: derived ?? system.capacity,
    });
  };
  const configuredCount = systemInverters(system).reduce(
    (sum, device) =>
      sum +
      device.trackers.filter((tracker) =>
        hasStringConfig(tracker.stringConfig),
      ).length,
    0,
  );
  const inverterCount = systemInverters(system).length;
  const trackerCount = systemInverters(system).reduce(
    (sum, device) => sum + device.trackers.length,
    0,
  );

  const content = (() => {
    if (sectionKey === "general") {
      return (
        <FieldGrid columns={3}>
          <Field>
            <FieldLabel htmlFor="sys-name">Anlagenname</FieldLabel>
            <Input
              id="sys-name"
              onChange={(event) => {
                patch({ name: event.target.value });
              }}
              required
              value={system.name}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sys-description">Beschreibung</FieldLabel>
            <Input
              id="sys-description"
              onChange={(event) => {
                patch({ description: event.target.value });
              }}
              placeholder="z. B. PV-Anlage mit 2 Wechselrichtern"
              value={system.description}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sys-location">Standort</FieldLabel>
            <Input
              id="sys-location"
              onChange={(event) => {
                patch({ location: event.target.value });
              }}
              placeholder="Ort oder Region"
              value={system.location}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sys-timezone">Zeitzone</FieldLabel>
            <Input
              id="sys-timezone"
              onChange={(event) => {
                patch({ timezone: event.target.value });
              }}
              required
              value={system.timezone}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sys-commissioning">
              Inbetriebnahme
            </FieldLabel>
            <Input
              id="sys-commissioning"
              onChange={(event) => {
                patch({ commissioning: event.target.value });
              }}
              type="date"
              value={system.commissioning}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sys-capacity">
              Installierte Leistung (kWp)
            </FieldLabel>
            <Input
              id="sys-capacity"
              min={0}
              onChange={(event) => {
                const value = parseNumberInput(event.target.value);
                patch({ capacity: value === "" ? null : value });
              }}
              placeholder="z. B. 9,9"
              step="0.01"
              type="number"
              value={system.capacity === null ? "" : String(system.capacity)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sys-interval">
              Meldeintervall (Sekunden)
            </FieldLabel>
            <Input
              id="sys-interval"
              min={1}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (Number.isFinite(next) && next > 0) patch({ interval: next });
              }}
              type="number"
              value={system.interval}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sys-lifecycle">Anlagenstatus</FieldLabel>
            <SelectInput
              id="sys-lifecycle"
              onChange={(event) => {
                patch({ archived: event.target.value === "archived" });
              }}
              value={system.archived ? "archived" : "active"}
            >
              <option value="active">Aktiv</option>
              <option value="archived">Archiviert</option>
            </SelectInput>
          </Field>
        </FieldGrid>
      );
    }
    if (sectionKey === "sources") {
      return (
        <div className="flex flex-col gap-4">
          <FieldGrid columns={4}>
            <Field>
              <FieldLabel htmlFor="sys-transmission">
                Datenübertragung
              </FieldLabel>
              <SelectInput
                id="sys-transmission"
                onChange={(event) => {
                  const source = event.target
                    .value as DemoSystem["source"];
                  patch({ source });
                }}
                value={system.source}
              >
                <option value="API-Push">
                  Automatische Datenübertragung (API)
                </option>
                <option value="Historischer Import">
                  Historische Daten importieren
                </option>
                <option value="">Später einrichten</option>
              </SelectInput>
            </Field>
            <Field>
              <FieldLabel htmlFor="sys-profile">
                Logger-Profil (optional)
              </FieldLabel>
              <SelectInput
                id="sys-profile"
                onChange={(event) => {
                  patch({
                    sourceProfile: event.target
                      .value as DemoSystem["sourceProfile"],
                  });
                }}
                value={system.sourceProfile}
              >
                <option value="generic">Generisch (HTTP/API)</option>
                <option value="smalog">smalog</option>
                <option value="sbfspot">SBFspot</option>
              </SelectInput>
            </Field>
            <Field>
              <FieldLabel htmlFor="sys-logger">Logger-Name</FieldLabel>
              <Input
                id="sys-logger"
                onChange={(event) => {
                  patch({ loggerName: event.target.value });
                }}
                value={system.loggerName}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="sys-shared-logger">
                Logger-Verbindung
              </FieldLabel>
              <div className="flex h-9 items-center gap-2">
                <Switch
                  checked={system.sharedLogger}
                  id="sys-shared-logger"
                  onCheckedChange={(sharedLogger) => {
                    patch({ sharedLogger });
                  }}
                  size="sm"
                />
                <label className="text-sm" htmlFor="sys-shared-logger">
                  Gemeinsam für alle Wechselrichter
                </label>
              </div>
            </Field>
          </FieldGrid>
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-foreground">Geräte</h3>
            {system.devices.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Noch keine Wechselrichter erfasst.
              </p>
            ) : (
              system.devices.map((device) => {
                const configured =
                  device.kind === "inverter"
                    ? `${device.trackers.length} MPPTs · ${device.trackers.filter((tracker) => hasStringConfig(tracker.stringConfig)).length} Stringkonfigurationen`
                    : DEVICE_KIND_LABELS[device.kind];
                return (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                    key={device.id}
                  >
                    <div>
                      <strong className="text-sm">{device.name}</strong>
                      <p className="text-xs text-muted-foreground">
                        {device.serial ? `Seriennummer ${device.serial} · ` : ""}
                        {configured}
                      </p>
                    </div>
                    <Badge variant="success">Aktiv</Badge>
                  </div>
                );
              })
            )}
          </div>
        </div>
      );
    }
    if (sectionKey === "equipment") {
      return (
        <div className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            Die Anlage aggregiert die AC-Erträge der Wechselrichter. Die
            MPPT-Eingänge werden den Strings zugeordnet. Modul- und Stringdaten
            sind optional.
          </p>
          <EquipmentEditor
            devices={system.devices}
            onChange={updateDevices}
          />
        </div>
      );
    }
    if (sectionKey === "channels") {
      return (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Messkanal</TableHead>
              <TableHead>Einheit</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {CHANNEL_ROWS.map(([label, unit, status]) => (
              <TableRow key={label}>
                <TableCell>{label}</TableCell>
                <TableCell>{unit}</TableCell>
                <TableCell>{status}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      );
    }
    if (sectionKey === "tariffs") {
      return (
        <FieldGrid columns={3}>
          <Field>
            <FieldLabel htmlFor="sys-feed-in">
              Einspeisevergütung (€/kWh)
            </FieldLabel>
            <Input
              id="sys-feed-in"
              min={0}
              onChange={(event) => {
                patch({
                  tariffs: {
                    ...system.tariffs,
                    feedIn: event.target.value,
                  },
                });
              }}
              step="0.001"
              type="number"
              value={system.tariffs.feedIn}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sys-consumption">
              Strombezug (€/kWh)
            </FieldLabel>
            <Input
              id="sys-consumption"
              min={0}
              onChange={(event) => {
                patch({
                  tariffs: {
                    ...system.tariffs,
                    consumption: event.target.value,
                  },
                });
              }}
              step="0.001"
              type="number"
              value={system.tariffs.consumption}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sys-tariff-valid">Gültig ab</FieldLabel>
            <Input
              id="sys-tariff-valid"
              onChange={(event) => {
                patch({
                  tariffs: {
                    ...system.tariffs,
                    validFrom: event.target.value,
                  },
                });
              }}
              type="date"
              value={system.tariffs.validFrom}
            />
          </Field>
        </FieldGrid>
      );
    }
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Switch
            checked={system.sharing}
            id="sys-sharing"
            onCheckedChange={(sharing) => {
              patch({ sharing });
            }}
            size="sm"
          />
          <label className="text-sm" htmlFor="sys-sharing">
            Anlage öffentlich anzeigen
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          Private Anlagen sind nur für berechtigte Benutzer sichtbar.
        </p>
      </div>
    );
  })();

  return (
    <SettingsLayout
      activeKey={sectionKey}
      header={
        header ?? (
          <Badge variant={system.archived ? "outline" : "success"}>
            {system.name}
          </Badge>
        )
      }
      onSelect={(key) => {
        setSaved("");
        onSectionChange(key);
      }}
      sections={SYSTEM_SETTING_SECTIONS}
    >
      <div className="flex flex-col gap-4">
        {sectionKey === "equipment" ? (
          <p className="text-xs text-muted-foreground">
            {inverterCount} Wechselrichter · {trackerCount} MPPTs ·{" "}
            {configuredCount} Stringkonfigurationen
          </p>
        ) : null}
        {content}
        {sectionKey !== "channels" ? (
          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <Button
              onClick={() => {
                setSaved("Änderungen in der Demo gespeichert.");
              }}
              type="button"
            >
              Änderungen speichern
            </Button>
            {saved ? (
              <span className="text-sm text-success" role="status">
                {saved}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </SettingsLayout>
  );
}
