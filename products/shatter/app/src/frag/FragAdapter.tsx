// T8b: Shatter's Frag adapter in the page: Frag in the right sidebar as parts (D-A12, packages/frag FragPanel parts mode),
// top to bottom: the Frag header (mark, name, Pause capture), Shatter's Clipboard and Copies, the chat (newest at the bottom)
// and the message box fixed at the bottom. Each session that has been in front keeps its own panel and thread (in memory, A:
// Run 1), kept by a FragKeeper: a React root per session rendering FragPanel into three detached elements, so a chat survives
// switching sessions and hiding the sidebar. Without window.fragHost (the browser build) there is no Frag at all.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AI_OFF_MESSAGE, FragMark, FragPanel, type AskFn, type PanelParts, type Rect } from "../../../../../packages/frag";
import { createShatterHost, nodePortOf, type ShatterHost, type ShatterView } from "./host";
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
  sessionId: string;
  parts: PanelParts;
  root: Root;
}

/** One FragPanel per session, each in its own React root over three detached elements (the sidebar places the front one's). */
export interface FragKeeper {
  get(sessionId: string): KeptPanel;
  all(): KeptPanel[];
  /** Forget a session's panel (its thread): the root is unmounted after the current commit. */
  drop(sessionId: string): void;
  /** Drop every kept session that is not in `ids` (a session that was deleted). */
  keepOnly(ids: Iterable<string>): void;
  dispose(): void;
}

export function createFragKeeper(): FragKeeper {
  const kept = new Map<string, KeptPanel>();
  const part = (name: string) => {
    const el = document.createElement("div");
    el.className = `fragside-part fragside-part-${name}`;
    return el;
  };
  // Not while React is committing the tree that asked for it.
  const unmountLater = (roots: Root[]) => void setTimeout(() => roots.forEach((r) => r.unmount()), 0);
  const drop = (sessionId: string) => {
    const k = kept.get(sessionId);
    if (!k) return;
    kept.delete(sessionId);
    k.parts.header.remove();
    k.parts.thread.remove();
    k.parts.composer.remove();
    unmountLater([k.root]);
  };
  return {
    get(sessionId) {
      let k = kept.get(sessionId);
      if (!k) {
        const container = document.createElement("div");
        k = { sessionId, parts: { header: part("header"), thread: part("thread"), composer: part("composer") }, root: createRoot(container) };
        kept.set(sessionId, k);
      }
      return k;
    },
    all: () => [...kept.values()],
    drop,
    keepOnly(ids) {
      const keep = new Set(ids);
      for (const id of [...kept.keys()]) if (!keep.has(id)) drop(id);
    },
    dispose() {
      const roots = [...kept.values()].map((k) => k.root);
      kept.clear();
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
  /** The session in front, or null. */
  sessionId: string | null;
  paused: boolean;
  onTogglePaused: () => void;
  /** Pin to Clipboard; a rejection is shown next to the button. */
  onPin: (sessionId: string, text: string) => unknown;
  /** Shatter's own sidebar sections (Clipboard and Copies). */
  children?: ReactNode;
  /** The panels per session; given by useFragAdapter so they outlive the sidebar. Default: kept while this is mounted. */
  keeper?: FragKeeper;
}

/** The Frag parts around Shatter's Clipboard and Copies, as siblings: header, children, thread, composer (last). */
export function FragSidebarParts({ host, ask, aiOff, sessionId, paused, onTogglePaused, onPin, children, keeper }: FragSidebarPartsProps) {
  const [own] = useState(() => (keeper ? null : createFragKeeper()));
  const k = keeper ?? own!;
  useEffect(() => () => own?.dispose(), [own]);
  const header = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLDivElement>(null);

  // Every session's panel gets the latest props; the front one's three elements go into the sidebar.
  // (A session's root is made here the first time it is in front, so sessionId is a dependency too.)
  useLayoutEffect(() => {
    const front = sessionId ? k.get(sessionId) : null;
    for (const p of k.all()) {
      p.root.render(
        <FragPanel
          host={host}
          ask={ask}
          aiOff={aiOff}
          parts={p.parts}
          noPicture={() => host.noPictureReason()}
          headerExtra={<PauseToggle paused={paused} onToggle={onTogglePaused} />}
          answerActions={(a) => <PinButton pin={() => onPin(p.sessionId, a.text)} />}
        />,
      );
    }
    place(header.current, front?.parts.header ?? null);
    place(thread.current, front?.parts.thread ?? null);
    place(composer.current, front?.parts.composer ?? null);
  }, [k, sessionId, host, ask, aiOff, paused, onTogglePaused, onPin]);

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
        {!sessionId && aiOff && (
          <p className="fragp-hint fragside-off" data-testid="ai-off">
            {AI_OFF_MESSAGE}
          </p>
        )}
        <div className="fragside-mount" ref={composer} />
      </div>
    </>
  );
}

/** What Shell knows of the view in front. */
export interface FragViewInput {
  kind: "web" | "vnc";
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
}

export interface FragAdapter {
  host: ShatterHost;
  ask: AskFn;
  aiOff: boolean;
  paused: boolean;
  togglePaused: () => void;
  pin: (sessionId: string, text: string) => Promise<unknown>;
  keeper: FragKeeper;
}

/** The capture element of the view in front: ViewingArea's web-frame (S14: the framed page) or VncView's [data-testid="vnc-view"] (data-frag-capture). */
function captureRect(): Rect | null {
  const el = typeof document === "undefined" ? null : document.querySelector<HTMLElement>("[data-frag-capture]");
  if (!el || !el.isConnected || el.closest("[hidden]")) return null;
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

/** null without window.fragHost (the browser build); else Shatter's Host API over the view in front and the sidebar's state. */
export function useFragAdapter(state: FragShellState): FragAdapter | null {
  const [bridge] = useState(() => (typeof window === "undefined" ? undefined : window.fragHost));
  const [aiOff, setAiOff] = useState(false);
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
            view: (): ShatterView | null => {
              const { session, view, stale } = live.current.state;
              if (!session || !view) return null;
              const where = nodePortOf(view);
              return { kind: view.kind, rect: captureRect(), ...(where ?? {}), session: session.name, stale, ...(view.title ? { title: view.title } : {}) };
            },
          })
        : null,
    [bridge],
  );
  const ask = useMemo<AskFn | null>(() => (bridge ? (req) => bridge.ask(req) : null), [bridge]);
  const pin = useCallback((sessionId: string, text: string) => (bridge ? bridge.pin({ sessionId, text }) : Promise.reject(new Error("Frag is not available here."))), [bridge]);
  const togglePaused = useCallback(() => setPaused((p) => !p), []);

  // The engine's state is asked once; until it answers, Send stays available.
  useEffect(() => {
    if (!bridge) return;
    let on = true;
    bridge.status().then(
      (s) => {
        if (on) setAiOff(s?.route === "off");
      },
      () => undefined,
    );
    return () => {
      on = false;
    };
  }, [bridge]);

  if (!bridge || !host || !ask) return null;
  return { host, ask, aiOff, paused, togglePaused, pin, keeper };
}
