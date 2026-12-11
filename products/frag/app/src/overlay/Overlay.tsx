// The Frag circle's page (Grant 2026-12-11): the same app loaded with #overlay in a small always-on-top window
// (electron/main.cjs, src/native/snap.ts). One button: press it to snapshot the screen. While the shot is taken the
// window is hidden by the main process; a failure shows on the circle's ring and in its tooltip.
import { useState } from "react";
import { FragMark } from "../ds";
import type { FragBridge } from "../native/bridge";

const bridge = (): FragBridge | undefined => (window as unknown as { frag?: FragBridge }).frag;

export const OVERLAY_TITLE = "Snapshot the screen and ask Frag";

export function Overlay() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const press = async () => {
    const b = bridge();
    if (busy || !b) return;
    setBusy(true);
    setError(null);
    try {
      await b.snap.take();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="overlay" data-testid="overlay">
      <button
        type="button"
        className={`chatbubble${error ? " failed" : ""}`}
        aria-label={OVERLAY_TITLE}
        title={error ?? OVERLAY_TITLE}
        aria-busy={busy}
        data-testid="overlay-circle"
        onClick={() => void press()}
      >
        <FragMark size={36} />
      </button>
    </div>
  );
}

/** True when this page is the circle (#overlay). */
export const isOverlay = (hash = typeof location === "undefined" ? "" : location.hash) => hash === "#overlay";
