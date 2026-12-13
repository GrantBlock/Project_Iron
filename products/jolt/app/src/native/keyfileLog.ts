// SPDX-License-Identifier: AGPL-3.0-only
// T4 (J8): the main process's key-file log (test/T4-CONTRACT.md section 6). The page reports each entry of its own log over
// jolt:keyfile-report; only `{ at, pattern, action }` with a known pattern id and action is kept (never a name, a path or
// content: anything else in the message is refused). In memory, per run (A). JOLT_E2E: `__joltMain.keyfileLog()`.
import { KEY_PATTERNS, type KeyPattern } from "../explorer/keyfile";

export const KEYFILE_ACTIONS = ["warned", "copy-anyway", "cancelled"] as const;
export type KeyfileAction = (typeof KEYFILE_ACTIONS)[number];
export interface KeyfileLogEntry {
  at: string;
  pattern: KeyPattern;
  action: KeyfileAction;
}

const MAX_ENTRIES = 1000;

/** The entry exactly as the contract has it, or an Error naming what is wrong. */
export function checkKeyfileEntry(v: unknown): KeyfileLogEntry {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("A key-file log entry is { at, pattern, action }.");
  const keys = Object.keys(v).sort();
  if (keys.join(",") !== "action,at,pattern") throw new Error("A key-file log entry has exactly at, pattern and action.");
  const { at, pattern, action } = v as Record<string, unknown>;
  if (typeof at !== "string" || at.length > 40 || Number.isNaN(Date.parse(at))) throw new Error("at must be an ISO date.");
  if (typeof pattern !== "string" || !(KEY_PATTERNS as readonly string[]).includes(pattern)) throw new Error("Unknown key-file pattern.");
  if (typeof action !== "string" || !(KEYFILE_ACTIONS as readonly string[]).includes(action)) throw new Error("Unknown key-file action.");
  return { at: new Date(Date.parse(at)).toISOString(), pattern: pattern as KeyPattern, action: action as KeyfileAction };
}

export function createKeyfileLog() {
  const entries: KeyfileLogEntry[] = [];
  return {
    report(v: unknown): true {
      const e = checkKeyfileEntry(v);
      entries.push(e);
      if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
      return true;
    },
    entries(): KeyfileLogEntry[] {
      return entries.map((e) => ({ ...e }));
    },
  };
}
export type KeyfileLog = ReturnType<typeof createKeyfileLog>;
