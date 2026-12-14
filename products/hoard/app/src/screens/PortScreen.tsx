// S4a Port view (H7; design/screens/Port.dc.html): the port's own page full screen in an iframe of its proxy URL,
// under a thin bar (back, label, reload, Open in browser). An app that refuses to be framed gets the design's card
// "This app won't open inside Hoard" with Open in browser.
// Isolation: the frame is the port's origin (`<id>.ports.[netting-host]`), never Hoard's, so it cannot read Hoard's
// IndexedDB (token, cache) or DOM. Hoard adds nothing to it: no Authorization, no token in the URL, no cookie of
// its own. The `sandbox` keeps dev servers working (scripts, same-origin for their own storage, forms, popups,
// modals, downloads) and takes away top navigation, so a port cannot navigate Hoard away (A); `allow=""` delegates
// no camera, microphone or location, and no Referer is sent. The proxy URL is checked before it gets here
// (ports/framing.ts `checkProxyUrl`, review r1).
import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { FRAME_LOAD_TIMEOUT_MS, probeFraming, type FrameProbe } from "../ports/framing";

export type PortViewStatus = "loading" | "open" | "refused";

export const FRAME_SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads";

const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

export function PortScreen({
  label,
  proxyUrl,
  onBack,
  onStatus,
}: {
  label: string;
  /** null while POST /ports/{id}/open is on its way. */
  proxyUrl: string | null;
  onBack: () => void;
  onStatus: (s: PortViewStatus) => void;
}) {
  const [reloads, setReloads] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [probe, setProbe] = useState<FrameProbe | null>(null);
  const [message, setMessage] = useState(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  // The framing headers, per proxy URL and again on every Reload (review r1: an app may have changed them).
  useEffect(() => {
    if (!proxyUrl) return;
    let live = true;
    setProbe(null);
    setMessage(false);
    probeFraming(proxyUrl, window.location.origin).then((r) => live && setProbe(r));
    return () => {
      live = false;
    };
  }, [proxyUrl, reloads]);

  // A frame that never loads within the timeout counts as refused (contract, A). Restarts on reload.
  useEffect(() => {
    if (!proxyUrl) return;
    setLoaded(false);
    setTimedOut(false);
    const t = window.setTimeout(() => setTimedOut(true), FRAME_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [proxyUrl, reloads]);

  // An app (or a proxy) that can tell the parent it was refused: { type: "securitypolicyviolation" } from its origin.
  useEffect(() => {
    if (!proxyUrl) return;
    const origin = new URL(proxyUrl).origin;
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: unknown } | null;
      const fromFrame = e.source !== null && e.source === frameRef.current?.contentWindow;
      if (fromFrame && e.origin === origin && data && typeof data === "object" && data.type === "securitypolicyviolation") setMessage(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [proxyUrl]);

  const refused = probe === "refused" || message || (timedOut && !loaded);
  const status: PortViewStatus = refused ? "refused" : loaded && probe !== null ? "open" : "loading";
  useEffect(() => onStatus(status), [status, onStatus]);

  return (
    <section className="port-view" data-testid="screen-port" aria-label={label}>
      <header className="port-view__bar">
        <button type="button" className="port-view__icon" data-testid="port-back" aria-label="Back to Ports" onClick={onBack}>
          <Icon name="back" size={20} strokeWidth={2} />
        </button>
        <div className="port-view__heading">
          <span className="port-view__title" data-testid="port-title">
            {label}
          </span>
          {proxyUrl ? <span className="port-view__host">{hostOf(proxyUrl)}</span> : null}
        </div>
        <button
          type="button"
          className="port-view__icon"
          data-testid="port-reload"
          aria-label="Reload"
          disabled={!proxyUrl}
          onClick={() => setReloads((n) => n + 1)}
        >
          <Icon name="reload" size={20} strokeWidth={2} />
        </button>
        <a
          className="port-view__icon"
          data-testid="port-open-browser"
          aria-label="Open in browser"
          target="_blank"
          rel="noopener noreferrer"
          {...(proxyUrl ? { href: proxyUrl } : { "aria-disabled": true })}
        >
          <Icon name="external" size={20} strokeWidth={2} />
        </a>
      </header>
      {status === "loading" ? <div className="port-view__progress" aria-hidden="true" /> : null}
      {proxyUrl && !refused ? (
        <iframe
          key={reloads}
          className="port-view__frame"
          data-testid="port-frame"
          title={label}
          ref={frameRef}
          src={proxyUrl}
          sandbox={FRAME_SANDBOX}
          referrerPolicy="no-referrer"
          allow=""
          onLoad={() => setLoaded(true)}
        />
      ) : null}
      {refused && proxyUrl ? (
        <div className="port-refused" data-testid="port-refused" role="alert">
          <h2 className="port-refused__title">This app won't open inside Hoard</h2>
          <p className="port-refused__body">It refuses to be framed. It still goes through Netting's proxy in your browser.</p>
          <a className="port-refused__open" data-testid="port-refused-open" href={proxyUrl} target="_blank" rel="noopener noreferrer">
            Open in browser
          </a>
        </div>
      ) : null}
    </section>
  );
}
