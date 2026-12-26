/**
 * Local users of the demo data set: the demo owner and a development
 * administrator that shares its account and systems. Both are created
 * directly in the management database because there is no public way to
 * create the first account.
 */

import { Database } from "bun:sqlite";

export const DEMO_USER = {
  email: "demo@pvlog.local",
  password: "demo-password",
  displayName: "Demo",
};

export const DEV_USER = {
  email: "dev@pvlog.local",
  password: "PvlogDev2026!",
  displayName: "PVLog Developer",
};

const newId = () => Bun.randomUUIDv7("buffer");

async function passwordHash(password) {
  return Bun.password.hash(password, {
    algorithm: "argon2id",
    memoryCost: 19_456,
    timeCost: 2,
  });
}

function ensureAssignment(
  database,
  { roleId, principalId, scopeType, accountId = null, systemId = null, now },
) {
  const existing = database
    .query(
      `SELECT id FROM rbac_role_assignments
       WHERE role_id = ? AND principal_type = 'user' AND principal_id = ?
         AND scope_type = ? AND account_id IS ? AND system_id IS ?`,
    )
    .get(roleId, principalId, scopeType, accountId, systemId);
  if (existing) {
    database.run(
      "UPDATE rbac_role_assignments SET revoked_at = NULL WHERE id = ?",
      [existing.id],
    );
    return;
  }
  database.run(
    "INSERT INTO rbac_role_assignments (id, role_id, principal_type, principal_id, scope_type, account_id, system_id, delegated_by, created_at) VALUES (?, ?, 'user', ?, ?, ?, ?, ?, ?)",
    [
      newId(),
      roleId,
      principalId,
      scopeType,
      accountId,
      systemId,
      principalId,
      now,
    ],
  );
}

/** Every permission the server knows; the built-in instance role holds all. */
const INSTANCE_PERMISSIONS = [
  "instance_read",
  "instance_manage",
  "account_read",
  "account_manage",
  "membership_manage",
  "role_manage",
  "system_read",
  "system_manage",
  "telemetry_read",
  "telemetry_write",
  "credential_manage",
  "integration_manage",
  "audit_read",
];

function ensureInstanceAdministrator(database, userId, now) {
  let role = database
    .query(
      "SELECT id FROM rbac_roles WHERE built_in_key = 'instance_administrator' AND account_id IS NULL",
    )
    .get();
  if (!role) {
    role = { id: newId() };
    database.run(
      "INSERT INTO rbac_roles (id, account_id, name, role_kind, built_in_key, created_by, created_at, updated_at) VALUES (?, NULL, 'instance_administrator', 'built_in', 'instance_administrator', ?, ?, ?)",
      [role.id, userId, now, now],
    );
  }
  // Instance-wide requests read the stored permissions of the role, not the
  // built-in template, so a role without them grants nothing.
  for (const permission of INSTANCE_PERMISSIONS)
    database.run(
      "INSERT OR IGNORE INTO rbac_role_permissions (role_id, permission) VALUES (?, ?)",
      [role.id, permission],
    );
  ensureAssignment(database, {
    roleId: role.id,
    principalId: userId,
    scopeType: "instance",
    now,
  });
}

function insertUser(database, user, id, hash, now) {
  database.run(
    "INSERT INTO users (id, email, display_name, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?)",
    [id, user.email, user.displayName, now, now, now],
  );
  database.run(
    "INSERT INTO local_credentials (user_id, password_hash, password_changed_at) VALUES (?, ?, ?)",
    [id, hash, now],
  );
  ensureInstanceAdministrator(database, id, now);
}

/** Creates a local user with an instance administrator role. */
export async function createSeedUser(managementPath, user) {
  const database = new Database(managementPath);
  try {
    const now = Date.now();
    const id = newId();
    const hash = await passwordHash(user.password);
    database.transaction(() => {
      insertUser(database, user, id, hash, now);
    })();
    return id;
  } finally {
    database.close();
  }
}

function ensureMembership(database, accountId, userId, now) {
  const existing = database
    .query("SELECT id FROM memberships WHERE account_id = ? AND user_id = ?")
    .get(accountId, userId);
  if (existing) {
    database.run(
      "UPDATE memberships SET status = 'active', joined_at = COALESCE(joined_at, ?), updated_at = ? WHERE id = ?",
      [now, now, existing.id],
    );
    return;
  }
  database.run(
    "INSERT INTO memberships (id, account_id, user_id, status, joined_at, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?)",
    [newId(), accountId, userId, now, now, now],
  );
}

function grantDemoAccess(database, devId, now) {
  const demo = database
    .query("SELECT id FROM users WHERE email = ? COLLATE NOCASE")
    .get(DEMO_USER.email);
  if (!demo) throw new Error(`Demo user ${DEMO_USER.email} is missing`);
  const accounts = database
    .query(
      `SELECT account.id FROM accounts account
       JOIN memberships membership ON membership.account_id = account.id
       WHERE membership.user_id = ? AND membership.status = 'active'
         AND account.status = 'active'`,
    )
    .all(demo.id);
  for (const account of accounts) {
    ensureMembership(database, account.id, devId, now);
    const owner = database
      .query(
        "SELECT id FROM rbac_roles WHERE account_id = ? AND built_in_key = 'owner'",
      )
      .get(account.id);
    if (!owner) continue;
    ensureAssignment(database, {
      roleId: owner.id,
      principalId: devId,
      scopeType: "account",
      accountId: account.id,
      now,
    });
    const systems = database
      .query("SELECT system_id FROM system_registry WHERE account_id = ?")
      .all(account.id);
    for (const system of systems) {
      ensureAssignment(database, {
        roleId: owner.id,
        principalId: devId,
        scopeType: "system",
        accountId: account.id,
        systemId: system.system_id,
        now,
      });
    }
  }
}

/**
 * Ensures the development user exists and has owner access to the demo
 * account and its systems. Snapshots built before this user was part of the
 * seed contain only the demo user.
 */
export async function ensureDevUser(managementPath) {
  const database = new Database(managementPath);
  try {
    const now = Date.now();
    let dev = database
      .query("SELECT id FROM users WHERE email = ? COLLATE NOCASE")
      .get(DEV_USER.email);
    let created = false;
    if (!dev) {
      const id = newId();
      const hash = await passwordHash(DEV_USER.password);
      database.transaction(() => {
        insertUser(database, DEV_USER, id, hash, now);
      })();
      dev = { id };
      created = true;
    } else {
      database.transaction(() => {
        ensureInstanceAdministrator(database, dev.id, now);
        database.run(
          "UPDATE users SET status = 'active', email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?",
          [now, now, dev.id],
        );
      })();
    }
    database.transaction(() => {
      grantDemoAccess(database, dev.id, now);
    })();
    return { id: dev.id, created };
  } finally {
    database.close();
  }
}
