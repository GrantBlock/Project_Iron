// SPDX-License-Identifier: AGPL-3.0-only
// window.__distill.state() (T1, version 1; reference/HOOK.md): a read-only view of the shell for tests and the
// reference harness. Every call returns a fresh plain object, so changing it changes nothing in the app.
import type { AuraGround, Theme } from "./prefs";

export type ColumnState = "expanded" | "collapsed";

export interface DistillState {
  version: 1;
  platform: "desktop" | "web";
  theme: Theme;
  aura: AuraGround;
  accent: string;
  columns: { left: ColumnState; right: ColumnState };
  tabs: unknown[];
  activeTab: string | null;
  libraries: LibraryState[];
  /** No Shared library or no host configured => "no-host". */
  syncState: SyncState;
}

export type SyncState = "no-host" | "online" | "offline";
export interface LibraryState {
  id: string;
  name: string;
  scope: "local" | "shared";
  isObsidianVault: boolean;
  reachable: boolean;
}

/** The slate accent (SPEC O17, ISSUES 5); the same value as --distill-accent in shell.css. */
export const ACCENT = "#5C7474";

let current: DistillState | null = null;

const copy = (s: DistillState): DistillState => ({ ...s, columns: { ...s.columns }, tabs: [...s.tabs], libraries: s.libraries.map((l) => ({ ...l })) });

/** The shell reports its state here on every render. */
export function report(s: DistillState): void {
  current = copy(s);
}

export function snapshot(): DistillState | null {
  return current ? copy(current) : null;
}

/** Put the hook on window: one own key, `state`, nothing that writes. */
export function installHook(target: Window = window): void {
  const hook = Object.freeze({ state: () => snapshot() });
  Object.defineProperty(target, "__distill", { value: hook, writable: false, configurable: false, enumerable: false });
}
