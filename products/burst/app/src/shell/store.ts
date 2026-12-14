// SPDX-License-Identifier: AGPL-3.0-only
// The shell's state (B01): one small external store read by the React frame (useSyncExternalStore) and by the
// read-only test hook window.__burst.state() (reference/HOOK.md). No persistence in B01 (settings are B06).

export type View = "day" | "week" | "month";
export type Lanes = "off" | "agent" | "device";
export type Scope = "local" | "shared";
export type ColumnState = "expanded" | "collapsed";
export type ThemeLook = "light" | "dark";

export interface ShellState {
  theme: ThemeLook;
  view: View;
  lanes: Lanes;
  scope: Scope;
  columns: { left: ColumnState; right: ColumnState };
}

/** The mauve-gray accent (SPEC, B01); the same value as --accent in shell.css, in every theme. */
export const ACCENT = "#8F8793";

/** Defaults: Week (O6, A), Shared (O9), lanes Off (A), both sidebars expanded. */
export const defaultState = (theme: ThemeLook = "light"): ShellState => ({
  theme,
  view: "week",
  lanes: "off",
  scope: "shared",
  columns: { left: "expanded", right: "expanded" },
});

export interface Store {
  get(): ShellState;
  set(patch: Partial<ShellState>): void;
  subscribe(fn: () => void): () => void;
}

export function createStore(initial: ShellState): Store {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      subs.forEach((fn) => fn());
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export interface BurstHookState {
  version: 1;
  app: "Burst";
  accent: string;
  theme: ThemeLook;
  view: View;
  lanes: Lanes;
  scope: Scope;
  columns: { left: ColumnState; right: ColumnState };
}

/** A fresh plain object each call, so changing it changes nothing in the app. */
export function snapshot(s: ShellState): BurstHookState {
  return { version: 1, app: "Burst", accent: ACCENT, theme: s.theme, view: s.view, lanes: s.lanes, scope: s.scope, columns: { left: s.columns.left, right: s.columns.right } };
}

/** Install window.__burst (read only: a frozen object whose one member is state()). */
export function installHook(store: Store, w: Window = window): void {
  Object.defineProperty(w, "__burst", { value: Object.freeze({ state: () => snapshot(store.get()) }), configurable: true });
}
