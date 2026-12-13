// T8: an embedded VNC desktop in the viewing area (D3, improvement 5). noVNC draws the remote screen in its canvas;
// the session bar (the same toolbar as T7's web view) lies over the top of the view and hides itself after 3 s
// without pointer movement (A), coming back on movement or keyboard focus.
//   - View only (the default every time a view opens): noVNC's viewOnly, and T7's overlay over the screen, so no key or
//     pointer event reaches the server. Control: no overlay, the red frame (the danger token); never remembered.
//   - Fit (default on) scales the remote screen to the view (noVNC scaleViewport); off shows it 1:1.
//   - Send keys sends Ctrl+Alt+Del (Control only). Full screen puts the whole view (bar included) in full screen.
//   - Disconnect closes the connection and the view (main stops this PC's VNC server only when the helper started it);
//     a connection that ends by itself keeps the view with "Connection closed" until Close view or Disconnect.
// noVNC is loaded on first use (a dynamic import), so the shell and its unit tests never load it.
import { useEffect, useRef, useState } from "react";
import type RFB from "@novnc/novnc";
import { Icon } from "../ds";
import type { Shortcut } from "../native/shortcut";
import type { ViewMode } from "./ViewingArea";
import type { VncBackend, VncLink } from "./vnc";

export type VncState = "connecting" | "connected" | "disconnected";
export interface VncStatus {
  state: VncState;
  frames: number;
  fullscreen: boolean;
  barHidden: boolean;
}

/** The session bar hides itself after this long without pointer movement (A: 3 s). */
export const BAR_HIDE_MS = 3000;

export interface VncViewProps {
  sessionId: string;
  shortcut: Shortcut;
  /** host:port with the port filled in. */
  target: string;
  port: number;
  /** Settings → UltraVNC settings file (for the helper on Windows). */
  ultravncSettings?: string;
  backend: VncBackend;
  mode: ViewMode;
  fit: boolean;
  /** Settings → Control rule: shown as the Control button's title (not enforced, A). */
  controlRule: string;
  stale: boolean;
  onMode(m: ViewMode): void;
  onFit(fit: boolean): void;
  onStatus(s: Partial<VncStatus>): void;
  onDisconnect(): void;
  onClose(): void;
  onError(message: string): void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function VncView(p: VncViewProps) {
  const { shortcut, target, mode, fit, controlRule, stale } = p;
  const control = mode === "control";
  const view = useRef<HTMLDivElement | null>(null);
  const screen = useRef<HTMLDivElement | null>(null);
  const rfb = useRef<RFB | null>(null);
  const [state, setState] = useState<VncState>("connecting");
  const [hidden, setHidden] = useState(false);
  const cb = useRef(p);
  cb.current = p;
  const settings = useRef({ control, fit });
  settings.current = { control, fit };

  // One connection per mounted view (the shell remounts the view for every open). Started on the next tick, so React's
  // development double effect never opens two.
  useEffect(() => {
    let live = true;
    let link: VncLink | null = null;
    let client: RFB | null = null;
    let frames = 0;
    const report = (s: Partial<VncStatus>) => live && cb.current.onStatus(s);
    let over = false;
    const ended = () => {
      over = true;
      if (!live) return;
      setState("disconnected");
      report({ state: "disconnected" });
    };
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const { default: Rfb } = await import("@novnc/novnc");
          if (!live) return;
          // Connect only once noVNC is loaded, and hand the channel over at once.
          const l = await cb.current.backend.connect(cb.current.sessionId, cb.current.shortcut, cb.current.target, cb.current.port, { ultravncSettings: cb.current.ultravncSettings });
          link = l;
          if (!live || !screen.current) return l.close();
          client = new Rfb(screen.current, l.channel, { shared: true });
          rfb.current = client;
          client.viewOnly = !settings.current.control;
          client.scaleViewport = settings.current.fit;
          client.clipViewport = false;
          client.resizeSession = false;
          client.focusOnClick = true;
          client.background = "var(--sunk)";
          // Frames drawn: noVNC flips its display once per finished framebuffer update (its own private display; A).
          const display = (client as unknown as { _display?: { flip?: (...a: unknown[]) => unknown } })._display;
          if (display?.flip) {
            const flip = display.flip.bind(display);
            display.flip = (...a: unknown[]) => {
              const r = flip(...a);
              frames += 1;
              if (frames === 1) setState("connected");
              report(frames === 1 ? { frames, state: "connected" } : { frames });
              return r;
            };
          }
          client.addEventListener("disconnect", ended);
          client.addEventListener("securityfailure", () => live && cb.current.onError("The VNC server refused the sign-in."));
          // The helper's password (A): fetched over IPC only when the server asks, passed straight to noVNC, never kept
          // here, in React state, the hook or a log; noVNC's own copy is dropped once the sign-in is done.
          client.addEventListener("connect", () => {
            const c = client as unknown as { _rfbCredentials?: unknown } | null;
            if (c) c._rfbCredentials = {};
          });
          client.addEventListener("credentialsrequired", () => {
            void l.password().then(
              (pw) => {
                if (!live) return;
                if (pw) client?.sendCredentials({ password: pw });
                else {
                  cb.current.onError(`${cb.current.shortcut.label} asks for a VNC password, which Shatter keeps only for the VNC server it starts on this PC.`);
                  client?.disconnect();
                }
              },
              () => client?.disconnect(),
            );
          });
        } catch (e) {
          if (!live) return;
          cb.current.onError(message(e));
          ended();
        }
      })();
    }, 0);
    return () => {
      live = false;
      clearTimeout(timer);
      rfb.current = null;
      if (client && !over) client.disconnect();
      link?.close();
    };
  }, []);

  useEffect(() => {
    const c = rfb.current;
    if (!c) return;
    c.viewOnly = !control;
    if (control) c.focus({ preventScroll: true });
    else c.blur();
  }, [control, state]);
  useEffect(() => {
    if (rfb.current) rfb.current.scaleViewport = fit;
  }, [fit, state]);

  // Full screen follows the document (Esc leaves it too).
  useEffect(() => {
    const on = () => {
      const f = document.fullscreenElement;
      cb.current.onStatus({ fullscreen: !!f && !!view.current && (f === view.current || view.current.contains(f)) });
    };
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  // Improvement 5: the bar hides after 3 s without pointer movement; movement or focus brings it back.
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wake = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setHidden(true), BAR_HIDE_MS);
    setHidden(false);
  };
  useEffect(() => {
    wake();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
    // Once, when the view opens.
  }, []);
  useEffect(() => {
    cb.current.onStatus({ barHidden: hidden });
  }, [hidden]);

  const fullScreen = () => {
    const el = view.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen?.().catch((e: unknown) => cb.current.onError(`Full screen is not available here (${message(e)}).`));
  };

  const ruleTitle = controlRule ? `Control rule: ${controlRule}` : "Clicks and keys go to the remote PC";
  return (
    <section className="viewing" role="region" aria-label="Viewing area" onPointerMove={wake}>
      <div className="vncview" data-testid="vnc-view" data-frag-capture="vnc" ref={view}>
        <div className="screen" ref={screen} />
        {!control && <div className="viewguard" data-testid="view-only-overlay" aria-label="View only: switch to Control to use the remote PC" title="View only: switch to Control to use the remote PC" />}
        {control && <div className="controlframe" data-testid="control-frame" aria-hidden="true" />}
        {state === "connecting" && (
          <div className="vncnote label" role="status">
            Connecting to {target}
          </div>
        )}
        {state === "disconnected" && (
          <div className="vncnote label" data-testid="vnc-ended" role="status">
            Connection closed
          </div>
        )}
        <div className="sessionbar vncbar" role="toolbar" aria-label="Session bar" data-hidden={hidden ? "true" : "false"} onFocus={wake}>
          <span className="srcicon">
            <Icon name="monitor" size={16} />
          </span>
          <span className="srcname">
            <b>{shortcut.label}</b>
            <span className="mono">{target}</span>
          </span>
          <span className="grow" />
          <span className="viewseg" role="group" aria-label="Input to the remote PC">
            <button type="button" aria-pressed={!control} onClick={() => p.onMode("view-only")}>
              View only
            </button>
            <button type="button" aria-pressed={control} className={control ? "danger" : undefined} disabled={stale || state !== "connected"} title={stale ? "The mesh VPN dropped: Control is off until it is back." : ruleTitle} onClick={() => p.onMode("control")}>
              Control
            </button>
          </span>
          <button type="button" className="btn ghost vncbtn" aria-label="Fit" title="Fit the remote screen to the view" aria-pressed={fit} onClick={() => p.onFit(!fit)}>
            <Icon name="scan" />
            <span className="btxt">Fit</span>
          </button>
          <button type="button" className="btn ghost vncbtn" aria-label="Send keys" title="Send Ctrl+Alt+Del (Control only)" disabled={!control || state !== "connected"} onClick={() => rfb.current?.sendCtrlAltDel()}>
            <Icon name="keyboard" />
            <span className="btxt">Send keys</span>
          </button>
          <button type="button" className="btn ghost vncbtn" aria-label="Full screen" title="Full screen" onClick={fullScreen}>
            <Icon name="maximize" />
            <span className="btxt">Full screen</span>
          </button>
          <button type="button" className="btn ghost vncbtn" aria-label="Disconnect" title="Disconnect from the remote PC" onClick={() => p.onDisconnect()}>
            <Icon name="unplug" />
            <span className="btxt">Disconnect</span>
          </button>
          <button type="button" className="btn ghost icon" aria-label="Close view" title="Close view" onClick={() => p.onClose()}>
            <Icon name="x" />
          </button>
        </div>
      </div>
    </section>
  );
}
