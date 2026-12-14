// What the shell remembers on this computer (copied from the snip tool's shell, T1): theme, Aura ground and the
// Settings fields (mode, port, host). Keys: frag.theme, frag.aura, frag.settings (reference/HOOK.md).
// localStorage may be missing or blocked, so nothing here is ever required. No password is ever stored here.

import { DEFAULT_SETTINGS, readSettings, type FragSettings } from "../native/settings";

export const THEMES = ["system", "light", "dark", "aura"] as const;
export type Theme = (typeof THEMES)[number];

/** The 14 Aura grounds (aura.css). Lichen is the default (START.md). */
export const AURA_GROUNDS = ["sage", "stone", "slate", "ash", "umber", "cobalt", "bone", "moss", "jade", "linen", "fog", "olive", "lichen", "paper"] as const;
export type AuraGround = (typeof AURA_GROUNDS)[number];

export { DEFAULT_PORT, MODES, readSettings, validPort, type Mode } from "../native/settings";
export { validRetentionDays } from "../native/retention";
/** The Settings fields: the same as the main process's settings.json (src/native/settings.ts). */
export type Settings = FragSettings;
/** T9: a Settings save; without `retentionDays` the saved one is kept. */
export type { SettingsInput } from "../native/settings";

export interface Prefs {
  theme: Theme;
  aura: AuraGround;
  settings: Settings;
}

/** Defaults (START.md): Aura Lichen, Frag host on port 3700. */
export const defaultPrefs: Prefs = { theme: "aura", aura: "lichen", settings: { ...DEFAULT_SETTINGS } };

const KEYS = { theme: "frag.theme", aura: "frag.aura", settings: "frag.settings" } as const;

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

/** Remember one choice. Returns false when it could not be stored (it still applies this session). */
export function savePref<K extends keyof Prefs>(key: K, value: Prefs[K], store: Store | null = storage()): boolean {
  try {
    if (!store) return false;
    store.setItem(KEYS[key], key === "settings" ? JSON.stringify(value) : String(value));
    return true;
  } catch {
    return false;
  }
}

/** The Aura ground "system" gives on a light computer (T52, Grant 2026-11-20: Paper replaces the old Collide Light). */
export const SYSTEM_LIGHT_GROUND: AuraGround = "paper";

/** The look for "system", from the computer's own setting: Dark, or the Aura look (the paper ground, T52).
 *  Light ("light") is reached from a stored frag.theme = light. */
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
