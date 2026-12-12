// T8a: Collide's Frag adapter in the page: the Frag button (sidebar top block), the docked right panel (packages/frag
// FragPanel) and the hook that wires them to window.fragHost (electron/frag-preload.cjs). Without window.fragHost (the
// browser build) there is no Frag at all and Collide behaves exactly as before.
import { useCallback, useEffect, useMemo, useRef, useState, type Ref, type RefObject } from "react";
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

export function FragButton({ open, onToggle, buttonRef }: { open: boolean; onToggle: () => void; buttonRef?: Ref<HTMLButtonElement> }) {
  return (
    <button ref={buttonRef} type="button" className="btn wide" data-testid="frag-button" aria-pressed={open} title="Frag" onClick={onToggle}>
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
  /** Where the focus goes when the dock closes with the focus in it (the Frag button). */
  returnFocus?: () => void;
}

/** The right panel. Mounted the first time it opens, then only hidden, so the conversation survives closing it.
 *  Opening focuses the message box; Escape in the dock closes it; closing puts the focus back on the Frag button. */
export function FragDock({ open, host, ask, aiOff, onClose, returnFocus }: FragDockProps) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const dock = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);
  const back = useRef(returnFocus);
  back.current = returnFocus;
  useEffect(() => {
    const el = dock.current;
    if (open) dock.current?.querySelector<HTMLTextAreaElement>("textarea:not(:disabled)")?.focus();
    else if (wasOpen.current) {
      // Hidden, the dock lost the focus to the page (or still holds it): give it back to the Frag button.
      const active = document.activeElement;
      if (!active || active === document.body || (el && el.contains(active))) back.current?.();
    }
    wasOpen.current = open;
  }, [open, mounted]);
  if (!mounted) return null;
  return (
    <aside
      ref={dock}
      className="fragdock"
      data-testid="frag-dock"
      aria-label="Frag dock"
      hidden={!open}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        // Collide's window-level keys (Esc elsewhere) do not also see this one.
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        onClose();
      }}
    >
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
  /** The Frag button's ref (FragButton buttonRef), and focusing it (FragDock returnFocus). */
  buttonRef: RefObject<HTMLButtonElement>;
  focusButton: () => void;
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

  const buttonRef = useRef<HTMLButtonElement>(null);
  const focusButton = useCallback(() => buttonRef.current?.focus(), []);

  // The engine's state is asked on mount and again each time the dock opens; until it answers, Send stays available.
  const asked = useRef(false);
  useEffect(() => {
    if (!bridge || (asked.current && !open)) return;
    asked.current = true;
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
  return { open, toggle, close, host, ask, aiOff, buttonRef, focusButton };
}
