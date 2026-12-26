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
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import {
  CONNECTOR_PROTOCOL_LABELS,
  DEMO_ACTION_TIMESTAMP,
  appendAuditEvent,
  nextDemoId,
  scopeCountLabel,
  type AdministrationSectionProps,
  type DemoConnector,
  type DemoConnectorPreset,
  type DemoConnectorProtocol,
  type DemoStatus,
} from "../administration";
import { SelectInput } from "../../components/SelectInput";
import { ViewerPanel } from "../../components/ViewerPanel";

const PRESETS: {
  key: DemoConnectorPreset;
  protocol: DemoConnectorProtocol;
  authorizationEndpoint: string;
  scopes: string[];
}[] = [
  {
    key: "Google",
    protocol: "oidc",
    authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    scopes: ["openid", "email", "profile"],
  },
  {
    key: "GitHub",
    protocol: "oauth2",
    authorizationEndpoint: "https://github.com/login/oauth/authorize",
    scopes: ["read:user", "user:email"],
  },
  {
    key: "Facebook",
    protocol: "oauth2",
    authorizationEndpoint: "https://www.facebook.com/v19.0/dialog/oauth",
    scopes: ["email", "public_profile"],
  },
  {
    key: "X",
    protocol: "oauth2",
    authorizationEndpoint: "https://x.com/i/oauth2/authorize",
    scopes: ["users.read"],
  },
  {
    key: "Generisch",
    protocol: "oidc",
    authorizationEndpoint: "https://identity.example.test/authorize",
    scopes: ["openid", "email"],
  },
];

/** Weather feed and authentication connector administration. */
export function AdministrationDataSourcesPanel({
  state,
  onChange,
}: AdministrationSectionProps) {
  const [weatherEndpoint, setWeatherEndpoint] = useState(
    state.weatherFeed.endpoint,
  );
  const [weatherSecret, setWeatherSecret] = useState(
    state.weatherFeed.credentialSecretRef,
  );
  const [weatherEnabled, setWeatherEnabled] = useState(state.weatherFeed.enabled);
  const [feedback, setFeedback] = useState<DemoStatus | null>(null);

  const [connectorName, setConnectorName] = useState("");
  const [connectorPreset, setConnectorPreset] =
    useState<DemoConnectorPreset>("Google");
  const [authorizationEndpoint, setAuthorizationEndpoint] = useState(
    PRESETS[0]?.authorizationEndpoint ?? "",
  );
  const [scopesInput, setScopesInput] = useState(
    PRESETS[0]?.scopes.join(", ") ?? "",
  );

  const applyPreset = (preset: DemoConnectorPreset) => {
    setConnectorPreset(preset);
    if (preset === "Generisch") return;
    const entry = PRESETS.find((item) => item.key === preset);
    if (!entry) return;
    setConnectorName(entry.key);
    setAuthorizationEndpoint(entry.authorizationEndpoint);
    setScopesInput(entry.scopes.join(", "));
  };

  const saveWeatherFeed = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (weatherEnabled && !weatherEndpoint.trim()) {
      setFeedback({
        tone: "error",
        message: "Bitte gib einen Endpunkt für die Wetterdatenquelle ein.",
      });
      return;
    }
    onChange((current) => ({
      ...current,
      weatherFeed: {
        enabled: weatherEnabled,
        endpoint: weatherEndpoint.trim(),
        credentialSecretRef: weatherSecret.trim(),
        updatedAt: DEMO_ACTION_TIMESTAMP,
      },
    }));
    setFeedback({
      tone: "success",
      message: "Wetterdatenquelle in der Demo gespeichert.",
    });
  };

  const createConnector = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = connectorName.trim();
    const endpoint = authorizationEndpoint.trim();
    const scopes = scopesInput
      .split(",")
      .map((scope) => scope.trim())
      .filter(Boolean);
    if (!name || !endpoint) {
      setFeedback({
        tone: "error",
        message: "Name und Autorisierungsendpunkt sind erforderlich.",
      });
      return;
    }
    const preset = PRESETS.find((item) => item.key === connectorPreset);
    const connector: DemoConnector = {
      id: nextDemoId("connector"),
      displayName: name,
      protocol: preset?.protocol ?? "oidc",
      preset: connectorPreset,
      enabled: false,
      authorizationEndpoint: endpoint,
      scopes,
    };
    onChange((current) =>
      appendAuditEvent(
        { ...current, connectors: [...current.connectors, connector] },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Anmelde-Connector erstellt",
          target: `Connector ${name}`,
          outcome: "succeeded",
        },
      ),
    );
    setConnectorName("");
    setFeedback({
      tone: "success",
      message: `Connector „${name}“ wurde in der Demo angelegt.`,
    });
  };

  const toggleConnector = (connector: DemoConnector) => {
    onChange((current) =>
      appendAuditEvent(
        {
          ...current,
          connectors: current.connectors.map((item) =>
            item.id === connector.id
              ? { ...item, enabled: !item.enabled }
              : item,
          ),
        },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: connector.enabled
            ? "Anmelde-Connector deaktiviert"
            : "Anmelde-Connector aktiviert",
          target: `Connector ${connector.displayName}`,
          outcome: "succeeded",
        },
      ),
    );
    setFeedback({
      tone: "success",
      message: `${connector.displayName} wurde ${
        connector.enabled ? "deaktiviert" : "aktiviert"
      }.`,
    });
  };

  const deleteConnector = (connector: DemoConnector) => {
    onChange((current) =>
      appendAuditEvent(
        {
          ...current,
          connectors: current.connectors.filter(
            (item) => item.id !== connector.id,
          ),
        },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Anmelde-Connector gelöscht",
          target: `Connector ${connector.displayName}`,
          outcome: "succeeded",
        },
      ),
    );
    setFeedback({
      tone: "success",
      message: `${connector.displayName} wurde in der Demo gelöscht.`,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <ViewerPanel
        actions={
          <Badge variant={weatherEnabled ? "success" : "outline"}>
            {weatherEnabled ? "Aktiv" : "Deaktiviert"}
          </Badge>
        }
        description="Provider-neutrale Wetterdaten für die Prognose."
        title="Wetterdatenquelle der Anlage"
      >
        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={saveWeatherFeed}
        >
          <div className="flex items-center justify-between gap-4 md:col-span-2">
            <FieldLabel htmlFor="admin-weather-enabled">
              Wetterdatenquelle aktivieren
            </FieldLabel>
            <Switch
              checked={weatherEnabled}
              id="admin-weather-enabled"
              onCheckedChange={(value) => {
                setWeatherEnabled(value);
              }}
            />
          </div>
          <Field>
            <FieldLabel htmlFor="admin-weather-endpoint">Endpunkt</FieldLabel>
            <Input
              id="admin-weather-endpoint"
              onChange={(event) => {
                setWeatherEndpoint(event.target.value);
              }}
              required={weatherEnabled}
              value={weatherEndpoint}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-weather-secret">
              Secret-Referenz
            </FieldLabel>
            <Input
              id="admin-weather-secret"
              onChange={(event) => {
                setWeatherSecret(event.target.value);
              }}
              value={weatherSecret}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-3 md:col-span-2">
            <Button type="submit">Einstellungen speichern</Button>
            <span className="text-xs text-muted-foreground">
              Zuletzt gespeichert: {state.weatherFeed.updatedAt}
            </span>
          </div>
        </form>
      </ViewerPanel>

      <ViewerPanel
        description="Konfigurierte Anmelde-Connectoren. Client-Secrets werden nicht angezeigt."
        flush
        title="Anmelde-Connectoren"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Connector</TableHead>
              <TableHead>Protokoll</TableHead>
              <TableHead>Berechtigungen</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Aktion</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {state.connectors.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5}>
                  Es sind keine externen Anmelde-Connectoren konfiguriert.
                </TableCell>
              </TableRow>
            ) : (
              state.connectors.map((connector) => (
                <TableRow key={connector.id}>
                  <TableCell>
                    <strong className="block text-sm">
                      {connector.displayName}
                    </strong>
                    <span className="block text-xs text-muted-foreground">
                      Vorlage: {connector.preset} ·{" "}
                      <span className="font-mono">
                        {connector.authorizationEndpoint}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">
                      {CONNECTOR_PROTOCOL_LABELS[connector.protocol]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {scopeCountLabel(connector.scopes.length)}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Switch
                        aria-label={`${connector.displayName} aktivieren`}
                        checked={connector.enabled}
                        onCheckedChange={() => {
                          toggleConnector(connector);
                        }}
                        size="sm"
                      />
                      <span className="text-xs">
                        {connector.enabled ? "Aktiv" : "Inaktiv"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Button
                      aria-label={`${connector.displayName} löschen`}
                      className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => {
                        deleteConnector(connector);
                      }}
                      size="icon"
                      type="button"
                      variant="outline"
                    >
                      <Trash2Icon aria-hidden="true" className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </ViewerPanel>

      <ViewerPanel
        description="Vorlagen für Google, GitHub, Facebook und X füllen die generischen OIDC-/OAuth2-Felder."
        title="Anmelde-Connector hinzufügen"
      >
        <form className="grid gap-4 md:grid-cols-2" onSubmit={createConnector}>
          <Field>
            <FieldLabel htmlFor="admin-connector-preset">Vorlage</FieldLabel>
            <SelectInput
              id="admin-connector-preset"
              onChange={(event) => {
                applyPreset(event.target.value as DemoConnectorPreset);
              }}
              value={connectorPreset}
            >
              {PRESETS.map((preset) => (
                <option key={preset.key} value={preset.key}>
                  {preset.key}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-connector-name">Anzeigename</FieldLabel>
            <Input
              id="admin-connector-name"
              onChange={(event) => {
                setConnectorName(event.target.value);
              }}
              placeholder="z. B. Firmen-SSO"
              required
              value={connectorName}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-connector-endpoint">
              Autorisierungsendpunkt
            </FieldLabel>
            <Input
              id="admin-connector-endpoint"
              onChange={(event) => {
                setAuthorizationEndpoint(event.target.value);
              }}
              required
              type="url"
              value={authorizationEndpoint}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="admin-connector-scopes">Scopes</FieldLabel>
            <Input
              id="admin-connector-scopes"
              onChange={(event) => {
                setScopesInput(event.target.value);
              }}
              placeholder="openid, email, profile"
              value={scopesInput}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-3 md:col-span-2">
            <Button disabled={!connectorName.trim()} type="submit">
              <PlusIcon aria-hidden="true" className="size-4" />
              Connector anlegen
            </Button>
            <span className="text-xs text-muted-foreground">
              Neue Connectoren starten deaktiviert und werden nach Prüfung
              freigeschaltet.
            </span>
          </div>
        </form>
      </ViewerPanel>

      {feedback ? (
        <p
          className={
            feedback.tone === "error"
              ? "text-sm text-destructive"
              : "text-sm text-success"
          }
          role="status"
        >
          {feedback.message}
        </p>
      ) : null}
    </div>
  );
}
