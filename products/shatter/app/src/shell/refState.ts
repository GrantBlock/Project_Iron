// T1: what `window.__shatter.state()` returns, the read-only test hook (reference/HOOK.md, version 1).
// A fresh plain object on every call: changing it never changes the app.
import type { AuraGround, Mode, Theme } from "./prefs";
import type { Tab } from "./tabs";

export interface ShellSnapshot {
  tabs: readonly Tab[];
  active: string | null;
  theme: Theme;
  aura: AuraGround;
  left: boolean;
  right: boolean;
  mode: Mode;
  port: number;
}

export interface RefStateV1 {
  version: 1;
  /** "empty" (no tab in front: the empty session area) or the kind of the tab in front ("settings"; T2: "session"). */
  view: string;
  tabs: { id: string; kind: string; title: string }[];
  theme: Theme;
  aura: AuraGround;
  sidebar: { left: boolean; right: boolean };
  mode: Mode;
  port: number;
}

export function refState(s: ShellSnapshot): RefStateV1 {
  const front = s.tabs.find((t) => t.id === s.active);
  return {
    version: 1,
    view: front ? front.kind : "empty",
    tabs: s.tabs.map((t) => ({ id: t.id, kind: t.kind, title: t.title })),
    theme: s.theme,
    aura: s.aura,
    sidebar: { left: s.left, right: s.right },
    mode: s.mode,
    port: s.port,
  };
}

export interface ShatterHook {
  state(): RefStateV1;
}

/** Put the hook on window (once); `read` gives the shell's latest snapshot. Returns a function that removes it. */
export function installHook(read: () => ShellSnapshot, target: Window = window): () => void {
  const hook: ShatterHook = Object.freeze({ state: () => refState(read()) });
  (target as unknown as { __shatter?: ShatterHook }).__shatter = hook;
  return () => {
    const w = target as unknown as { __shatter?: ShatterHook };
    if (w.__shatter === hook) delete w.__shatter;
  };
}
