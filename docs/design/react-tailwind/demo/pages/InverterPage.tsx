import {
  Badge,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { SegmentedControl } from "../../components/SegmentedControl";
import { SelectInput } from "../../components/SelectInput";
import { StatsGrid } from "../../components/StatsGrid";
import { ViewerPanel } from "../../components/ViewerPanel";
import { MpptChart, type MpptMode } from "../charts/MpptChart";
import { systemInverters, type DemoSystem } from "../systems";
import {
  NOW,
  addDays,
  dailyEnergy,
  dailyReadings,
  dateString,
  de,
} from "../time";
import { SEASON_YEARS } from "../fleet";
import { stringConfigSummary } from "../../utils/stringConfig";

interface InverterReadingRow {
  label: string;
  ac: number;
  energy: number;
  trackers: {
    number: number;
    stringName: string;
    color?: string;
    power: number;
    voltage: number;
    current: number;
  }[];
}

function inverterRows(
  device: DemoSystem["devices"][number],
  date: Date,
): InverterReadingRow[] {
  const share = Number(device.share ?? 0);
  return dailyReadings(date, 1, NOW).map((row, index) => {
    const ac = row.power * share;
    const dc = ac / 0.96;
    return {
      label: row.label,
      ac,
      energy: row.cumulative * share,
      trackers: device.trackers.map((tracker, trackerIndex) => {
        const power = dc * Number(tracker.share ?? 0);
        const voltage =
          power > 0
            ? Math.round(
                310 +
                  trackerIndex * 48 +
                  12 * Math.sin(index * 0.22 + trackerIndex),
              )
            : 0;
        return {
          number: tracker.number,
          stringName: tracker.stringName,
          ...(tracker.color ? { color: tracker.color } : {}),
          power,
          voltage,
          current: voltage > 0 ? power / voltage : 0,
        };
      }),
    };
  });
}

/** Inverter detail page with per-MPPT chart, AC phases, hardware and events. */
export function InverterPage({
  system,
  deviceId,
  date,
  onDeviceChange,
  onDateChange,
  onOpenData,
  onOpenSettings,
}: {
  system: DemoSystem;
  deviceId: string;
  date: Date;
  onDeviceChange: (id: string) => void;
  onDateChange: (date: Date) => void;
  onOpenData: (deviceId: string, date: Date) => void;
  onOpenSettings: () => void;
}) {
  const inverters = systemInverters(system);
  const device =
    inverters.find((item) => item.id === deviceId) ?? inverters[0];
  if (!device) return null;
  const [mpptMode, setMpptMode] = useState<MpptMode>("power");
  const [pointIndex, setPointIndex] = useState(33);
  const rows = inverterRows({ ...device, share: Number(device.share ?? 0) * system.ratio }, date);
  const row = rows[Math.min(pointIndex, rows.length - 1)] ?? rows[0];
  if (!row) return null;
  const peak = Math.max(...rows.map((item) => item.ac), 0);
  const energy = rows[rows.length - 1]?.energy ?? 0;
  const phases = device.phases ?? 1;
  const totalYield = SEASON_YEARS.reduce((sum, year) => {
    const first = new Date(year, 0, 1, 12);
    const last = new Date(year, 11, 31, 12);
    for (let day = first; day <= last && day <= date; day = addDays(day, 1)) {
      sum +=
        (dailyEnergy(day) ?? 0) *
        Number(device.share ?? 0) *
        system.ratio;
    }
    return sum;
  }, 0);
  const hardware: [string, string][] = [
    ["Firmware", device.firmware || "—"],
    ["Betriebszeit", "18.420 h"],
    ["Einspeisezeit", "11.207 h"],
    ["Gerätetemperatur", "28 °C"],
    ["Netzrelais", "Verbunden"],
    ["Signalstärke", "Nicht verfügbar"],
    ["Batterie", "Keine Batterie-Messwerte"],
    ["Gesamtertrag im Demo-Zeitraum", `${de(totalYield, 1)} kWh`],
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex items-center gap-2 text-xs">
            Wechselrichter
            <SelectInput
              className="h-8 w-auto"
              onChange={(event) => {
                onDeviceChange(event.target.value);
                setPointIndex(33);
              }}
              value={device.id}
            >
              {inverters.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="flex items-center gap-2 text-xs">
            Datum
            <Input
              className="h-8 w-auto"
              max={dateString(NOW)}
              onChange={(event) => {
                onDateChange(new Date(`${event.target.value}T12:00:00`));
              }}
              type="date"
              value={dateString(date)}
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              onOpenData(device.id, date);
            }}
            size="sm"
            variant="outline"
          >
            Ertragsverlauf dieses Wechselrichters
          </Button>
          <Button
            onClick={() => {
              onOpenData("all", date);
            }}
            size="sm"
            variant="outline"
          >
            Zur Gesamtanlage
            <ChevronRightIcon data-icon="inline-end" />
          </Button>
        </div>
      </div>

      <ViewerPanel
        actions={<Badge variant="success">Messwerte erfasst</Badge>}
        description={`Seriennummer ${device.serial} (Demo) · ${String(device.trackers.length)} MPPTs · gemeinsamer Logger (API)`}
        title={device.name}
      >
        <StatsGrid
          items={[
            {
              label: "Erzeugte AC-Energie",
              value: de(energy, 3),
              unit: "kWh",
              detail: "Tagesertrag",
              accent: true,
            },
            {
              label: "AC-Spitzenleistung",
              value: de(peak, 0),
              unit: "W",
              detail: "Gemessene Beispielwerte",
            },
            {
              label: "Zugeordnete PV-Leistung",
              value: de(Number(device.capacityKw || 0), 2),
              unit: "kWp",
              detail: "Installierte Modulleistung",
            },
            {
              label: "MPPT-Eingänge",
              value: String(device.trackers.length),
              detail: `${String(device.trackers.filter((tracker) => tracker.stringName).length)} mit String-Zuordnung`,
            },
          ]}
        />
      </ViewerPanel>

      <div className="grid gap-3 xl:grid-cols-2">
        <ViewerPanel
          actions={
            <SegmentedControl
              ariaLabel="MPPT-Messgröße"
              onValueChange={setMpptMode}
              options={[
                { value: "power", label: "Leistung" },
                { value: "voltage", label: "Spannung" },
                { value: "current", label: "Strom" },
              ]}
              value={mpptMode}
            />
          }
          description="Gleichstrom am Eingang des Wechselrichters"
          flush
          title="MPPT-Messwerte"
        >
          <div className="flex flex-col gap-3 px-4 py-3">
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              {device.trackers.map((tracker) => (
                <span className="inline-flex items-center gap-1.5" key={tracker.number}>
                  <i
                    className="inline-block size-2.5 rounded-sm"
                    style={{
                      background: tracker.color ?? "var(--primary)",
                    }}
                  />
                  MPPT {tracker.number}
                  {tracker.stringName ? ` · ${tracker.stringName}` : ""}
                </span>
              ))}
            </div>
            <MpptChart mode={mpptMode} rows={rows} selectedIndex={pointIndex} />
            <label className="flex items-center gap-2 text-xs">
              Messzeitpunkt
              <input
                className="min-w-24 flex-1 accent-primary"
                max={rows.length - 1}
                min={0}
                onChange={(event) => {
                  setPointIndex(Number(event.target.value));
                }}
                type="range"
                value={pointIndex}
              />
              <strong>{row.label} Uhr</strong>
            </label>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>MPPT / String</TableHead>
                <TableHead>DC-Leistung</TableHead>
                <TableHead>DC-Spannung</TableHead>
                <TableHead>DC-Strom</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {row.trackers.map((tracker) => {
                const config = device.trackers.find(
                  (item) => item.number === tracker.number,
                )?.stringConfig;
                return (
                  <TableRow key={tracker.number}>
                    <TableCell className="whitespace-normal">
                      <strong>MPPT {tracker.number}</strong>
                      <span className="block text-xs text-muted-foreground">
                        {tracker.stringName || "Nicht zugeordnet"}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {stringConfigSummary(config ?? null) ||
                          "Stringkonfiguration nicht hinterlegt (optional)"}
                      </span>
                    </TableCell>
                    <TableCell>{de(tracker.power, 0)} W</TableCell>
                    <TableCell>{de(tracker.voltage, 0)} V</TableCell>
                    <TableCell>{de(tracker.current, 2)} A</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </ViewerPanel>

        <ViewerPanel
          actions={<Badge variant="success">Netz verbunden</Badge>}
          description="Wechselstrom am ausgewählten Messzeitpunkt"
          title="AC-Ausgang und Netz"
        >
          <div className="mb-3 flex flex-wrap gap-5">
            <div>
              <span className="text-xs text-muted-foreground">AC-Leistung</span>
              <strong className="block text-xl">{de(row.ac, 0)} W</strong>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Energie heute</span>
              <strong className="block text-xl">{de(row.energy, 3)} kWh</strong>
            </div>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Phase</TableHead>
                <TableHead>Leistung</TableHead>
                <TableHead>Spannung</TableHead>
                <TableHead>Strom</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 3 }, (_, index) => {
                const available = index < phases;
                const power = row.ac / phases;
                const voltage = 230 + index;
                return (
                  <TableRow key={index}>
                    <TableCell>L{index + 1}</TableCell>
                    <TableCell>{available ? `${de(power, 0)} W` : "—"}</TableCell>
                    <TableCell>{available ? `${String(voltage)} V` : "—"}</TableCell>
                    <TableCell>
                      {available ? `${de(power / voltage, 2)} A` : "—"}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="mt-2 flex flex-col gap-1 text-xs">
            <div className="flex justify-between border-b border-border py-2">
              <span>Netzfrequenz</span>
              <strong>50,01 Hz</strong>
            </div>
            <div className="flex justify-between py-2">
              <span>Netzbezug / Einspeisung</span>
              <span className="text-muted-foreground">Nicht gemessen</span>
            </div>
          </div>
        </ViewerPanel>

        <ViewerPanel
          actions={
            <Button onClick={onOpenSettings} size="sm" variant="outline">
              Zuordnung bearbeiten
            </Button>
          }
          description="Betriebsdaten des Wechselrichters"
          title="Geräteinformationen"
        >
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
            {hardware.map(([label, value]) => (
              <div className="flex flex-col gap-1" key={label}>
                <span className="text-muted-foreground">{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
        </ViewerPanel>

        <ViewerPanel
          description="Geräteereignisse am ausgewählten Tag (Demo)"
          title="Ereignisse"
        >
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <strong>Netzüberwachung aktiv</strong>
                <p className="text-muted-foreground">
                  09:05 · Gerätestatus (Demo)
                </p>
              </div>
              <Badge variant="success">Information</Badge>
            </div>
            <strong>Keine offenen Gerätewarnungen</strong>
          </div>
        </ViewerPanel>
      </div>

      <details className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-semibold">
          Wie werden Werte zugeordnet?
        </summary>
        <p className="mt-2 text-xs text-muted-foreground">
          Jeder Wechselrichter besitzt eine eindeutige Geräteidentität
          (Seriennummer). MPPT-Nummern stammen vom Gerät und bleiben unverändert.
          String-Namen beschreiben die Zuordnung in der Anlage. Die AC-Leistung
          und die Tageserträge der Wechselrichter ergeben die Erzeugung der
          Gesamtanlage. DC-Leistung der MPPTs wird separat angezeigt.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Die Stringkonfiguration ist optional. Module, Anzahl, Ausrichtung,
          Neigung und Verschattung werden in den Anlagenkomponenten hinterlegt
          und den MPPT-Eingängen zugeordnet.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Batterie, Netzbezug, Einspeisung und Anlagenverbrauch erscheinen nur
          bei vorhandenen Messwerten. Alle hier angezeigten Messungen sind
          illustrative Beispieldaten.
        </p>
      </details>
    </div>
  );
}

