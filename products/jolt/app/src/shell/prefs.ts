// SPDX-License-Identifier: AGPL-3.0-only
// What the shell remembers on this computer (copied from the Collide shell's prefs.ts, T1): the theme and the Aura ground.
// Keys: jolt.theme, jolt.aura (reference/HOOK.md). localStorage may be missing or blocked, so nothing here is ever required.

export const THEMES = ["system", "light", "dark", "aura"] as const;
export type Theme = (typeof THEMES)[number];

/** The 14 Aura grounds (aura.css). Lichen is the default (SPEC J12). */
export const AURA_GROUNDS = ["sage", "stone", "slate", "ash", "umber", "cobalt", "bone", "moss", "jade", "linen", "fog", "olive", "lichen", "paper"] as const;
export type AuraGround = (typeof AURA_GROUNDS)[number];

/** The theme buttons of Appearance (the title-bar popover and, T9, the Settings card), in this order. */
export const THEME_BUTTONS: readonly { theme: Theme; name: string }[] = [
  { theme: "system", name: "System" },
  { theme: "light", name: "Light" },
  { theme: "dark", name: "Dark" },
  { theme: "aura", name: "Aura" },
];

export interface Prefs {
  theme: Theme;
  aura: AuraGround;
}

/** Defaults (SPEC "Screens and layout", J12): Aura Lichen. */
export const defaultPrefs: Prefs = { theme: "aura", aura: "lichen" };

export const PREF_KEYS = { theme: "jolt.theme", aura: "jolt.aura" } as const;

type Store = Pick<Storage, "getItem" | "setItem">;
const storage = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

export function loadPrefs(store: Store | null = storage()): Prefs {
  const get = (k: string) => {
    try {
      return store?.getItem(k) ?? null;
    } catch {
      return null;
    }
  };
  return {
    theme: oneOf(THEMES, get(PREF_KEYS.theme), defaultPrefs.theme),
    aura: oneOf(AURA_GROUNDS, get(PREF_KEYS.aura), defaultPrefs.aura),
  };
}

/** Remember one choice. Returns false when it could not be stored (it still applies this session). */
export function savePref<K extends keyof Prefs>(key: K, value: Prefs[K], store: Store | null = storage()): boolean {
  try {
    if (!store) return false;
    store.setItem(PREF_KEYS[key], String(value));
    return true;
  } catch {
    return false;
  }
}

/** The Aura ground "system" gives on a light computer (Collide T52: Paper). */
export const SYSTEM_LIGHT_GROUND: AuraGround = "paper";

/** The look for "system", from the computer's own setting: Dark, or the Aura look (the paper ground). */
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

/** The Aura ground in use, or null when the look is not Aura. "system" on a light computer is always paper. */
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

/** The names shown for the grounds (Appearance). */
export const groundName = (g: AuraGround): string => g.charAt(0).toUpperCase() + g.slice(1);
