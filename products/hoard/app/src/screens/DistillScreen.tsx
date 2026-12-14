// H13 Distill inside Hoard (Draft, ISSUES 6): Distill's web build (Distill T13), served by Netting at /hoard/distill/,
// full viewport in a same-origin frame under a thin back bar. No tab bar on this screen (A); the iPad gets the full
// viewport too (OPEN-14 second look, A).
// Before the frame: offline (connection not online | relayed) shows a notice; otherwise one HEAD of /hoard/distill/
// (same origin, no Authorization, no token, no cache) tells "installed" (2xx) from "not installed" (404).
// Same origin (A, ISSUES 40): Distill shares Hoard's origin, so it could read Hoard's IndexedDB (`hoard`) and
// localStorage. No `sandbox`: a sandbox without allow-same-origin gives Distill an opaque origin (no IndexedDB,
// localStorage or cookies of its own, so no offline notes), and with allow-same-origin plus allow-scripts a sandbox
// isolates nothing. The guard is Distill's side: T13 must keep to its own keys (reports/H13-build.md).
import { useEffect, useState } from "react";
import { Icon } from "../components/Icon";

export const DISTILL_SRC = "/hoard/distill/";
export const NOT_INSTALLED = "Distill isn't installed on Netting yet";
export type DistillStatus = "loading" | "open" | "not-installed" | "offline";
type Probe = "pending" | "installed" | "not-installed" | "failed";

/** HEAD /hoard/distill/: 404 = not installed, 2xx = installed, anything else (or no answer) = failed. */
export async function probeDistill(fetcher: typeof fetch = fetch): Promise<Exclude<Probe, "pending">> {
  try {
    const r = await fetcher(DISTILL_SRC, { method: "HEAD", credentials: "same-origin", cache: "no-store", redirect: "follow" });
    if (r.status === 404) return "not-installed";
    return r.ok ? "installed" : "failed";
  } catch {
    return "failed";
  }
}

export function DistillScreen({ online, onBack, onStatus }: { online: boolean | null; onBack: () => void; onStatus: (s: DistillStatus) => void }) {
  const [probe, setProbe] = useState<Probe>("pending");
  const [loaded, setLoaded] = useState(false);

  // Probe once Netting is known to answer; again whenever it comes back.
  useEffect(() => {
    if (online !== true) return;
    let live = true;
    setProbe("pending");
    setLoaded(false);
    void probeDistill().then((p) => live && setProbe(p));
    return () => {
      live = false;
    };
  }, [online]);

  const offline = online === false || (online === true && probe === "failed");
  const status: DistillStatus = offline ? "offline" : online && probe === "not-installed" ? "not-installed" : online && probe === "installed" && loaded ? "open" : "loading";
  useEffect(() => onStatus(status), [status, onStatus]);
  const showFrame = online === true && probe === "installed";

  return (
    <section className="port-view distill-view" data-testid="screen-distill" aria-label="Notes in Distill">
      <header className="port-view__bar">
        <button type="button" className="distill-view__back" data-testid="distill-back" aria-label="Back to Home" onClick={onBack}>
          <Icon name="back" size={20} strokeWidth={2} />
          <span>Home</span>
        </button>
        <div className="port-view__heading">
          <span className="port-view__title" data-testid="distill-title">
            Notes
          </span>
          <span className="port-view__host">Distill</span>
        </div>
      </header>
      {status === "loading" ? <div className="port-view__progress" aria-hidden="true" /> : null}
      {showFrame ? (
        <iframe
          className="port-view__frame"
          data-testid="distill-frame"
          title="Distill"
          src={DISTILL_SRC}
          referrerPolicy="same-origin"
          allow=""
          onLoad={() => setLoaded(true)}
        />
      ) : null}
      {status === "not-installed" ? (
        <div className="port-refused" data-testid="distill-not-installed" role="status">
          <h2 className="port-refused__title">{NOT_INSTALLED}</h2>
          <p className="port-refused__body">Notes open here once Netting serves Distill's web build. Nothing on this phone changed.</p>
        </div>
      ) : null}
      {status === "offline" ? (
        <div className="port-refused" data-testid="distill-offline-notice" role="status">
          <h2 className="port-refused__title">You're offline</h2>
          <p className="port-refused__body">
            {online === false ? "Connect to Netting to open your notes in Distill." : "Netting didn't answer for Distill. Check the connection and try again."}
          </p>
        </div>
      ) : null}
    </section>
  );
}
