// T8a: Collide's Frag adapter in the page: the Frag button (sidebar top block), the docked right panel (packages/frag
// FragPanel) and the hook that wires them to window.fragHost (electron/frag-preload.cjs). Without window.fragHost (the
// browser build) there is no Frag at all and Collide behaves exactly as before.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { FragMark, FragPanel, type AskFn, type HostApi, type Rect } from "../../../../../packages/frag";
import { createCollideHost } from "./host";

/** What electron/frag-preload.cjs exposes. */
export interface FragBridge {
  capture(rect: Rect): Promise<{ path: string; dataUrl: string; width: number; height: number }>;
  ask: AskFn;
  status(): Promise<{ route: "netting" | "claude" | "off"; detail: string }>;
}

declare global {
  interface Window {
    fragHost?: FragBridge;
  }
}

export function FragButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="btn wide" data-testid="frag-button" aria-pressed={open} title="Frag" onClick={onToggle}>
      <FragMark size={16} />
      Frag
    </button>
  );
}

export interface FragDockProps {
  open: boolean;
  host: HostApi;
  ask: AskFn;
  aiOff: boolean;
  onClose: () => void;
}

/** The right panel. Mounted the first time it opens, then only hidden, so the conversation survives closing it. */
export function FragDock({ open, host, ask, aiOff, onClose }: FragDockProps) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <aside className="fragdock" data-testid="frag-dock" aria-label="Frag dock" hidden={!open}>
      <FragPanel host={host} ask={ask} aiOff={aiOff} onCollapse={onClose} />
    </aside>
  );
}

export interface FragAdapter {
  open: boolean;
  toggle: () => void;
  close: () => void;
  host: HostApi;
  ask: AskFn;
  aiOff: boolean;
}

/** The element's rect in CSS px, or null when it is not attached or hidden. */
function rectOf(el: HTMLElement | null): Rect | null {
  if (!el || !el.isConnected || el.closest("[hidden]")) return null;
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

/** null without window.fragHost; else the dock's state and Collide's Host API over the viewing area `viewingArea`.
 *  `tab` (optional) gives the front tab's title for the context. */
export function useFragAdapter(viewingArea: RefObject<HTMLElement | null>, tab?: () => { title?: string; detail?: string }): FragAdapter | null {
  const [bridge] = useState(() => (typeof window === "undefined" ? undefined : window.fragHost));
  const [open, setOpen] = useState(false);
  const [aiOff, setAiOff] = useState(false);
  const tabRef = useRef(tab);
  tabRef.current = tab;

  const host = useMemo(
    () =>
      bridge
        ? createCollideHost({
            bridge,
            viewingRect: () => rectOf(viewingArea.current),
            tab: () => {
              const t = tabRef.current?.() ?? {};
              return Object.fromEntries(Object.entries(t).filter(([, v]) => typeof v === "string" && v)) as { title?: string; detail?: string };
            },
          })
        : null,
    [bridge, viewingArea],
  );
  const ask = useMemo<AskFn | null>(() => (bridge ? (req) => bridge.ask(req) : null), [bridge]);

  // The engine's state is asked each time the dock opens; until it answers, Send stays available.
  useEffect(() => {
    if (!open || !bridge) return;
    let live = true;
    bridge.status().then(
      (s) => {
        if (live) setAiOff(s?.route === "off");
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [open, bridge]);

  const toggle = useCallback(() => setOpen((o) => !o), []);
  const close = useCallback(() => setOpen(false), []);

  if (!bridge || !host || !ask) return null;
  return { open, toggle, close, host, ask, aiOff };
}
