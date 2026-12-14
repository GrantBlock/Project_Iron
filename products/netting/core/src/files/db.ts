// SPDX-License-Identifier: AGPL-3.0-only
// NT06 tables (SPEC 4 Item, ItemVersion, TrashEntry, Upload). Kept beside the store so parallel
// tickets do not collide in db.ts; CREATE IF NOT EXISTS, run on every start (A).
import type { DatabaseSync } from "node:sqlite";

export function migrateFiles(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, path TEXT NOT NULL, parent TEXT NOT NULL, name TEXT NOT NULL,
      kind TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL,
      source_device TEXT NOT NULL, source_app TEXT NOT NULL, created_at TEXT NOT NULL, modified_at TEXT NOT NULL,
      version INTEGER NOT NULL, format TEXT NOT NULL, trash_id TEXT);
    CREATE INDEX IF NOT EXISTS items_user_parent ON items (user_id, parent, path);
    CREATE INDEX IF NOT EXISTS items_user_path ON items (user_id, path);
    CREATE TABLE IF NOT EXISTS item_versions (
      item_id TEXT NOT NULL, version INTEGER NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL,
      saved_at TEXT NOT NULL, saved_by TEXT NOT NULL, reason TEXT NOT NULL, PRIMARY KEY (item_id, version));
    CREATE TABLE IF NOT EXISTS trash (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, item_id TEXT NOT NULL, path TEXT NOT NULL,
      trashed_at TEXT NOT NULL, trashed_by TEXT NOT NULL, reason TEXT NOT NULL, expires_ms INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, target_path TEXT NOT NULL, size INTEGER NOT NULL,
      sha256 TEXT NOT NULL, state TEXT NOT NULL, parts TEXT NOT NULL, item_id TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS idempotency (
      user_id TEXT NOT NULL, op TEXT NOT NULL, key TEXT NOT NULL, result_id TEXT NOT NULL,
      PRIMARY KEY (user_id, op, key));
  `);
}
