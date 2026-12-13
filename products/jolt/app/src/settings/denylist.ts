// SPDX-License-Identifier: AGPL-3.0-only
// T9: the app denylist the clip filter ships by default (a copy of `@netting/clip-filter`'s DEFAULT_DENYLIST, ISSUES 11;
// src/settings/denylist.test.ts keeps the two in step). The page marks these entries as defaults with no remove button: the
// real filter adds them back anyway (test/T9-CONTRACT.md section 3). The fake Agent starts with this list too.

export const DEFAULT_DENYLIST: readonly string[] = Object.freeze([
  "KeePassXC.exe",
  "KeePass.exe",
  "1Password.exe",
  "Bitwarden.exe",
  "LastPass.exe",
  "Dashlane.exe",
  "Enpass.exe",
  "NordPass.exe",
  "Keeper.exe",
  "RoboForm.exe",
  "CredentialUIBroker.exe",
]);

const DEFAULT_KEYS: ReadonlySet<string> = new Set(DEFAULT_DENYLIST.map((n) => n.toLowerCase()));

/** True when `name` is one of the filter's own defaults (trimmed, case-insensitive). */
export const isDefaultApp = (name: string): boolean => DEFAULT_KEYS.has(name.trim().toLowerCase());

/** The longest denylist the main process passes on (A). */
export const DENYLIST_MAX = 500;

/** `list` with every default the filter ships that is missing added at the end (the defaults are never removable). */
export function withDefaults(list: readonly string[]): string[] {
  const have = new Set(list.map((n) => n.trim().toLowerCase()));
  return [...list, ...DEFAULT_DENYLIST.filter((d) => !have.has(d.toLowerCase()))];
}
