// T7: a web source in the viewing area (R6, improvements 4 and 8). The session bar (design screen Improvements: the
// source's icon, label and address, the View only / Control switch, Close view), then the web view:
//   - desktop app: an Electron <webview> (main locks every guest down in will-attach-webview); dev build with ?fake: an
//     <iframe> stands in for it; any other browser: a note that the desktop app shows web sources.
//   - View only (the default every time a view opens): an overlay over the whole view takes every pointer event, so a
//     stray click never reaches the page. Control: no overlay, and a red frame (the danger token) around the view.
//   - Stale (VPN dropped, or the page stopped answering): the view is greyed out with "Last frame at HH:MM".
// A page the view may not embed (blocked) opens in a window of its own (onBlocked).
import { createElement, useEffect, useRef } from "react";
import { Icon } from "../ds";
import type { Shortcut } from "../native/shortcut";
import { clockTime } from "./shortcuts";

export type ViewMode = "view-only" | "control";

export interface ViewingAreaProps {
  shortcut: Shortcut;
  url: string;
  mode: ViewMode;
  embed: "webview" | "iframe" | "none";
  stale: boolean;
  staleSince: string | null;
  onMode: (m: ViewMode) => void;
  onClose: () => void;
  /** The desktop web view's page stopped (true) or started (false) answering. */
  onStalled: (stalled: boolean) => void;
  /** The page refused to be embedded. */
  onBlocked: () => void;
}

/** Chromium's "blocked" load errors (A): ERR_BLOCKED_BY_CLIENT, ERR_BLOCKED_BY_ADMINISTRATOR, ERR_BLOCKED_BY_RESPONSE. */
const BLOCKED = new Set([-20, -22, -27]);
/** ERR_ABORTED: a navigation replaced by another one, not a failure. */
const ABORTED = -3;

function WebViewTag({ url, onStalled, onBlocked }: { url: string; onStalled: (b: boolean) => void; onBlocked: () => void }) {
  const ref = useRef<HTMLElement | null>(null);
  const cb = useRef({ onStalled, onBlocked });
  cb.current = { onStalled, onBlocked };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fail = (e: Event) => {
      const { errorCode, isMainFrame } = e as Event & { errorCode?: number; isMainFrame?: boolean };
      if (isMainFrame === false || errorCode === ABORTED) return;
      if (errorCode !== undefined && BLOCKED.has(errorCode)) cb.current.onBlocked();
      else cb.current.onStalled(true);
    };
    const live = () => cb.current.onStalled(false);
    const gone = () => cb.current.onStalled(true);
    const on: [string, EventListener][] = [
      ["did-fail-load", fail],
      ["did-finish-load", live],
      ["dom-ready", live],
      ["responsive", live],
      ["unresponsive", gone],
      ["render-process-gone", gone],
      ["crashed", gone],
    ];
    for (const [n, f] of on) el.addEventListener(n, f);
    return () => {
      for (const [n, f] of on) el.removeEventListener(n, f);
    };
  }, [url]);
  // <webview> is Electron's own element (no React typing); partition matches the one main forces.
  return createElement("webview", { ref, src: url, partition: "shatter-web", className: "webview", "data-testid": "web-view" });
}

export function ViewingArea({ shortcut, url, mode, embed, stale, staleSince, onMode, onClose, onStalled, onBlocked }: ViewingAreaProps) {
  const control = mode === "control";
  return (
    <section className="viewing" role="region" aria-label="Viewing area">
      <div className="sessionbar" role="toolbar" aria-label="Session bar">
        <span className="srcicon">
          <Icon name="globe" size={16} />
        </span>
        <span className="srcname">
          <b>{shortcut.label}</b>
          <span className="mono">{url}</span>
        </span>
        <span className="grow" />
        <span className="viewseg" role="group" aria-label="Input to the page">
          <button type="button" aria-pressed={!control} onClick={() => onMode("view-only")}>
            View only
          </button>
          <button type="button" aria-pressed={control} className={control ? "danger" : undefined} disabled={stale} title={stale ? "The page is not answering: Control is off until it does." : "Clicks and keys go to the page"} onClick={() => onMode("control")}>
            Control
          </button>
        </span>
        <button type="button" className="btn ghost icon" aria-label="Close view" title="Close view" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="webwrap" data-stale={stale ? "true" : undefined}>
        {embed === "webview" ? (
          <WebViewTag key={url} url={url} onStalled={onStalled} onBlocked={onBlocked} />
        ) : embed === "iframe" ? (
          <iframe key={url} className="webview" data-testid="web-view" title={shortcut.label} src={url} sandbox="allow-scripts allow-forms allow-same-origin" />
        ) : (
          <p className="hint webnote">Web sources show here in the Shatter desktop app.</p>
        )}
        {!control && <div className="viewguard" data-testid="view-only-overlay" title="View only: switch to Control to use the page" />}
        {control && <div className="controlframe" data-testid="control-frame" aria-hidden="true" />}
        {stale && staleSince && (
          <div className="stalebanner label" data-testid="stale-banner" role="status">
            Last frame at {clockTime(staleSince)}
          </div>
        )}
      </div>
    </section>
  );
}
