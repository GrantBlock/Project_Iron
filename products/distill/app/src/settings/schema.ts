// SPDX-License-Identifier: AGPL-3.0-only
// T14: the per-device settings (test/T14-CONTRACT.md "The schema"), zod-checked, shared by the main process, `platform` and the page.
// Strict everywhere (no unknown key, no missing key: no backwards compatibility, Grant 2026-12-13), and no field that could hold a
// secret: the Claude key lives in the OS credential store only (src/settings/store.ts).
import { z } from "zod";
import { AURA_GROUNDS, type AuraGround } from "../shell/prefs";

export const SETTINGS_FILE = "settings.json";
/** Credential store accounts. */
export const CLAUDE_ACCOUNT = "claude-api-key";
/** Reserved for the real device pairing (Netting core run); T14 never writes it. */
export const NETTING_ACCOUNT = "netting-device-token";

export type LineWidth = "narrow" | "normal" | "wide";
export type PenTool = "pen" | "highlighter" | "eraser" | "lasso";
export type ThemeMode = "system" | "light" | "dark" | "aura";

export interface EditorSettings { fontSize: number; lineWidth: LineWidth; sourceByDefault: boolean; spellcheck: boolean }
export interface Settings {
  version: 1;
  defaultScope: "local" | "shared";
  netting: { host: string };
  claudeConnection: { enabled: boolean };
  editor: EditorSettings;
  pen: { defaultTool: PenTool; pressure: boolean };
  theme: { mode: ThemeMode; aura: AuraGround };
}

export const FONT_MIN = 12;
export const FONT_MAX = 24;
/** The page card width per line width (A): narrow 600, normal 680 (the T5 page), wide 760 px. */
export const LINE_WIDTH_PX: Record<LineWidth, number> = { narrow: 600, normal: 680, wide: 760 };

export const defaultSettings: Settings = Object.freeze({
  version: 1,
  defaultScope: "shared",
  netting: Object.freeze({ host: "" }),
  claudeConnection: Object.freeze({ enabled: false }),
  editor: Object.freeze({ fontSize: 15, lineWidth: "normal", sourceByDefault: false, spellcheck: true }),
  pen: Object.freeze({ defaultTool: "pen", pressure: true }),
  theme: Object.freeze({ mode: "system", aura: "sage" }),
}) as Settings;

/** A deep copy (settings are plain JSON). */
export const copySettings = (s: Settings): Settings => JSON.parse(JSON.stringify(s)) as Settings;

/**
 * The Netting host address (A): empty, or `host`, `host:port`, `https://host`, `https://host:port`; letters, digits, dots and
 * hyphens, at most 253 characters, port 1 to 65535. No path, query, user name, password, space, `http://` or brackets.
 */
export function isHostAddress(h: unknown): boolean {
  if (typeof h !== "string") return false;
  if (h === "") return true;
  if (h.length > 253) return false;
  const m = /^(?:https:\/\/)?([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(h);
  if (!m) return false;
  return m[2] === undefined || (Number(m[2]) >= 1 && Number(m[2]) <= 65535);
}

const MESSAGES: Record<string, string> = {
  version: "The settings version must be 1.",
  defaultScope: "Default scope is Local or Shared.",
  "netting.host": "Enter a host name, optionally with a port (https:// allowed; no path, user name or password).",
  "claudeConnection.enabled": "Must be on or off.",
  "editor.fontSize": `Font size is a whole number from ${FONT_MIN} to ${FONT_MAX}.`,
  "editor.lineWidth": "Line width is narrow, normal or wide.",
  "editor.sourceByDefault": "Must be on or off.",
  "editor.spellcheck": "Must be on or off.",
  "pen.defaultTool": "The pen tool is pen, highlighter, eraser or lasso.",
  "pen.pressure": "Must be on or off.",
  "theme.mode": "Theme is System, Light, Dark or Aura.",
  "theme.aura": "Unknown Aura ground.",
};

export const settingsSchema = z
  .object({
    version: z.literal(1),
    defaultScope: z.enum(["local", "shared"]),
    netting: z.object({ host: z.string().refine(isHostAddress) }).strict(),
    claudeConnection: z.object({ enabled: z.boolean() }).strict(),
    editor: z
      .object({
        fontSize: z.number().int().min(FONT_MIN).max(FONT_MAX),
        lineWidth: z.enum(["narrow", "normal", "wide"]),
        sourceByDefault: z.boolean(),
        spellcheck: z.boolean(),
      })
      .strict(),
    pen: z.object({ defaultTool: z.enum(["pen", "highlighter", "eraser", "lasso"]), pressure: z.boolean() }).strict(),
    theme: z.object({ mode: z.enum(["system", "light", "dark", "aura"]), aura: z.enum(AURA_GROUNDS) }).strict(),
  })
  .strict();

/** True when the last key of `path` is absent from its (present) parent object. */
function isMissing(raw: unknown, path: string[]): boolean {
  let o: unknown = raw;
  for (const k of path.slice(0, -1)) {
    if (!o || typeof o !== "object") return false;
    o = (o as Record<string, unknown>)[k];
  }
  return !!o && typeof o === "object" && path.length > 0 && !(path[path.length - 1] in (o as object));
}

/** `field` is the dotted path ("editor.fontSize"), or "claudeKey" / "settings". */
export type SettingsError = { field: string; message: string };

/** Check `raw` as settings: a new object, or every wrong field (an unknown key's field is the path to it with the key last). */
export function parseSettings(raw: unknown): { ok: true; settings: Settings } | { ok: false; errors: SettingsError[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: [{ field: "settings", message: "Settings must be an object." }] };
  const r = settingsSchema.safeParse(raw);
  if (r.success) return { ok: true, settings: copySettings(r.data as Settings) };
  const errors: SettingsError[] = [];
  const seen = new Set<string>();
  const push = (field: string, message: string) => {
    if (seen.has(field)) return;
    seen.add(field);
    errors.push({ field, message });
  };
  for (const issue of r.error.issues) {
    const base = issue.path.map(String);
    if (issue.code === "unrecognized_keys") {
      for (const k of issue.keys) push([...base, k].join("."), "Unknown setting.");
      continue;
    }
    const field = base.join(".") || "settings";
    const missing = issue.code === "invalid_type" && isMissing(raw, base);
    push(field, missing ? "Missing setting." : (MESSAGES[field] ?? "Not a valid value."));
  }
  return { ok: false, errors };
}

/**
 * T14 review r1 must-fix 1 (A): a load that did not read the real settings.json leaves Settings read-only until a later load reads it.
 * The store's notice for that case ends with READ_ONLY_TAIL, so the page knows from the load's answer alone (the reply shape is
 * unchanged); a Save while read-only is refused on `settings` with READ_ONLY_SAVE.
 */
export const READ_ONLY_TAIL = "nothing is saved until the file can be read.";
export const READ_ONLY_SAVE = "settings.json could not be read, so nothing was saved. Distill reads it again by itself; try again once it has.";
export const isReadOnlyNotice = (n: string | null | undefined): boolean => typeof n === "string" && n.endsWith(READ_ONLY_TAIL);
