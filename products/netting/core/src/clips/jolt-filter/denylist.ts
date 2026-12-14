// SPDX-License-Identifier: AGPL-3.0-only
// Copied unchanged from products/jolt/clip-filter/src/denylist.ts (@netting/clip-filter), licensed Apache-2.0 (http://www.apache.org/licenses/LICENSE-2.0); used in core under AGPL-3.0-only, notice kept (A). Edit there first.
// Default app denylist (A): process names of password managers and the Windows Credential UI. Matched trimmed,
// case-insensitively, against the whole process name. The Netting/Headscale admin UI has no process name yet (it runs in
// a browser, or in the Netting Agent built in J9), so it is not listed here until it has one.

export const DEFAULT_DENYLIST: ReadonlyArray<string> = Object.freeze([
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

const normalise = (name: string): string => name.trim().toLowerCase();

const DEFAULT_SET: ReadonlySet<string> = new Set(DEFAULT_DENYLIST.map(normalise));

/** True if `processName` is on the default denylist or on `extra`. */
export function isDenylisted(processName: unknown, extra: unknown): boolean {
  if (typeof processName !== "string") return false;
  const name = normalise(processName);
  if (name.length === 0) return false;
  if (DEFAULT_SET.has(name)) return true;
  if (!Array.isArray(extra)) return false;
  for (const entry of extra) if (typeof entry === "string" && normalise(entry) === name) return true;
  return false;
}
