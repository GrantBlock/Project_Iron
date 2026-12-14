// SPDX-License-Identifier: AGPL-3.0-only
// Thin wrapper over node:sqlite so a later swap is one file (PLAN.md, SQLite (A)).
import { DatabaseSync } from "node:sqlite";

export const SCHEMA_VERSION = 1;

export function openDb(file: string): DatabaseSync {
  return new DatabaseSync(file);
}

export function migrate(db: DatabaseSync): void {
  db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string } | undefined;
  if (!row) {
    db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
  }
}

export function getMeta(db: DatabaseSync, key: string): string | undefined {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value;
}
