// What the shell remembers on this computer (copied from the snip tool's shell, T1): theme, Aura ground and the
// Settings fields (mode, port, host). Keys: shatter.theme, shatter.aura, shatter.settings (reference/HOOK.md).
// localStorage may be missing or blocked, so nothing here is ever required. No password is ever stored here.

import { DEFAULT_SETTINGS, readSettings, type SettingsInput, type ShatterSettings } from "../native/settings";
import { readSavedPorts } from "../native/ports/parse";

export const THEMES = ["system", "light", "dark", "aura"] as const;
export type Theme = (typeof THEMES)[number];

/** The 14 Aura grounds (aura.css). Lichen is the default (START.md). */
export const AURA_GROUNDS = ["sage", "stone", "slate", "ash", "umber", "cobalt", "bone", "moss", "jade", "linen", "fog", "olive", "lichen", "paper"] as const;
export type AuraGround = (typeof AURA_GROUNDS)[number];

export { DEFAULT_PORT, MODES, readSettings, validPort, type Mode } from "../native/settings";
/** The Settings fields: the same as the main process's settings.json (src/native/settings.ts). */
export type Settings = ShatterSettings;

export interface Prefs {
  theme: Theme;
  aura: AuraGround;
  settings: Settings;
}

/** Defaults (START.md): Aura Lichen, Shatter host on port 3600. */
export const defaultPrefs: Prefs = { theme: "aura", aura: "lichen", settings: { ...DEFAULT_SETTINGS } };

const KEYS = { theme: "shatter.theme", aura: "shatter.aura", settings: "shatter.settings" } as const;

type Store = Pick<Storage, "getItem" | "setItem">;
const storage = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
const oneOf = <T extends string | number>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

export function loadPrefs(store: Store | null = storage()): Prefs {
  const get = (k: string) => {
    try {
      return store?.getItem(k) ?? null;
    } catch {
      return null;
    }
  };
  let settings = { ...defaultPrefs.settings };
  try {
    settings = readSettings(JSON.parse(get(KEYS.settings) ?? "null"));
  } catch {
    /* a bad value: the defaults */
  }
  return {
    theme: oneOf(THEMES, get(KEYS.theme), defaultPrefs.theme),
    aura: oneOf(AURA_GROUNDS, get(KEYS.aura), defaultPrefs.aura),
    settings,
  };
}

/** T5: Settings → Clipboard (clip count per session 5–15, storage limit in MB per PC), kept beside the other fields
 *  in shatter.settings as clipCount and storageLimitMB (reference/HOOK.md). The desktop app keeps its own copy in
 *  main (clipboard.json). */
export interface ClipPrefs {
  clipCount: number;
  storageLimitMB: number;
}
export const CLIP_COUNT_RANGE = { min: 5, max: 15 } as const;
export const DEFAULT_CLIP_PREFS: ClipPrefs = { clipCount: 10, storageLimitMB: 250 };
const CLIP_KEYS = ["clipCount", "storageLimitMB"] as const;

/** Clip prefs from anything: a bad or missing field gets its default. */
export function readClipPrefs(raw: unknown): ClipPrefs {
  const r = raw && typeof raw === "object" ? (raw as Partial<Record<keyof ClipPrefs, unknown>>) : {};
  const count = typeof r.clipCount === "number" && Number.isInteger(r.clipCount) && r.clipCount >= CLIP_COUNT_RANGE.min && r.clipCount <= CLIP_COUNT_RANGE.max ? r.clipCount : DEFAULT_CLIP_PREFS.clipCount;
  const mb = typeof r.storageLimitMB === "number" && Number.isInteger(r.storageLimitMB) && r.storageLimitMB >= 1 ? r.storageLimitMB : DEFAULT_CLIP_PREFS.storageLimitMB;
  return { clipCount: count, storageLimitMB: mb };
}

const readStored = (store: Store | null): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(store?.getItem(KEYS.settings) ?? "null");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

export const loadClipPrefs = (store: Store | null = storage()): ClipPrefs => readClipPrefs(readStored(store));

export function saveClipPrefs(value: ClipPrefs, store: Store | null = storage()): boolean {
  try {
    if (!store) return false;
    store.setItem(KEYS.settings, JSON.stringify({ ...readStored(store), ...readClipPrefs(value) }));
    return true;
  } catch {
    return false;
  }
}

/** T6: Grant's inputs for the Claude Code hand-off (Settings fields, Grant 2026-12-11), kept in shatter.settings as
 *  claudeCodeFolders (one folder per entry) and summaryRequest ("" = not set: the session shows the marked draft). */
export interface HandoffPrefs {
  claudeCodeFolders: string[];
  summaryRequest: string;
}
export const DEFAULT_HANDOFF_PREFS: HandoffPrefs = { claudeCodeFolders: [], summaryRequest: "" };
const HANDOFF_KEYS = ["claudeCodeFolders", "summaryRequest"] as const;

export function readHandoffPrefs(raw: unknown): HandoffPrefs {
  const r = raw && typeof raw === "object" ? (raw as Partial<Record<keyof HandoffPrefs, unknown>>) : {};
  const folders = Array.isArray(r.claudeCodeFolders) ? r.claudeCodeFolders.filter((f): f is string => typeof f === "string").map((f) => f.trim()).filter(Boolean) : [];
  return { claudeCodeFolders: folders, summaryRequest: typeof r.summaryRequest === "string" ? r.summaryRequest.trim() : "" };
}

export const loadHandoffPrefs = (store: Store | null = storage()): HandoffPrefs => readHandoffPrefs(readStored(store));

export function saveHandoffPrefs(value: HandoffPrefs, store: Store | null = storage()): boolean {
  try {
    if (!store) return false;
    store.setItem(KEYS.settings, JSON.stringify({ ...readStored(store), ...readHandoffPrefs(value) }));
    return true;
  } catch {
    return false;
  }
}

/** T8: Grant's inputs for remote viewing (Settings fields, Grant 2026-12-11), kept in shatter.settings as vncPorts
 *  (Settings → VNC ports: the first is the port of a vnc shortcut without one; [] = not set, 5900 then (A)) and
 *  controlRule (free text, shown as the Control button's title; "" = not set; not enforced). */
export interface RemotePrefs {
  vncPorts: number[];
  controlRule: string;
  /** T8 review: Grant's ultravnc.ini on this PC (Windows); "" = not set, and the helper does not start UltraVNC (A). */
  ultravncSettings: string;
}
export const DEFAULT_REMOTE_PREFS: RemotePrefs = { vncPorts: [], controlRule: "", ultravncSettings: "" };
const REMOTE_KEYS = ["vncPorts", "controlRule", "ultravncSettings"] as const;

export function readRemotePrefs(raw: unknown): RemotePrefs {
  const r = raw && typeof raw === "object" ? (raw as Partial<Record<keyof RemotePrefs, unknown>>) : {};
  const ports = Array.isArray(r.vncPorts) ? r.vncPorts.filter((p): p is number => Number.isInteger(p) && (p as number) >= 1 && (p as number) <= 65535) : [];
  return { vncPorts: [...new Set(ports)], controlRule: typeof r.controlRule === "string" ? r.controlRule.trim() : "", ultravncSettings: typeof r.ultravncSettings === "string" ? r.ultravncSettings.trim() : "" };
}

export const loadRemotePrefs = (store: Store | null = storage()): RemotePrefs => readRemotePrefs(readStored(store));

export function saveRemotePrefs(value: RemotePrefs, store: Store | null = storage()): boolean {
  try {
    if (!store) return false;
    store.setItem(KEYS.settings, JSON.stringify({ ...readStored(store), ...readRemotePrefs(value) }));
    return true;
  } catch {
    return false;
  }
}

/** T9: Grant's saved ports per node (Settings → Open port → Saved ports, and the dialog's Save port; Grant
 *  2026-12-11 input as a Settings field), kept in shatter.settings as savedPorts (node → ports in saved order). */
export type SavedPorts = Record<string, number[]>;
const PORT_KEYS = ["savedPorts"] as const;

export const loadSavedPorts = (store: Store | null = storage()): SavedPorts => readSavedPorts(readStored(store).savedPorts);

export function saveSavedPorts(value: SavedPorts, store: Store | null = storage()): boolean {
  try {
    if (!store) return false;
    store.setItem(KEYS.settings, JSON.stringify({ ...readStored(store), savedPorts: readSavedPorts(value) }));
    return true;
  } catch {
    return false;
  }
}

/** Remember one choice. Returns false when it could not be stored (it still applies this session). */
export function savePref<K extends keyof Prefs>(key: K, value: K extends "settings" ? SettingsInput : Prefs[K], store: Store | null = storage()): boolean {
  try {
    if (!store) return false;
    if (key === "settings") {
      // T5: the clip fields saved beside the settings stay (T6: and the hand-off fields; T8: and remote viewing's; T9: saved ports).
      const old = readStored(store);
      const kept = Object.fromEntries([...CLIP_KEYS, ...HANDOFF_KEYS, ...REMOTE_KEYS, ...PORT_KEYS].filter((k) => k in old).map((k) => [k, old[k]]));
      store.setItem(KEYS.settings, JSON.stringify({ ...(value as object), ...kept }));
    } else store.setItem(KEYS[key], String(value));
    return true;
  } catch {
    return false;
  }
}

/** The Aura ground "system" gives on a light computer (T52, Grant 2026-11-20: Paper replaces the old Collide Light). */
export const SYSTEM_LIGHT_GROUND: AuraGround = "paper";

/** The look for "system", from the computer's own setting: Dark, or the Aura look (the paper ground, T52).
 *  Light ("light") is reached from a stored shatter.theme = light. */
export function resolveTheme(theme: Theme, prefersDark: boolean): Exclude<Theme, "system"> {
  return theme === "system" ? (prefersDark ? "dark" : "aura") : theme;
}

export const prefersDark = (): boolean => {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)").matches : true;
  } catch {
    return true;
  }
};

/** The Aura ground in use, or null when the look is not Aura. "system" on a light computer is always paper,
 *  whatever ground is remembered (T52). */
export function groundInUse(theme: Theme, aura: AuraGround, dark: boolean): AuraGround | null {
  if (resolveTheme(theme, dark) !== "aura") return null;
  return theme === "system" ? SYSTEM_LIGHT_GROUND : aura;
}

/** Put the theme on <html>: data-app-theme is the look in use (light, dark or aura); data-aura-theme the Aura ground. */
export function applyTheme(theme: Theme, aura: AuraGround, root: HTMLElement = document.documentElement, dark: boolean = prefersDark()): void {
  root.dataset.appTheme = resolveTheme(theme, dark);
  const ground = groundInUse(theme, aura, dark);
  if (ground) root.dataset.auraTheme = ground;
  else delete root.dataset.auraTheme;
}
