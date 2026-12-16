// SPDX-License-Identifier: AGPL-3.0-only
// T1: what `window.__jolt.state()` returns, the read-only test hook (reference/HOOK.md, version 1).
// A fresh plain object on every call: changing it never changes the app. Later tasks add fields.
import type { NettingStatus } from "../contract";
import type { AuraGround, Theme } from "./prefs";

/** The flame accent (SPEC "Screens and layout"); the app's token layer sets --jolt-accent to it (shell.css). */
export const ACCENT = "#E25822";

export type ColumnState = "expanded" | "collapsed";

export interface FolderTab {
  id: string;
  title: string;
  /** The tab's own path (README "Prototype layout": netting://shared/… or <pc>:/…). */
  path: string;
  /** T3: that tab's history as activePath-style strings, oldest first in back, the nearest last in both. */
  back?: string[];
  forward?: string[];
  /** R2-2: the pick request this tab answers (null: none). */
  request?: string | null;
}

/** R2-2: the request of the tab in front (test/R2-2-CONTRACT.md section 3). */
export interface RequestSnapshot {
  id: string;
  host: string;
  mode: "pick" | "save";
  accepts: string[];
}

/** T3: the explorer's part of the snapshot (test/T3-CONTRACT.md section 2). */
export interface ExplorerSnapshot {
  activePath: string;
  selection: string[];
  view: "list" | "grid";
  frequent: { name: string; path: string; pinned: boolean }[];
  history: { name: string; path: string }[];
  /** T4 (J8): the key-file log, oldest first: `{ at, pattern, action }` only (test/T4-CONTRACT.md section 6). */
  keyfileLog?: { at: string; pattern: string; action: string }[];
  /** T9b: the .jolt / .zip on screen (test/T9b-CONTRACT.md section 2): null outside one. */
  archive?: { path: string; kind: "generic" | "app-session"; writable: boolean } | null;
}

export interface ShellSnapshot {
  theme: Theme;
  aura: AuraGround;
  /** The accent in use (the computed --jolt-accent), or null to report ACCENT. */
  accent: string | null;
  openCollapsed: boolean;
  clipboardCollapsed: boolean;
  tabs: readonly FolderTab[];
  /** The index of the tab in front. */
  activeTab: number;
  /** T2: the Netting state the status pill shows. */
  netting: NettingStatus;
  /** T3: the explorer (absent: the T1/T2 defaults below). */
  explorer?: ExplorerSnapshot;
  /** T6: the Clipboard panel (absent: no clips, filter "all"). */
  clips?: ClipsSnapshot;
  /** T7: the Pinned and Other PCs rows (absent: none). */
  pins?: PinsSnapshot;
  /** R2-2: the request of the tab in front (absent: none). */
  request?: RequestSnapshot | null;
}

/** T7: `pins` of the hook (test/T7-CONTRACT.md section 2): ids and flags only, never content, labels or previews. */
export interface PinsSnapshot {
  pinned: string[];
  peers: { clipId: string; deviceId: string; pulled: boolean }[];
}

/** T6: `clips` of the hook (test/T6-CONTRACT.md section 2): the rows after the filters, and the type filter in force. */
export interface ClipsSnapshot {
  count: number;
  filter: "all" | "text" | "images" | "code";
}

export interface RefStateV1 extends ExplorerSnapshot {
  version: 1;
  theme: Theme;
  aura: AuraGround;
  /** #RRGGBB, upper case. */
  accent: string;
  columns: { open: ColumnState; clipboard: ColumnState };
  tabs: FolderTab[];
  activeTab: number;
  /** T2: always the status pill's data-state. */
  netting: NettingStatus;
  /** T6: exactly { count, filter }. */
  clips: ClipsSnapshot;
  /** T7: exactly { pinned, peers }. */
  pins: PinsSnapshot;
  /** R2-2: the request of the tab in front, or null (absent only when the shell gives none, e.g. unit tests of T1). */
  request?: RequestSnapshot | null;
}

/** A CSS colour value as #RRGGBB upper case when it is a hex colour; an empty value is ACCENT (no stylesheet, e.g. the unit
 *  tests); any other value is passed on as it is, so a wrong token shows in the hook instead of being hidden. */
export function hexColour(value: string | null | undefined): string {
  const v = (value ?? "").trim();
  const long = /^#([0-9a-f]{6})$/i.exec(v);
  if (long) return `#${long[1].toUpperCase()}`;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toUpperCase();
  return v === "" ? ACCENT : v;
}

export function refState(s: ShellSnapshot): RefStateV1 {
  const e = s.explorer;
  return {
    version: 1,
    theme: s.theme,
    aura: s.aura,
    accent: hexColour(s.accent),
    columns: { open: s.openCollapsed ? "collapsed" : "expanded", clipboard: s.clipboardCollapsed ? "collapsed" : "expanded" },
    tabs: s.tabs.map((t) => ({ id: t.id, title: t.title, path: t.path, ...(t.back ? { back: [...t.back] } : {}), ...(t.forward ? { forward: [...t.forward] } : {}), ...(t.request ? { request: t.request } : {}) })),
    activeTab: s.activeTab,
    netting: s.netting,
    activePath: e?.activePath ?? "netting://shared/",
    selection: [...(e?.selection ?? [])],
    view: e?.view ?? "list",
    frequent: (e?.frequent ?? []).map((f) => ({ name: f.name, path: f.path, pinned: f.pinned })),
    history: (e?.history ?? []).map((h) => ({ name: h.name, path: h.path })),
    keyfileLog: (e?.keyfileLog ?? []).map((k) => ({ at: k.at, pattern: k.pattern, action: k.action })),
    archive: e?.archive ? { path: e.archive.path, kind: e.archive.kind, writable: e.archive.writable } : null,
    clips: { count: s.clips?.count ?? 0, filter: s.clips?.filter ?? "all" },
    pins: {
      pinned: [...(s.pins?.pinned ?? [])],
      peers: (s.pins?.peers ?? []).map((p) => ({ clipId: p.clipId, deviceId: p.deviceId, pulled: p.pulled })),
    },
    ...(s.request !== undefined ? { request: s.request ? { id: s.request.id, host: s.request.host, mode: s.request.mode, accepts: [...s.request.accepts] } : null } : {}),
  };
}

/** The accent the page really paints with: the computed --jolt-accent on <html> (null when unknown, e.g. without CSS). */
export function computedAccent(root: HTMLElement = document.documentElement): string | null {
  try {
    const v = getComputedStyle(root).getPropertyValue("--jolt-accent").trim();
    return v || null;
  } catch {
    return null;
  }
}

export interface JoltHook {
  state(): RefStateV1;
}

/** Put the hook on window (once); `read` gives the shell's latest snapshot. Returns a function that removes it. */
export function installHook(read: () => ShellSnapshot, target: Window = window): () => void {
  const hook: JoltHook = Object.freeze({ state: () => refState(read()) });
  (target as unknown as { __jolt?: JoltHook }).__jolt = hook;
  return () => {
    const w = target as unknown as { __jolt?: JoltHook };
    if (w.__jolt === hook) delete w.__jolt;
  };
}
