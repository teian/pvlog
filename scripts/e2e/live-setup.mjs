#!/usr/bin/env bun
/**
 * Runs the guided-setup browser test (`tests/e2e/live-setup.spec.ts`) against
 * a fresh instance: migrates an empty SQLite directory or PostgreSQL database,
 * creates one user directly in the management database (there is no public
 * way to create the first one), starts server and worker, and points the
 * Vite development server of the test at them.
 *
 * Usage: bun scripts/e2e/live-setup.mjs sqlite|postgres
 *   PostgreSQL needs TEST_POSTGRES_URL to an instance where the user may
 *   create databases; the test creates and drops its own database.
 * Build the binary first: cargo build --release -p pvlog
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { SQL } from "bun";
import { Database } from "bun:sqlite";

const ROOT = path.resolve(import.meta.dir, "../..");
const BINARY = path.join(ROOT, "target/release/pvlog");
const PORT = 18_297;
const USER = {
  email: "setup@pvlog.local",
  displayName: "Setup Test",
  password: "setup-test-password",
};

const backend = process.argv[2];
if (backend !== "sqlite" && backend !== "postgres") {
  console.error("Usage: bun scripts/e2e/live-setup.mjs sqlite|postgres");
  process.exit(2);
}

/** Argon2id with the server's default cost, so the hash verifies as is. */
const passwordHash = () =>
  Bun.password.hash(USER.password, {
    algorithm: "argon2id",
    memoryCost: 19_456,
    timeCost: 2,
  });

async function seedSqlite(managementPath) {
  const database = new Database(managementPath);
  const now = Date.now();
  const id = Bun.randomUUIDv7("buffer");
  const hash = await passwordHash();
  database.transaction(() => {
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

async function seedPostgres(url) {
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

const work = mkdtempSync(path.join(tmpdir(), `pvlog-e2e-${backend}-`));
const env = {
  PVLOG_ENVIRONMENT: "development",
  PVLOG_HTTP__BIND: `127.0.0.1:${PORT}`,
  PVLOG_HTTP__PUBLIC_BASE_URL: `http://127.0.0.1:${PORT}`,
  PVLOG_HTTP__SECURE_COOKIES: "false",
  PVLOG_SECURITY__SESSION_SECRET: crypto.randomUUID() + crypto.randomUUID(),
  PVLOG_SECURITY__CREDENTIAL_ENCRYPTION_KEY:
    crypto.randomUUID() + crypto.randomUUID(),
  PVLOG_DATABASE__BACKEND: backend,
  RUST_LOG: process.env.RUST_LOG ?? "warn",
};
let database;
let admin;
if (backend === "sqlite") {
  env.PVLOG_DATABASE__SQLITE__MANAGEMENT_PATH = path.join(
    work,
    "management.sqlite3",
  );
  env.PVLOG_DATABASE__SQLITE__SYSTEMS_DIR = path.join(work, "systems");
  env.PVLOG_DATABASE__SQLITE__ACCOUNTS_DIR = path.join(work, "accounts");
} else {
  if (!process.env.TEST_POSTGRES_URL) {
    console.error("TEST_POSTGRES_URL is required for the PostgreSQL run");
    process.exit(2);
  }
  database = `pvlog_e2e_${Date.now()}`;
  admin = new SQL(process.env.TEST_POSTGRES_URL);
  await admin.unsafe(`CREATE DATABASE ${database}`);
  const url = new URL(process.env.TEST_POSTGRES_URL);
  url.pathname = `/${database}`;
  env.PVLOG_DATABASE__POSTGRES__URL = url.toString();
}

const processes = [];
let status = 1;
try {
  await run([BINARY, "migrate", "apply"], env);
  if (backend === "sqlite")
    await seedSqlite(env.PVLOG_DATABASE__SQLITE__MANAGEMENT_PATH);
  else await seedPostgres(env.PVLOG_DATABASE__POSTGRES__URL);
  for (const command of ["server", "worker"]) {
    processes.push(
      Bun.spawn([BINARY, command], {
        cwd: ROOT,
        env: { ...process.env, ...env },
        stdout: "inherit",
        stderr: "inherit",
      }),
    );
  }
  const base = `http://127.0.0.1:${PORT}`;
  for (let attempt = 0; ; attempt += 1) {
    const ready = await fetch(`${base}/api/v1/health/ready`)
      .then((response) => response.ok)
      .catch(() => false);
    if (ready) break;
    if (attempt > 120) throw new Error("the server did not become ready");
    await Bun.sleep(250);
  }
  const test = Bun.spawn(
    [
      "bunx",
      "playwright",
      "test",
      "--config",
      "playwright.config.ts",
      "tests/e2e/live-setup.spec.ts",
    ],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        PVLOG_E2E_SETUP: "1",
        PVLOG_E2E_EMAIL: USER.email,
        PVLOG_E2E_PASSWORD: USER.password,
        PVLOG_E2E_BACKEND: base,
        VITE_DEV_API_TARGET: base,
      },
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  status = await test.exited;
} finally {
  for (const child of processes) child.kill("SIGINT");
  await Promise.all(processes.map((child) => child.exited));
  rmSync(work, { recursive: true, force: true });
  if (admin) {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin.close();
  }
}
process.exit(status);
