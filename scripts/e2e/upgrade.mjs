#!/usr/bin/env bun
/**
 * Upgrade check: seeds an instance with a previous release (a system, an
 * account API key and observations with channel readings), upgrades it with
 * the current binary and verifies that
 *   - the existing key still uploads,
 *   - the stored channel definitions and values are unchanged and
 *   - no data source was created for the existing system.
 *
 * Usage: bun scripts/e2e/upgrade.mjs <previous pvlog binary> sqlite|postgres
 *   Build the previous release from a worktree of its commit, for example
 *   `git worktree add ../pvlog-old 73ed455 && cargo build --release -p pvlog`.
 *   PostgreSQL needs TEST_POSTGRES_URL to an instance where the user may
 *   create databases; the check creates and drops its own database.
 * Build the current binary first: cargo build --release -p pvlog
 */

import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { SQL } from "bun";
import { Database } from "bun:sqlite";

const ROOT = path.resolve(import.meta.dir, "../..");
const CURRENT = path.join(ROOT, "target/release/pvlog");
const PORT = 18_298;
const BASE = `http://127.0.0.1:${PORT}`;
const USER = {
  email: "upgrade@pvlog.local",
  displayName: "Upgrade Test",
  password: "upgrade-test-password",
};

const [previous, backend] = process.argv.slice(2);
if (!previous || (backend !== "sqlite" && backend !== "postgres")) {
  console.error(
    "Usage: bun scripts/e2e/upgrade.mjs <previous pvlog binary> sqlite|postgres",
  );
  process.exit(2);
}

/** Argon2id with the server's default cost, so the hash verifies as is. */
const passwordHash = () =>
  Bun.password.hash(USER.password, {
    algorithm: "argon2id",
    memoryCost: 19_456,
    timeCost: 2,
  });

async function seedUserSqlite(managementPath) {
  const database = new Database(managementPath);
  const now = Date.now();
  const hash = await passwordHash();
  database.transaction(() => {
    const id = Bun.randomUUIDv7("buffer");
    database.run(
      "INSERT INTO users (id, email, display_name, status, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?)",
      [id, USER.email, USER.displayName, now, now, now],
    );
    database.run(
      "INSERT INTO local_credentials (user_id, password_hash, password_changed_at) VALUES (?, ?, ?)",
      [id, hash, now],
    );
  })();
  database.close();
}

async function seedUserPostgres(url) {
  const sql = new SQL(url);
  const now = Date.now();
  const id = Bun.randomUUIDv7();
  const hash = await passwordHash();
  await sql.begin(async (transaction) => {
    await transaction`INSERT INTO management.users (id, email, display_name, status, email_verified_at, created_at, updated_at) VALUES (${id}, ${USER.email}, ${USER.displayName}, 'active', ${now}, ${now}, ${now})`;
    await transaction`INSERT INTO management.local_credentials (user_id, password_hash, password_changed_at) VALUES (${id}, ${hash}, ${now})`;
  });
  await sql.close();
}

const OBSERVATION_COLUMNS = `
  hot.measured_at AS "measuredAt", hot.quality_flags AS "qualityFlags",
  hot.generation_power_watts AS "generationPowerWatts"`;
const CHANNEL_COLUMNS = `
  definition.channel_key AS "channelKey", definition.data_type AS "dataType",
  definition.unit, definition.scale, definition.target_kind AS "targetKind",
  definition.tracks_power AS "tracksPower", definition.tracks_energy AS "tracksEnergy",
  hot.measured_at AS "measuredAt", value.integer_value AS "integerValue"`;

/** Every stored observation and channel value, from every SQLite file. */
function sqliteSnapshot(directory) {
  const observations = [];
  const channels = [];
  for (const file of readdirSync(directory)) {
    if (!file.endsWith(".sqlite3")) continue;
    const database = new Database(path.join(directory, file), {
      readonly: true,
    });
    observations.push(
      ...database
        .query(`SELECT ${OBSERVATION_COLUMNS} FROM telemetry_hot AS hot`)
        .all(),
    );
    channels.push(
      ...database
        .query(
          `SELECT ${CHANNEL_COLUMNS}
           FROM telemetry_hot_extended_values AS value
           JOIN channel_definitions AS definition ON definition.id = value.channel_id
           JOIN telemetry_hot AS hot ON hot.observation_id = value.observation_id`,
        )
        .all(),
    );
    database.close();
  }
  return normalize(observations, channels);
}

async function postgresSnapshot(url) {
  const sql = new SQL(url);
  const observations = await sql.unsafe(
    `SELECT ${OBSERVATION_COLUMNS} FROM telemetry.hot_observations AS hot`,
  );
  const channels = await sql.unsafe(
    `SELECT ${CHANNEL_COLUMNS}
     FROM telemetry.hot_extended_values AS value
     JOIN account_data.channel_definitions AS definition ON definition.id = value.channel_id
     JOIN telemetry.hot_observations AS hot
       ON hot.observation_id = value.observation_id AND hot.measured_at = value.measured_at`,
  );
  await sql.close();
  return normalize(observations, channels);
}

/** Plain, ordered rows, so both backends and both releases compare alike. */
function normalize(observations, channels) {
  return {
    observations: observations
      .map((row) => ({
        measuredAt: Number(row.measuredAt),
        qualityFlags: Number(row.qualityFlags),
        generationPowerWatts: Number(row.generationPowerWatts),
      }))
      .sort((left, right) => left.measuredAt - right.measuredAt),
    channels: channels
      .map((row) => ({
        channelKey: row.channelKey,
        dataType: row.dataType,
        unit: row.unit,
        scale: Number(row.scale),
        targetKind: row.targetKind,
        tracksPower: Boolean(row.tracksPower),
        tracksEnergy: Boolean(row.tracksEnergy),
        measuredAt: Number(row.measuredAt),
        integerValue: Number(row.integerValue),
      }))
      .sort(
        (left, right) =>
          left.channelKey.localeCompare(right.channelKey) ||
          left.measuredAt - right.measuredAt,
      ),
  };
}

async function run(command, env) {
  const child = Bun.spawn(command, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdout: "inherit",
    stderr: "inherit",
  });
  if ((await child.exited) !== 0)
    throw new Error(`${command.join(" ")} failed`);
}

async function startServer(binary, env) {
  const child = Bun.spawn([binary, "server"], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdout: "inherit",
    stderr: "inherit",
  });
  for (let attempt = 0; ; attempt += 1) {
    const ready = await fetch(`${BASE}/api/v1/health/ready`)
      .then((response) => response.ok)
      .catch(() => false);
    if (ready) return child;
    if (attempt > 120 || child.exitCode !== null)
      throw new Error(`${binary} server did not become ready`);
    await Bun.sleep(250);
  }
}

async function stop(child) {
  child.kill("SIGINT");
  await child.exited;
}

/** A signed-in browser-like session: its cookie and its CSRF token. */
async function signIn() {
  const response = await fetch(`${BASE}/api/v1/auth/local/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: USER.email, password: USER.password }),
  });
  if (!response.ok)
    throw new Error(`sign-in: ${response.status} ${await response.text()}`);
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  return { cookie, csrf: response.headers.get("x-csrf-token") ?? "" };
}

async function call(session, method, resource, body) {
  const response = await fetch(`${BASE}${resource}`, {
    method,
    headers: {
      cookie: session.cookie,
      "x-csrf-token": session.csrf,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(`${method} ${resource}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : undefined;
}

/** Uploads observations with the API key the way a logger does. */
async function upload(systemId, apiKey, items) {
  const response = await fetch(
    `${BASE}/api/v1/systems/${systemId}/observations/batch`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ mode: "atomic", items }),
    },
  );
  return { status: response.status, body: await response.text() };
}

/**
 * Five-minute readings ending `endMinutesAgo` minutes ago, optionally with the
 * readings of two strings.
 */
function observations(prefix, endMinutesAgo, withChannels) {
  const end = Date.now() - endMinutesAgo * 60_000;
  return Array.from({ length: 4 }, (_, index) => {
    const observedAt = end - (3 - index) * 300_000;
    const watts = 1_000 + index * 150;
    return {
      idempotencyKey: `${prefix}-${index}`,
      observedAtEpochMillis: Math.floor(observedAt / 1000) * 1000,
      generationPowerWatts: watts,
      ...(withChannels && {
        channels: {
          "string-a": { powerWatts: watts - 400, energyWattHours: 100 * index },
          "string-b": { powerWatts: 400, energyWattHours: 30 * index },
        },
      }),
    };
  });
}

function expectEqual(label, actual, expected) {
  const left = JSON.stringify(actual);
  const right = JSON.stringify(expected);
  if (left !== right)
    throw new Error(`${label}\n  expected ${right}\n  actual   ${left}`);
  console.log(`ok: ${label}`);
}

const work = mkdtempSync(path.join(tmpdir(), `pvlog-upgrade-${backend}-`));
const env = {
  PVLOG_ENVIRONMENT: "development",
  PVLOG_HTTP__BIND: `127.0.0.1:${PORT}`,
  PVLOG_HTTP__PUBLIC_BASE_URL: BASE,
  PVLOG_HTTP__SECURE_COOKIES: "false",
  PVLOG_SECURITY__SESSION_SECRET: crypto.randomUUID() + crypto.randomUUID(),
  PVLOG_SECURITY__CREDENTIAL_ENCRYPTION_KEY:
    crypto.randomUUID() + crypto.randomUUID(),
  PVLOG_DATABASE__BACKEND: backend,
  RUST_LOG: process.env.RUST_LOG ?? "warn",
};
/** Settings only the current release knows. */
const currentEnv = { ...env };
let database;
let admin;
if (backend === "sqlite") {
  env.PVLOG_DATABASE__SQLITE__MANAGEMENT_PATH = path.join(
    work,
    "management.sqlite3",
  );
  env.PVLOG_DATABASE__SQLITE__ACCOUNTS_DIR = path.join(work, "accounts");
  Object.assign(currentEnv, env, {
    PVLOG_DATABASE__SQLITE__SYSTEMS_DIR: path.join(work, "systems"),
  });
} else {
  if (!process.env.TEST_POSTGRES_URL) {
    console.error("TEST_POSTGRES_URL is required for the PostgreSQL run");
    process.exit(2);
  }
  database = `pvlog_upgrade_${Date.now()}`;
  admin = new SQL(process.env.TEST_POSTGRES_URL);
  await admin.unsafe(`CREATE DATABASE ${database}`);
  const url = new URL(process.env.TEST_POSTGRES_URL);
  url.pathname = `/${database}`;
  env.PVLOG_DATABASE__POSTGRES__URL = url.toString();
  Object.assign(currentEnv, env);
}
const snapshot = (directory) =>
  backend === "sqlite"
    ? sqliteSnapshot(directory)
    : postgresSnapshot(env.PVLOG_DATABASE__POSTGRES__URL);
/**
 * The previous release stored channel readings on SQLite only; on PostgreSQL
 * it refused every upload that carried them and could not list channels.
 */
const previousStoresChannels = backend === "sqlite";

let server;
let status = 1;
try {
  console.log(`== seeding with ${previous}`);
  await run([previous, "migrate", "apply"], env);
  if (backend === "sqlite")
    await seedUserSqlite(env.PVLOG_DATABASE__SQLITE__MANAGEMENT_PATH);
  else await seedUserPostgres(env.PVLOG_DATABASE__POSTGRES__URL);
  server = await startServer(previous, env);
  let session = await signIn();
  if (backend === "postgres") {
    // The previous release routed PostgreSQL accounts through a registry row
    // that nothing wrote, so it could not create a system without it.
    const sql = new SQL(env.PVLOG_DATABASE__POSTGRES__URL);
    await sql`INSERT INTO management.account_storage_registry (account_id, storage_kind, schema_version, migration_state, created_at, updated_at) SELECT id, 'postgres', 0, 'ready', 1, 1 FROM management.accounts`;
    await sql.close();
  }
  const system = await call(session, "POST", "/api/v1/systems", {
    name: "Roof",
    timezone: "Europe/Berlin",
  });
  const { apiKey } = await call(session, "POST", "/api/v1/account/api-keys", {
    name: "Logger",
    scopes: ["telemetry:write"],
  });
  const seeded = await upload(
    system.id,
    apiKey,
    observations("before", 30, previousStoresChannels),
  );
  if (seeded.status !== 200)
    throw new Error(`seed upload: ${seeded.status} ${seeded.body}`);
  // Its PostgreSQL channel service was unavailable as well.
  const channelsBefore = previousStoresChannels
    ? await call(session, "GET", `/api/v1/systems/${system.id}/channels`)
    : [];
  await stop(server);
  server = undefined;
  const before = await snapshot(env.PVLOG_DATABASE__SQLITE__ACCOUNTS_DIR);
  if (
    before.observations.length === 0 ||
    (previousStoresChannels && before.channels.length === 0)
  )
    throw new Error("the previous release stored no telemetry");
  console.log(
    `seeded ${before.observations.length} observations and ${before.channels.length} channel values`,
  );

  console.log(`== upgrading with ${CURRENT}`);
  await run([CURRENT, "migrate", "apply"], currentEnv);
  server = await startServer(CURRENT, currentEnv);
  session = await signIn();
  const systemsDir = currentEnv.PVLOG_DATABASE__SQLITE__SYSTEMS_DIR;

  expectEqual(
    "observations and channel values are unchanged",
    await snapshot(systemsDir),
    before,
  );
  const channelsAfter = await call(
    session,
    "GET",
    `/api/v1/systems/${system.id}/channels`,
  );
  const keys = (list) =>
    (list.items ?? list).map((channel) => channel.channelKey ?? channel.key);
  expectEqual(
    "channel definitions keep their keys",
    keys(channelsAfter).sort(),
    keys(channelsBefore).sort(),
  );
  const sources = await call(
    session,
    "GET",
    `/api/v1/systems/${system.id}/data-sources`,
  );
  expectEqual("no data source was created", sources.items ?? sources, []);
  const uploaded = await upload(
    system.id,
    apiKey,
    observations("after", 5, true),
  );
  expectEqual(
    "the existing key still uploads",
    { status: uploaded.status, body: JSON.parse(uploaded.body) },
    {
      status: seeded.status,
      body: JSON.parse(seeded.body.replaceAll("before-", "after-")),
    },
  );
  const after = await snapshot(systemsDir);
  expectEqual(
    "the upload adds its observations and channel values",
    [after.observations.length, after.channels.length],
    [
      before.observations.length * 2,
      before.observations.length * 2 + before.channels.length,
    ],
  );
  const earlier = (row) =>
    before.observations.some((seed) => seed.measuredAt === row.measuredAt);
  expectEqual(
    "earlier telemetry stays untouched",
    {
      observations: after.observations.filter(earlier),
      channels: after.channels.filter(earlier),
    },
    before,
  );
  status = 0;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  if (server) await stop(server);
  rmSync(work, { recursive: true, force: true });
  if (admin) {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin.close();
  }
}
process.exit(status);
