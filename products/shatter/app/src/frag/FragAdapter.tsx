// T8b: Shatter's Frag adapter in the page: Frag in the right sidebar as parts (D-A12, packages/frag FragPanel parts mode),
// top to bottom: the Frag header (mark, name, Pause capture), Shatter's Clipboard and Copies, the chat (newest at the bottom)
// and the message box fixed at the bottom. Each thread key that has been in front keeps its own panel and thread (in memory,
// A: Run 1), kept by a FragKeeper: a React root per key rendering FragPanel into three detached elements, so a chat survives
// switching sessions and hiding the sidebar. S16: the key is the app for a web view (threads.ts: every page of Hoard is one
// thread, whatever the session), the session for a VNC view or no view. Without window.fragHost (the browser build) there is no Frag at all.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AI_OFF_MESSAGE, FragMark, FragPanel, type AskFn, type PanelParts, type Rect } from "../../../../../packages/frag";
import { createShatterHost, nodePortOf, viewLabel, type ShatterHost, type ShatterView } from "./host";
import { demoAppName, isAppThreadKey, threadKeyOf } from "./threads";
import { baseName } from "../collide/files";
import "./FragAdapter.css";

/** What electron/frag-preload.cjs exposes. */
export interface FragBridge {
  capture(rect: Rect): Promise<{ path: string; dataUrl: string; width: number; height: number }>;
  ask: AskFn;
  status(): Promise<{ route: "netting" | "claude" | "off"; detail: string }>;
  /** Pin to Clipboard: the answer as a text clip of the session (main: runtime.clips.add). */
  pin(req: { sessionId: string; text: string }): Promise<{ id: string; name: string }>;
}

declare global {
  interface Window {
    fragHost?: FragBridge;
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface KeptPanel {
  /** The thread key (threads.ts): an app key (http...) or a session id. */
  key: string;
  /** Alias of `key` (T8b name; the same value). */
  sessionId: string;
  parts: PanelParts;
  root: Root;
}

/** App threads kept at most; beyond it the least recently used app thread is dropped (A: threads live in memory only). */
export const MAX_APP_THREADS = 20;

/** One FragPanel per thread key, each in its own React root over three detached elements (the sidebar places the front one's). */
export interface FragKeeper {
  /** The panel of `key`, made on first use; the most recently used. */
  get(key: string): KeptPanel;
  all(): KeptPanel[];
  /** Forget a key's panel (its thread): the root is unmounted after the current commit. */
  drop(key: string): void;
  /** Drop every session-keyed panel whose key is not in `ids` (a session that was deleted); app threads are kept (A). */
  keepOnly(ids: Iterable<string>): void;
  /** Drop every session-keyed panel other than `front` that holds nothing (no question asked, no draft typed): a session
   *  that was in front with no view, then got a web view (an app thread), leaves no empty thread behind (A). */
  dropEmpty(front: string | null): void;
  dispose(): void;
}

/** A panel with no question in its thread and no text in its message box. */
const isEmptyPanel = (p: KeptPanel) =>
  !p.parts.thread.querySelector('[data-testid="msg-grant"], [data-testid="msg-frag"]') &&
  [...p.parts.composer.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input")].every((el) => !el.value);

export function createFragKeeper(maxAppThreads = MAX_APP_THREADS): FragKeeper {
  const kept = new Map<string, KeptPanel>();
  const used = new Map<string, number>();
  let tick = 0;
  const part = (name: string) => {
    const el = document.createElement("div");
    el.className = `fragside-part fragside-part-${name}`;
    return el;
  };
  // Not while React is committing the tree that asked for it.
  const unmountLater = (roots: Root[]) => void setTimeout(() => roots.forEach((r) => r.unmount()), 0);
  const drop = (key: string) => {
    const k = kept.get(key);
    used.delete(key);
    if (!k) return;
    kept.delete(key);
    k.parts.header.remove();
    k.parts.thread.remove();
    k.parts.composer.remove();
    unmountLater([k.root]);
  };
  return {
    get(key) {
      used.set(key, ++tick);
      let k = kept.get(key);
      if (!k) {
        const container = document.createElement("div");
        k = { key, sessionId: key, parts: { header: part("header"), thread: part("thread"), composer: part("composer") }, root: createRoot(container) };
        kept.set(key, k);
        if (isAppThreadKey(key)) {
          const apps = [...kept.keys()].filter(isAppThreadKey);
          if (apps.length > maxAppThreads) {
            apps.sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0));
            for (const old of apps.slice(0, apps.length - maxAppThreads)) if (old !== key) drop(old);
          }
        }
      }
      return k;
    },
    all: () => [...kept.values()],
    drop,
    keepOnly(ids) {
      const keep = new Set(ids);
      for (const id of [...kept.keys()]) if (!isAppThreadKey(id) && !keep.has(id)) drop(id);
    },
    dropEmpty(front) {
      for (const p of [...kept.values()]) if (p.key !== front && !isAppThreadKey(p.key) && isEmptyPanel(p)) drop(p.key);
    },
    dispose() {
      const roots = [...kept.values()].map((k) => k.root);
      kept.clear();
      used.clear();
      unmountLater(roots);
    },
  };
}

/** The element in `slot` is exactly `node` (or nothing). */
function place(slot: HTMLElement | null, node: HTMLElement | null) {
  if (!slot) return;
  if (!node) {
    if (slot.firstChild) slot.replaceChildren();
  } else if (slot.childNodes.length !== 1 || slot.firstChild !== node) slot.replaceChildren(node);
}

function PauseToggle({ paused, onToggle }: { paused: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="fragside-pause" aria-pressed={paused} title={paused ? "Capture is paused: questions go without a picture" : "Questions send a picture of the view in front"} onClick={onToggle}>
      Pause capture
    </button>
  );
}

function PinButton({ pin }: { pin: () => unknown }) {
  const [state, setState] = useState<{ kind: "idle" | "busy" | "done" | "error"; text?: string }>({ kind: "idle" });
  return (
    <>
      <button
        type="button"
        className="fragside-pin"
        disabled={state.kind === "busy"}
        onClick={async () => {
          setState({ kind: "busy" });
          try {
            await pin();
            setState({ kind: "done" });
          } catch (e) {
            setState({ kind: "error", text: message(e) });
          }
        }}
      >
        Pin to Clipboard
      </button>
      {state.kind === "done" && (
        <span className="fragside-note" role="status">
          Pinned
        </span>
      )}
      {state.kind === "error" && (
        <span className="fragside-note err" role="alert">
          {state.text}
        </span>
      )}
    </>
  );
}

export interface FragSidebarPartsProps {
  host: ShatterHost;
  ask: AskFn;
  aiOff: boolean;
  /** The session in front, or null ("Open a session to ask Frag."). Pin to Clipboard files the answer in it. */
  sessionId: string | null;
  /** S16: the thread shown (FragAdapter.threadKey). Default: sessionId. */
  threadKey?: string | null;
  paused: boolean;
  onTogglePaused: () => void;
  /** Pin to Clipboard; a rejection is shown next to the button. */
  onPin: (sessionId: string, text: string) => unknown;
  /** Shatter's own sidebar sections (Clipboard and Copies). */
  children?: ReactNode;
  /** The panels per thread key; given by useFragAdapter so they outlive the sidebar. Default: kept while this is mounted. */
  keeper?: FragKeeper;
}

/** The Frag parts around Shatter's Clipboard and Copies, as siblings: header, children, thread, composer (last). */
export function FragSidebarParts({ host, ask, aiOff, sessionId, threadKey, paused, onTogglePaused, onPin, children, keeper }: FragSidebarPartsProps) {
  const [own] = useState(() => (keeper ? null : createFragKeeper()));
  const k = keeper ?? own!;
  useEffect(() => () => own?.dispose(), [own]);
  const key = sessionId ? (threadKey === undefined ? sessionId : threadKey) : null;
  // Pin to Clipboard files the answer in the session in front at the click, not in the thread's key (an app thread spans sessions).
  const front = useRef(sessionId);
  front.current = sessionId;
  const header = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLDivElement>(null);

  // Every kept panel gets the latest props; the front one's three elements go into the sidebar.
  // (A key's root is made here the first time it is in front, so the key is a dependency too.)
  useLayoutEffect(() => {
    const shown = key ? k.get(key) : null;
    k.dropEmpty(key);
    for (const p of k.all()) {
      p.root.render(
        <FragPanel
          host={host}
          ask={ask}
          aiOff={aiOff}
          parts={p.parts}
          noPicture={() => host.noPictureReason()}
          headerExtra={<PauseToggle paused={paused} onToggle={onTogglePaused} />}
          answerActions={(a) => <PinButton pin={() => (front.current ? onPin(front.current, a.text) : Promise.reject(new Error("Open a session to pin to its Clipboard.")))} />}
        />,
      );
    }
    place(header.current, shown?.parts.header ?? null);
    place(thread.current, shown?.parts.thread ?? null);
    // S6: with AI off (or not known yet) FragPanel's composer is not shown at all (no box, Subject picker or Send);
    // the line below says why. The detached composer keeps any draft for when AI comes back.
    place(composer.current, aiOff ? null : (shown?.parts.composer ?? null));
  }, [k, key, host, ask, aiOff, paused, onTogglePaused, onPin]);

  return (
    <>
      <div className="fragside-header" data-testid="frag-header">
        {!sessionId && (
          <div className="fragp-head">
            <FragMark size={22} />
            <span className="fragp-word">Frag</span>
            <span className="fragp-extra">
              <PauseToggle paused={paused} onToggle={onTogglePaused} />
            </span>
          </div>
        )}
        <div className="fragside-mount" ref={header} />
      </div>
      {children}
      <div className="fragside-thread" data-testid="frag-thread">
        {!sessionId && (
          <p className="fragside-empty" data-testid="frag-nosession">
            Open a session to ask Frag.
          </p>
        )}
        <div className="fragside-mount" ref={thread} />
      </div>
      <div className="fragside-composer" data-testid="frag-composer">
        {aiOff && (
          <p className="fragp-hint fragside-off" data-testid="ai-off">
            {AI_OFF_MESSAGE}
          </p>
        )}
        <div className="fragside-mount" ref={composer} hidden={aiOff} />
      </div>
    </>
  );
}

/** What Shell knows of the view in front. */
export interface FragViewInput {
  /** S2: "collide" = a Collide tab; `url` is then its file's path. */
  kind: "web" | "vnc" | "collide";
  url: string;
  title?: string;
}

/** The stale state Frag uses: the shell's (banner) stale, or a VNC view that is not connected (connecting, or the connection
 *  closed: its canvas is not a live picture). True frozen-frame detection is Run 2 (ISSUES 17). */
export function fragStale(stale: boolean, vncState: "connecting" | "connected" | "disconnected" | null): boolean {
  return stale || (vncState !== null && vncState !== "connected");
}

export interface FragShellState {
  /** Every session's id: a kept thread of a session that is gone is dropped. Left out: nothing is dropped. */
  sessionIds?: readonly string[];
  /** The session in front, or null (none, or Settings in front). */
  session: { id: string; name: string } | null;
  /** Its open view, or null. */
  view: FragViewInput | null;
  /** No live picture: the stale banner is up for that view, or its VNC connection is not connected (fragStale). */
  stale: boolean;
  /** S16: the launcher's last /status rows (name, port): a localhost web view on a row's port is labelled with its name. */
  builds?: readonly { name: string; port: number }[];
  /** S6: whether the right sidebar is shown (default true); the status is asked every FRAG_STATUS_REFRESH_MS only while it is. */
  sidebarShown?: boolean;
}

/** S6: how often the engine's status is asked again while the right sidebar is shown (A: 30 s). */
export const FRAG_STATUS_REFRESH_MS = 30_000;

export type FragRoute = "netting" | "claude" | "off";
const ROUTES: readonly unknown[] = ["netting", "claude", "off"];

export interface FragAdapter {
  host: ShatterHost;
  ask: AskFn;
  aiOff: boolean;
  paused: boolean;
  togglePaused: () => void;
  pin: (sessionId: string, text: string) => Promise<unknown>;
  keeper: FragKeeper;
  /** S16: the thread of the session in front (threads.ts threadKeyOf), null with no session. */
  threadKey: string | null;
  /** S16: viewLabel of the view in front, null with none (the hook's frag.label). */
  label: string | null;
  /** S6: the engine's last route; null = no answer yet, or the last ask failed (unknown = AI hidden). */
  route: FragRoute | null;
  /** S6: ask the engine's status now (Shell calls it after a Settings -> Frag save). */
  refresh: () => void;
}

/** The capture element of the view in front: ViewingArea's web-frame (S14: the framed page), VncView's [data-testid="vnc-view"] or (S2) a Collide tab's collide-area (data-frag-capture). */
function captureRect(): Rect | null {
  const el = typeof document === "undefined" ? null : document.querySelector<HTMLElement>("[data-frag-capture]");
  if (!el || !el.isConnected || el.closest("[hidden]")) return null;
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

/** The view in front as the Host API sees it (S16: `app` set for a demo app's web view), or null. */
function shatterView({ session, view, stale, builds }: FragShellState, rect: Rect | null): ShatterView | null {
  if (!session || !view) return null;
  const where = nodePortOf(view);
  const app = view.kind === "web" ? demoAppName(view.url, builds ?? []) : view.kind === "collide" ? baseName(view.url) : null;
  return { kind: view.kind, rect, ...(where ?? {}), session: session.name, stale, ...(view.title ? { title: view.title } : {}), ...(app ? { app } : {}) };
}

/** null without window.fragHost (the browser build); else Shatter's Host API over the view in front and the sidebar's state. */
export function useFragAdapter(state: FragShellState): FragAdapter | null {
  const [bridge] = useState(() => (typeof window === "undefined" ? undefined : window.fragHost));
  const [paused, setPaused] = useState(false);
  const live = useRef({ state, paused });
  live.current = { state, paused };
  const [keeper] = useState(createFragKeeper);
  useEffect(() => () => keeper.dispose(), [keeper]);
  const ids = state.sessionIds;
  useEffect(() => {
    if (ids) keeper.keepOnly(ids);
  }, [keeper, ids]);

  const host = useMemo(
    () =>
      bridge
        ? createShatterHost({
            bridge,
            paused: () => live.current.paused,
            view: (): ShatterView | null => (live.current.state.session && live.current.state.view ? shatterView(live.current.state, captureRect()) : null),
          })
        : null,
    [bridge],
  );
  const ask = useMemo<AskFn | null>(() => (bridge ? (req) => bridge.ask(req) : null), [bridge]);
  const pin = useCallback((sessionId: string, text: string) => (bridge ? bridge.pin({ sessionId, text }) : Promise.reject(new Error("Frag is not available here."))), [bridge]);
  const togglePaused = useCallback(() => setPaused((p) => !p), []);

  // S6: the engine's route. Unknown (no answer yet, a rejection, an answer that is not a route) = AI hidden; only
  // "netting" or "claude" shows the AI actions. An answer older than the newest one asked is ignored.
  const [route, setRoute] = useState<FragRoute | null>(null);
  const asked = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const refresh = useCallback(() => {
    if (!bridge) return;
    const n = ++asked.current;
    let answer: Promise<{ route?: unknown } | undefined>;
    try {
      answer = Promise.resolve(bridge.status());
    } catch (e) {
      answer = Promise.reject(e);
    }
    answer.then(
      (s) => {
        if (!alive.current || n !== asked.current) return;
        setRoute(s && ROUTES.includes(s.route) ? (s.route as FragRoute) : null);
      },
      () => {
        if (alive.current && n === asked.current) setRoute(null);
      },
    );
  }, [bridge]);
  // Asked at once, then every FRAG_STATUS_REFRESH_MS while the sidebar is shown; showing it again asks at once (A).
  const shown = state.sidebarShown ?? true;
  const first = useRef(true);
  useEffect(() => {
    if (!bridge) return;
    if (first.current || shown) refresh();
    first.current = false;
    if (!shown) return;
    const t = setInterval(refresh, FRAG_STATUS_REFRESH_MS);
    return () => clearInterval(t);
  }, [bridge, shown, refresh]);
  const aiOff = route !== "netting" && route !== "claude";

  if (!bridge || !host || !ask) return null;
  const threadKey = state.session ? threadKeyOf(state.view, state.session.id) : null;
  const front = shatterView(state, null);
  return { host, ask, aiOff, paused, togglePaused, pin, keeper, threadKey, label: front ? viewLabel(front) : null, route, refresh };
}
