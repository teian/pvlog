import {
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
} from "@/shared/components";
import { ShieldCheckIcon } from "lucide-react";
import { useState, type SyntheticEvent } from "react";
import {
  PERMISSION_OPTIONS,
  appendAuditEvent,
  nextDemoId,
  permissionCountLabel,
  type AdministrationSectionProps,
  type DemoPermission,
  type DemoRole,
  type DemoRoleKind,
  type DemoStatus,
} from "../administration";
import { SelectInput } from "../../components/SelectInput";
import { ViewerPanel } from "../../components/ViewerPanel";

const ROLE_KIND_LABELS: Record<DemoRoleKind, string> = {
  built_in: "Integriert",
  custom: "Benutzerdefiniert",
};

/** Role catalog with custom role creation and assignment. */
export function AdministrationRolesPanel({
  state,
  onChange,
}: AdministrationSectionProps) {
  const [roleName, setRoleName] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<
    DemoPermission[]
  >([]);
  const [assignRoleId, setAssignRoleId] = useState("role-viewer");
  const [assignUserId, setAssignUserId] = useState("user-lea");
  const [systemId, setSystemId] = useState("");
  const [feedback, setFeedback] = useState<DemoStatus | null>(null);

  const targetUserId = state.users.some((user) => user.id === assignUserId)
    ? assignUserId
    : (state.users[0]?.id ?? "");
  const effectiveAssignRoleId = state.roles.some(
    (role) => role.id === assignRoleId,
  )
    ? assignRoleId
    : (state.roles[0]?.id ?? "");

  const togglePermission = (permission: DemoPermission, checked: boolean) => {
    setSelectedPermissions((current) =>
      checked
        ? [...current, permission]
        : current.filter((item) => item !== permission),
    );
  };

  const createRole = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = roleName.trim();
    if (!name) {
      setFeedback({ tone: "error", message: "Bitte gib einen Rollennamen ein." });
      return;
    }
    if (selectedPermissions.length === 0) {
      setFeedback({
        tone: "error",
        message: "Wähle mindestens eine Berechtigung aus.",
      });
      return;
    }
    if (
      state.roles.some(
        (role) => role.name.toLocaleLowerCase("de-DE") === name.toLocaleLowerCase("de-DE"),
      )
    ) {
      setFeedback({
        tone: "error",
        message: `Die Rolle „${name}“ existiert bereits.`,
      });
      return;
    }
    const id = nextDemoId("role");
    onChange((current) => {
      const nextRole: DemoRole = {
        id,
        name,
        kind: "custom",
        permissions: [...selectedPermissions],
      };
      return appendAuditEvent(
        { ...current, roles: [...current.roles, nextRole] },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Rolle erstellt",
          target: `Rolle ${name}`,
          outcome: "succeeded",
        },
      );
    });
    setRoleName("");
    setSelectedPermissions([]);
    setFeedback({
      tone: "success",
      message: `Rolle „${name}“ wurde erstellt.`,
    });
  };

  const assignRole = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const role = state.roles.find((item) => item.id === effectiveAssignRoleId);
    const user = state.users.find((item) => item.id === targetUserId);
    if (!role || !user) {
      setFeedback({
        tone: "error",
        message: "Rolle oder Benutzer in der Demo nicht gefunden.",
      });
      return;
    }
    onChange((current) => {
      const nextUsers = current.users.map((item) =>
        item.id === user.id ? { ...item, roleId: role.id } : item,
      );
      return appendAuditEvent(
        { ...current, users: nextUsers },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Rolle zugewiesen",
          target: "Rolle " + role.name + " an " + user.displayName,
          outcome: "succeeded",
        },
      );
    });
    setFeedback({
      tone: "success",
      message: `Rolle „${role.name}“ wurde ${user.displayName} zugewiesen.`,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <ViewerPanel
        description="Rollen, die für das aktive Konto verwaltet werden können."
        flush
        title="Rollen"
      >
        <ul aria-label="Rollen" className="divide-y divide-border">
          {state.roles.map((role) => (
            <li
              className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5"
              key={role.id}
            >
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
              >
                <ShieldCheckIcon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold">{role.name}</p>
                  <Badge variant={role.kind === "built_in" ? "secondary" : "outline"}>
                    {ROLE_KIND_LABELS[role.kind]}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {permissionCountLabel(role.permissions.length)}
                </p>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                {role.id}
              </span>
            </li>
          ))}
        </ul>
      </ViewerPanel>

      <div className="grid gap-4 xl:grid-cols-2">
        <ViewerPanel
          description="Erstelle eine eingeschränkte Rolle für das aktive Konto."
          title="Benutzerdefinierte Rolle erstellen"
        >
          <form className="flex flex-col gap-4" onSubmit={createRole}>
            <Field>
              <FieldLabel htmlFor="admin-role-name">Rollenname</FieldLabel>
              <Input
                id="admin-role-name"
                onChange={(event) => {
                  setRoleName(event.target.value);
                }}
                placeholder="z. B. Anlagenbetreuer"
                required
                value={roleName}
              />
            </Field>
            <fieldset>
              <legend className="text-sm font-medium text-foreground">
                Berechtigungen
              </legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {PERMISSION_OPTIONS.map((permission) => (
                  <label
                    className="flex items-start gap-2 text-sm"
                    key={permission.key}
                  >
                    <input
                      aria-label={permission.label}
                      checked={selectedPermissions.includes(permission.key)}
                      className="mt-0.5 size-4 rounded border-input accent-primary"
                      onChange={(event) => {
                        togglePermission(permission.key, event.target.checked);
                      }}
                      type="checkbox"
                    />
                    <span>
                      <span className="block">{permission.label}</span>
                      <span className="block font-mono text-[10px] text-muted-foreground">
                        {permission.key}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                disabled={!roleName.trim() || selectedPermissions.length === 0}
                type="submit"
              >
                Rolle erstellen
              </Button>
              <span className="text-xs text-muted-foreground">
                {permissionCountLabel(selectedPermissions.length)} ausgewählt
              </span>
            </div>
          </form>
        </ViewerPanel>

        <ViewerPanel
          description="Weise einem Benutzer eine Rolle auf Konto- oder Anlagenebene zu."
          title="Rolle zuweisen"
        >
          <form className="flex flex-col gap-4" onSubmit={assignRole}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="admin-assignment-role">Rolle</FieldLabel>
                <SelectInput
                  id="admin-assignment-role"
                  onChange={(event) => {
                    setAssignRoleId(event.target.value);
                  }}
                  value={effectiveAssignRoleId}
                >
                  {state.roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field>
                <FieldLabel htmlFor="admin-assignment-user">
                  Benutzer
                </FieldLabel>
                <SelectInput
                  id="admin-assignment-user"
                  onChange={(event) => {
                    setAssignUserId(event.target.value);
                  }}
                  value={targetUserId}
                >
                  {state.users
                    .filter((user) => user.status !== "deleted")
                    .map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.displayName}
                      </option>
                    ))}
                </SelectInput>
              </Field>
              <Field>
                <FieldLabel htmlFor="admin-assignment-system">
                  Anlagen-ID (optional)
                </FieldLabel>
                <Input
                  id="admin-assignment-system"
                  onChange={(event) => {
                    setSystemId(event.target.value);
                  }}
                  placeholder="Leer lassen für Kontobereich"
                  value={systemId}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="admin-assignment-principal">
                  Prinzipal-ID
                </FieldLabel>
                <Input
                  id="admin-assignment-principal"
                  readOnly
                  value={targetUserId}
                />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={!effectiveAssignRoleId || !targetUserId} type="submit">
                Rolle zuweisen
              </Button>
              <span className="text-xs text-muted-foreground">
                {systemId.trim()
                  ? `Bereich: Anlage ${systemId.trim()}`
                  : "Bereich: Konto"}
              </span>
            </div>
          </form>
        </ViewerPanel>
      </div>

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
