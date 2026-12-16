// T1: what `window.__shatter.state()` returns, the read-only test hook (reference/HOOK.md, version 1).
// A fresh plain object on every call: changing it never changes the app.
import type { AuraGround, Mode, Theme } from "./prefs";
import type { Tab } from "./tabs";
import type { VpnSnapshot, VpnState } from "../native/bridge";
import { hookVpn } from "./vpn";

/** T2: a session as the hook gives it. */
export interface RefSession {
  id: string;
  name: string;
  state: "wip" | "usable" | "archived";
  pinned: boolean;
  tags: string[];
}

export interface ShellSnapshot {
  tabs: readonly Tab[];
  active: string | null;
  theme: Theme;
  aura: AuraGround;
  left: boolean;
  right: boolean;
  mode: Mode;
  port: number;
  /** T2: the sessions in the Sessions list's order (pinned first, then newest lastActivity first). */
  sessions: readonly RefSession[];
  /** T3: the mesh VPN watcher's snapshot (off when absent). */
  vpn?: VpnSnapshot;
  /** T4: the last 20 clips from Collide (clips.ts transfersOf), newest first. */
  transfers?: readonly RefTransfer[];
  /** T5: the right sidebar's lists (the active session's, newest first) and its sections. */
  clipboard?: readonly RefClipRow[];
  copies?: readonly RefClipRow[];
  rightSidebar?: { clipboardCollapsed: boolean; copiesCollapsed: boolean };
  /** T6: the active session's summaries (oldest first) and the inbox's Unsorted files. */
  summaries?: readonly RefSummary[];
  inbox?: { unsorted: readonly RefUnsorted[] };
  /** T7: the active session's shortcuts (saved order) and its web view. */
  shortcuts?: readonly RefShortcut[];
  viewer?: RefViewer;
  /** T8: the active session's embedded VNC view. */
  vnc?: RefVnc;
  /** T9: saved ports per node, the active session's PortConnections and the Open port dialog. */
  savedPorts?: Record<string, number[]>;
  portConnections?: readonly RefPortConnection[];
  openPort?: RefOpenPort;
  /** T10: the active session's saved chats in list order (pinned first, then newest first). */
  savedChats?: readonly RefSavedChat[];
  /** S13: the Project Iron builds section's last launcher answer. */
  builds?: RefBuilds;
  /** S16: Frag's thread in front, its label and the kept threads; only with window.fragHost (desktop). */
  frag?: RefFrag;
}

/** S16 (S16-CONTRACT.md section 3): present only in the desktop app (window.fragHost). */
export interface RefFrag {
  threadKey: string | null;
  label: string | null;
  threads: string[];
  /** S6: the engine's last route; null = not known yet (AI hidden). Left out by a snapshot that has none. */
  route?: "netting" | "claude" | "off" | null;
}

/** S13 (reference/HOOK.md, "Fields added in S13"). */
export interface RefBuilds {
  online: boolean;
  apps: { name: string; status: string; running: boolean; web: boolean }[];
}
export const BUILDS_NONE: RefBuilds = { online: false, apps: [] };

/** T10 (reference/HOOK.md, "Fields added in T10"). */
export interface RefSavedChat {
  id: string;
  label: string;
  kind: "claude-code" | "agent-chat";
  node: string;
  port: number;
  chatRef: string;
  pinned: boolean;
}

/** T9 (reference/HOOK.md, "Fields added in T9"). */
export interface RefPortConnection {
  node: string;
  port: number;
  kind: "web" | "vnc";
  target: string;
}
export interface RefOpenPort {
  open: boolean;
  scanning: string | null;
  scanned: { node: string; ports: number[] }[];
}
export const OPEN_PORT_NONE: RefOpenPort = { open: false, scanning: null, scanned: [] };

/** T8: the active session's embedded VNC view (reference/HOOK.md, "Fields added in T8"). */
export interface RefVnc {
  state: "none" | "connecting" | "connected" | "disconnected";
  target: string | null;
  viewOnly: boolean;
  fit: boolean;
  fullscreen: boolean;
  frames: number;
  barHidden: boolean;
}
export const VNC_NONE: RefVnc = { state: "none", target: null, viewOnly: true, fit: true, fullscreen: false, frames: 0, barHidden: false };

/** T7: a shortcut as the hook gives it. */
export interface RefShortcut {
  id: string;
  label: string;
  type: "web" | "vnc" | "claude-code" | "folder" | "app";
  target: string;
  opensIn: "viewing-area" | "vnc-embedded" | "external";
}
/** T7: the active session's web view. */
export interface RefViewer {
  mode: "none" | "view-only" | "control";
  shortcut: string | null;
  stale: boolean;
  staleSince: string | null;
  /** S14: the web view's device frame; "fit" with no view and for VNC. */
  frame: "phone" | "tablet" | "fit";
  /** S2: present only while a Collide tab is in front. */
  kind?: "collide";
  collide?: RefCollide;
}

/** S2 (reference/HOOK.md, "Fields added in S2"): the Collide tab in front. */
export interface RefCollide {
  name: string;
  file: string;
  format: "collide" | "markdown" | "png";
  dirty: boolean;
  shapes: number;
  text: string | null;
}
export const VIEWER_NONE: RefViewer = { mode: "none", shortcut: null, stale: false, staleSince: null, frame: "fit" };

/** T6: a summary as the hook gives it. */
export interface RefSummary {
  id: string;
  source: "hook" | "pasted" | "grant";
  savedTo: string;
}
/** T6: an inbox file that matched no session. */
export interface RefUnsorted {
  name: string;
  kind: "summary" | "clip";
  session: string | null;
}

/** T5: a row of the Clipboard or Copies list as the hook gives it. */
export interface RefClipRow {
  id: string;
  name: string;
  type: string;
  origin: string;
  sourcePC: string;
  flagged: boolean;
}

/** T4: a clip that came from Collide, as the hook gives it. */
export interface RefTransfer {
  id: string;
  kind: "snip" | "markdown";
  name: string;
  from: string;
  at: string;
}

/** T3: a node as the hook gives it (no OS, no login). */
export interface RefNode {
  name: string;
  address: string;
  online: boolean;
}

export interface RefStateV1 {
  version: 1;
  /** "empty" (no tab in front: the empty session area) or the kind of the tab in front ("settings"; T2: "session"). */
  view: string;
  tabs: { id: string; kind: string; title: string; sessionId: string | null }[];
  theme: Theme;
  aura: AuraGround;
  sidebar: { left: boolean; right: boolean };
  mode: Mode;
  port: number;
  /** T2 */
  sessions: RefSession[];
  /** T2: the id of the session whose tab is in front, or null. */
  activeSession: string | null;
  /** T3 */
  vpn: { state: VpnState; self: RefNode | null; nodes: RefNode[] };
  /** T4 */
  transfers: RefTransfer[];
  /** T5 */
  clipboard: RefClipRow[];
  copies: RefClipRow[];
  rightSidebar: { open: boolean; clipboardCollapsed: boolean; copiesCollapsed: boolean };
  /** T6 */
  summaries: RefSummary[];
  inbox: { unsorted: RefUnsorted[] };
  /** T7 */
  shortcuts: RefShortcut[];
  viewer: RefViewer;
  /** T8 */
  vnc: RefVnc;
  /** T9 */
  savedPorts: Record<string, number[]>;
  portConnections: RefPortConnection[];
  openPort: RefOpenPort;
  /** T10 */
  savedChats: RefSavedChat[];
  /** S13 */
  builds: RefBuilds;
  /** S16: desktop only */
  frag?: RefFrag;
}

const row = (c: RefClipRow): RefClipRow => ({ id: c.id, name: c.name, type: c.type, origin: c.origin, sourcePC: c.sourcePC, flagged: c.flagged });

export function refState(s: ShellSnapshot): RefStateV1 {
  const front = s.tabs.find((t) => t.id === s.active);
  return {
    version: 1,
    view: front ? front.kind : "empty",
    tabs: s.tabs.map((t) => ({ id: t.id, kind: t.kind, title: t.title, sessionId: t.sessionId ?? null })),
    theme: s.theme,
    aura: s.aura,
    sidebar: { left: s.left, right: s.right },
    mode: s.mode,
    port: s.port,
    sessions: (s.sessions ?? []).map((x) => ({ id: x.id, name: x.name, state: x.state, pinned: x.pinned, tags: [...x.tags] })),
    activeSession: front?.kind === "session" ? (front.sessionId ?? null) : null,
    vpn: hookVpn(s.vpn),
    transfers: (s.transfers ?? []).map((t) => ({ id: t.id, kind: t.kind, name: t.name, from: t.from, at: t.at })),
    clipboard: (s.clipboard ?? []).map(row),
    copies: (s.copies ?? []).map(row),
    rightSidebar: { open: s.right, clipboardCollapsed: s.rightSidebar?.clipboardCollapsed ?? false, copiesCollapsed: s.rightSidebar?.copiesCollapsed ?? false },
    summaries: (s.summaries ?? []).map((x) => ({ id: x.id, source: x.source, savedTo: x.savedTo })),
    inbox: { unsorted: (s.inbox?.unsorted ?? []).map((u) => ({ name: u.name, kind: u.kind, session: u.session })) },
    shortcuts: (s.shortcuts ?? []).map((x) => ({ id: x.id, label: x.label, type: x.type, target: x.target, opensIn: x.opensIn })),
    viewer: { ...(s.viewer ?? VIEWER_NONE) },
    vnc: { ...(s.vnc ?? VNC_NONE) },
    savedPorts: Object.fromEntries(Object.entries(s.savedPorts ?? {}).map(([k, v]) => [k, [...v]])),
    portConnections: (s.portConnections ?? []).map((c) => ({ node: c.node, port: c.port, kind: c.kind, target: c.target })),
    openPort: { open: s.openPort?.open ?? false, scanning: s.openPort?.scanning ?? null, scanned: (s.openPort?.scanned ?? OPEN_PORT_NONE.scanned).map((x) => ({ node: x.node, ports: [...x.ports] })) },
    savedChats: (s.savedChats ?? []).map((c) => ({ id: c.id, label: c.label, kind: c.kind, node: c.node, port: c.port, chatRef: c.chatRef, pinned: c.pinned })),
    builds: { online: s.builds?.online ?? false, apps: (s.builds?.apps ?? []).map((a) => ({ name: a.name, status: a.status, running: a.running, web: a.web })) },
    ...(s.frag ? { frag: { threadKey: s.frag.threadKey, label: s.frag.label, threads: [...s.frag.threads], ...(s.frag.route !== undefined ? { route: s.frag.route } : {}) } } : {}),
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
