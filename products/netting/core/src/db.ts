// SPDX-License-Identifier: AGPL-3.0-only
// Thin wrapper over node:sqlite so a later swap is one file (PLAN.md, SQLite (A)).
import { DatabaseSync } from "node:sqlite";

export const SCHEMA_VERSION = 3;

export function openDb(file: string): DatabaseSync {
  return new DatabaseSync(file);
}

export function migrate(db: DatabaseSync): void {
  db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string } | undefined;
  if (!row) {
    db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
  }
  // v2 (NT03): identity tables. Tokens and codes are stored as hashes only (SPEC 4, 6).
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, role TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
      kind TEXT NOT NULL, os TEXT NOT NULL, headscale_node_id TEXT NOT NULL, tags TEXT NOT NULL,
      capabilities TEXT NOT NULL, scopes TEXT NOT NULL, paired_at TEXT NOT NULL, revoked_at TEXT);
    CREATE TABLE IF NOT EXISTS device_tokens (
      id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices(id), token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL, last_used_at TEXT, revoked_at TEXT);
    CREATE TABLE IF NOT EXISTS pairing_codes (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
      code_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, used_at TEXT);
  `);
  // v3 (NT05): event feed backlog. AUTOINCREMENT keeps ids monotonic across deletes and restarts.
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, topic TEXT NOT NULL, user_id TEXT NOT NULL, body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_user_id ON events (user_id, id);
  `);
  db.prepare("UPDATE meta SET value = ? WHERE key = 'schema_version' AND CAST(value AS INTEGER) < ?").run(String(SCHEMA_VERSION), SCHEMA_VERSION);
}

export function getMeta(db: DatabaseSync, key: string): string | undefined {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value;
}
