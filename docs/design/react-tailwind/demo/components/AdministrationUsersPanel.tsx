import {
  Badge,
  Button,
  Field,
  FieldLabel,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components";
import { Trash2Icon, UserPlusIcon } from "lucide-react";
import { useState, type ReactNode, type SyntheticEvent } from "react";
import {
  USER_STATUS_LABELS,
  appendAuditEvent,
  generateDemoInviteToken,
  nextDemoId,
  type AdministrationSectionProps,
  type DemoAdminUser,
  type DemoUserStatus,
  type DemoStatus,
} from "../administration";
import { SelectInput } from "../../components/SelectInput";
import { ViewerPanel } from "../../components/ViewerPanel";
import { AdministrationRolesPanel } from "./AdministrationRolesPanel";

const STATUS_BADGE: Record<
  DemoUserStatus,
  "success" | "warning" | "outline" | "fault"
> = {
  active: "success",
  invited: "warning",
  disabled: "outline",
  deleted: "fault",
};

function statusDotClass(status: DemoUserStatus): string {
  if (status === "active") return "bg-success";
  if (status === "invited") return "bg-warning";
  return "bg-muted-foreground";
}

/** User directory with role assignment, invitation and deletion. */
export function AdministrationUsersPanel({
  state,
  onChange,
}: AdministrationSectionProps) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | DemoUserStatus>("all");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [feedback, setFeedback] = useState<DemoStatus | null>(null);

  const term = search.trim().toLocaleLowerCase("de-DE");
  const filtered = state.users.filter((user) => {
    const role = state.roles.find((item) => item.id === user.roleId);
    const matchesTerm = [user.displayName, user.email, role?.name ?? ""].some(
      (value) => value.toLocaleLowerCase("de-DE").includes(term),
    );
    return (
      (roleFilter === "all" || user.roleId === roleFilter) &&
      (statusFilter === "all" || user.status === statusFilter) &&
      matchesTerm
    );
  });

  const inviteCount = state.users.filter(
    (user) => user.status === "invited",
  ).length;
  const activeCount = state.users.filter(
    (user) => user.status === "active",
  ).length;

  const updateRole = (user: DemoAdminUser, roleId: string) => {
    const role = state.roles.find((item) => item.id === roleId);
    if (!role) return;
    onChange((current) => {
      const nextUsers = current.users.map((item) =>
        item.id === user.id ? { ...item, roleId } : item,
      );
      return appendAuditEvent(
        { ...current, users: nextUsers },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Rolle zugewiesen",
          target: `Benutzer ${user.displayName}`,
          outcome: "succeeded",
        },
      );
    });
    setFeedback({
      tone: "success",
      message: `${user.displayName} erhielt die Rolle „${role.name}“.`,
    });
  };

  const deleteUser = (user: DemoAdminUser) => {
    onChange((current) => {
      const nextUsers = current.users.map((item) =>
        item.id === user.id
          ? {
              ...item,
              status: "deleted" as const,
              lastActivity: "In der Demo gelöscht",
            }
          : item,
      );
      return appendAuditEvent(
        { ...current, users: nextUsers },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Benutzer gelöscht",
          target: `Benutzer ${user.displayName}`,
          outcome: "succeeded",
        },
      );
    });
    setFeedback({
      tone: "success",
      message: `${user.displayName} wurde in der Demo gelöscht.`,
    });
  };

  const inviteUser = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = inviteEmail.trim();
    if (!email) return;
    const existing = state.users.find(
      (user) => user.email.toLocaleLowerCase("de-DE") === email.toLocaleLowerCase("de-DE"),
    );
    if (existing) {
      setFeedback({
        tone: "error",
        message: `Für ${email} existiert bereits ein Benutzerkonto.`,
      });
      return;
    }
    const id = nextDemoId("user");
    const token = generateDemoInviteToken();
    onChange((current) => {
      const role = current.roles.find((item) => item.id === "role-viewer");
      const nextUsers: DemoAdminUser[] = [
        ...current.users,
        {
          id,
          displayName: email.split("@")[0] ?? email,
          email,
          roleId: role?.id ?? current.roles[0]?.id ?? "",
          status: "invited",
          createdAt: "19.12.2026",
          lastActivity: "Einladung versendet",
        },
      ];
      return appendAuditEvent(
        { ...current, users: nextUsers },
        {
          actorType: "user",
          actorName: "PVLog Developer",
          action: "Benutzer eingeladen",
          target: `Benutzer ${email}`,
          outcome: "succeeded",
        },
      );
    });
    setInviteToken(token);
    setInviteEmail("");
    setFeedback({
      tone: "success",
      message: `Einladung für ${email} erstellt.`,
    });
  };

  const summary = (value: string, label: string): ReactNode => (
    <span className="flex flex-col gap-0.5">
      <strong className="text-xl font-bold tabular-nums">{value}</strong>
      <span className="text-xs text-muted-foreground">{label}</span>
    </span>
  );

  const clearFilters = () => {
    setSearch("");
    setRoleFilter("all");
    setStatusFilter("all");
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-6">
          {summary(String(state.users.length), "Benutzer gesamt")}
          {summary(String(activeCount), "aktiv")}
          {summary(String(inviteCount), "Einladungen offen")}
          {summary(String(state.roles.length), "Rollen")}
        </div>
        <Button
          onClick={() => {
            setInviteOpen((current) => !current);
            setInviteToken("");
            setFeedback(null);
          }}
          size="sm"
          type="button"
        >
          <UserPlusIcon aria-hidden="true" className="size-4" />
          Benutzer einladen
        </Button>
      </div>

      {inviteOpen ? (
        <ViewerPanel
          description="Erstelle eine einmalige Einladung für ein lokales Konto."
          title="Lokalen Benutzer einladen"
        >
          <form className="flex flex-col gap-4" onSubmit={inviteUser}>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <Field>
                <FieldLabel htmlFor="admin-invite-email">
                  E-Mail-Adresse
                </FieldLabel>
                <Input
                  id="admin-invite-email"
                  onChange={(event) => {
                    setInviteEmail(event.target.value);
                  }}
                  placeholder="name@beispiel.de"
                  required
                  type="email"
                  value={inviteEmail}
                />
              </Field>
              <Button disabled={!inviteEmail.trim()} type="submit">
                Einladung erstellen
              </Button>
            </div>
            {inviteToken ? (
              <div className="rounded-md border border-border bg-muted/30 p-3 text-sm">
                <p className="font-semibold">Einmaliger Aktivierungstoken</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Gib diesen Token nur auf einem freigegebenen sicheren Weg
                  weiter. Er wird nur einmal angezeigt.
                </p>
                <code className="mt-2 block break-all rounded bg-background px-2 py-1.5 font-mono text-xs">
                  {inviteToken}
                </code>
              </div>
            ) : null}
          </form>
        </ViewerPanel>
      ) : null}

      <ViewerPanel
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Benutzer suchen"
              className="h-8 w-48"
              onChange={(event) => {
                setSearch(event.target.value);
              }}
              placeholder="Benutzer suchen …"
              type="search"
              value={search}
            />
            <SelectInput
              aria-label="Rolle filtern"
              className="h-8 w-auto"
              onChange={(event) => {
                setRoleFilter(event.target.value);
              }}
              value={roleFilter}
            >
              <option value="all">Alle Rollen</option>
              {state.roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </SelectInput>
            <SelectInput
              aria-label="Status filtern"
              className="h-8 w-auto"
              onChange={(event) => {
                setStatusFilter(event.target.value as "all" | DemoUserStatus);
              }}
              value={statusFilter}
            >
              <option value="all">Alle Status</option>
              {(Object.keys(USER_STATUS_LABELS) as DemoUserStatus[]).map(
                (status) => (
                  <option key={status} value={status}>
                    {USER_STATUS_LABELS[status]}
                  </option>
                ),
              )}
            </SelectInput>
          </div>
        }
        description={`${String(filtered.length)} von ${String(state.users.length)} Benutzern`}
        flush
        title="Benutzer"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Benutzer</TableHead>
              <TableHead>Rolle</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Erstellt</TableHead>
              <TableHead>Letzte Aktivität</TableHead>
              <TableHead>Aktion</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6}>
                  Keine passenden Benutzer gefunden.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((user) => {
                const role = state.roles.find((item) => item.id === user.roleId);
                return (
                  <TableRow key={user.id}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-bold text-primary"
                        >
                          {user.displayName.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <strong className="block text-sm">
                            {user.displayName}
                          </strong>
                          <span className="block text-xs text-muted-foreground">
                            {user.email}
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <SelectInput
                        aria-label={`Rolle von ${user.displayName}`}
                        className="h-8 w-auto min-w-36"
                        disabled={user.status === "deleted"}
                        onChange={(event) => {
                          updateRole(user, event.target.value);
                        }}
                        value={user.roleId}
                      >
                        {state.roles.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </SelectInput>
                      {role ? (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {role.permissions.length} Rechte
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_BADGE[user.status]}>
                        <span
                          aria-hidden="true"
                          className={`size-1.5 rounded-full ${statusDotClass(user.status)}`}
                        />
                        {USER_STATUS_LABELS[user.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{user.createdAt}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {user.lastActivity}
                    </TableCell>
                    <TableCell>
                      {user.status === "deleted" ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <Button
                          aria-label={`${user.displayName} löschen`}
                          className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => {
                            deleteUser(user);
                          }}
                          size="icon"
                          type="button"
                          variant="outline"
                        >
                          <Trash2Icon aria-hidden="true" className="size-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
          <span>Änderungen werden nur in dieser Demo gespeichert.</span>
          {search || roleFilter !== "all" || statusFilter !== "all" ? (
            <Button onClick={clearFilters} size="sm" type="button" variant="outline">
              Filter zurücksetzen
            </Button>
          ) : null}
        </div>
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

      <AdministrationRolesPanel onChange={onChange} state={state} />
    </div>
  );
}
