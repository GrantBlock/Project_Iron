// SPDX-License-Identifier: AGPL-3.0-only
// Invented values and helpers for the T14 tests (Lydia): settings, the fake Claude key and the fake Netting token. Node side only.
// Contract: test/T14-CONTRACT.md. Everything here is obviously fake: no real key, host, address or person (the repository is public).
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The fake Claude key. Not a real key format on purpose (no vendor prefix), so no scanner mistakes it for one. */
export const FAKE_CLAUDE_KEY = "FAKE-CLAUDE-KEY-0001-NOT-A-REAL-KEY-ZZZZ";
export const OTHER_CLAUDE_KEY = "FAKE-CLAUDE-KEY-0002-NOT-A-REAL-KEY-YYYY";
/** The fake Netting device token (the fake host makes its own random one; this one is for tests that need a fixed value). */
export const FAKE_NETTING_TOKEN = "FAKE-NETTING-TOKEN-0001-NOT-A-REAL-TOKEN";
export const CLAUDE_ACCOUNT = "claude-api-key";
export const NETTING_ACCOUNT = "netting-device-token";
export const FAKE_HOST = "netting-host.example:8443";

/** The settings a new device has (contract "The schema"). */
export const DEFAULTS = {
  version: 1,
  defaultScope: "shared",
  netting: { host: "" },
  claudeConnection: { enabled: false },
  editor: { fontSize: 15, lineWidth: "normal", sourceByDefault: false, spellcheck: true },
  pen: { defaultTool: "pen", pressure: true },
  theme: { mode: "system", aura: "sage" },
} as const;

/** Every setting changed away from its default (contract "Test values"). */
export const CHANGED = {
  version: 1,
  defaultScope: "local",
  netting: { host: FAKE_HOST },
  claudeConnection: { enabled: true },
  editor: { fontSize: 19, lineWidth: "wide", sourceByDefault: true, spellcheck: false },
  pen: { defaultTool: "highlighter", pressure: false },
  theme: { mode: "aura", aura: "umber" },
} as const;

export type SettingsShape = typeof DEFAULTS | typeof CHANGED | Record<string, unknown>;
export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const tmps: string[] = [];
export const tmpDir = (): string => {
  const d = mkdtempSync(join(tmpdir(), "distill-t14-"));
  tmps.push(d);
  return d;
};
export const cleanTmps = (): void => {
  for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true });
};

/** Every file under `dir` (absolute paths), recursively; [] if the folder is missing. */
export function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/**
 * The grep test's core: every file under `dir` whose bytes contain `needle` as UTF-8 text, as base64 or as hex of it, or any
 * run of 12 or more of its characters (so a key cut in two still counts). Returns the file names found.
 */
export function filesHolding(dir: string, needle: string): string[] {
  const forms = [needle, Buffer.from(needle).toString("base64"), Buffer.from(needle).toString("hex")];
  const pieces: string[] = [];
  for (let i = 0; i + 12 <= needle.length; i += 6) pieces.push(needle.slice(i, i + 12));
  const hits: string[] = [];
  for (const f of walk(dir)) {
    if (statSync(f).size > 64 * 1024 * 1024) continue;
    const text = readFileSync(f).toString("latin1");
    if (forms.some((x) => text.includes(x)) || pieces.some((x) => text.includes(x))) hits.push(f);
  }
  return hits;
}

/** Wait until `fn` returns a truthy value (polls every 25 ms). */
export async function until<T>(fn: () => T | Promise<T>, what: string, ms = 8000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error(`never seen within ${ms} ms: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
