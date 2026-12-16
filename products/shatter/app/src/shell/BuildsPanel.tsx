// S13: the "Project Iron builds" region of the left panel. It lists every app of this PC's demo launcher
// (tools/iron-demo, GET /status) with a status dot, its name, version and branch, and Start, Stop and Open.
//   - Polls the launcher on mount and every `pollMs` (2 s) while the panel is shown, and straight after Start / Stop.
//   - Start and Stop are launcher calls (names only); Shatter never runs a process itself. Open hands the row to the
//     shell, which shows http://localhost:<port><path> in T7's web view (onOpen).
//   - Dot: green running, amber building / starting, red stopped / failed (tokens in shell.css; words in data-state).
//   - A web:false row shows its note in place of the buttons; a failed row shows the launcher's output under it.
//   - Launcher not reachable (or no backend): the offline message, which says how to start it.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { BuildApp, BuildsStatus } from "../native/bridge";
import type { BuildsBackend } from "./builds";

export type BuildTone = "green" | "amber" | "red";
export const BUILD_TONE: Record<BuildApp["status"], BuildTone> = { running: "green", building: "amber", starting: "amber", stopped: "red", failed: "red" };

const OFFLINE: BuildsStatus = { online: false, apps: [] };
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface BuildsPanelProps {
  backend: BuildsBackend | null;
  onOpen: (app: BuildApp) => void;
  pollMs?: number;
  /** Every launcher answer (the shell keeps the last one for the test hook). */
  onStatus?: (s: BuildsStatus) => void;
}

function BuildRow({ app, busy, onStart, onStop, onOpen }: { app: BuildApp; busy: boolean; onStart: () => void; onStop: () => void; onOpen: () => void }) {
  const state = app.web ? app.status : "stopped";
  const tone = app.web ? BUILD_TONE[app.status] : "red";
  const meta = [app.version, app.branch].filter((x): x is string => typeof x === "string" && x.length > 0).join(" · ");
  const canStart = app.status === "stopped" || app.status === "failed";
  const canStop = app.status === "building" || app.status === "starting" || app.status === "running";
  return (
    <li className="buildrow" data-app={app.name}>
      <span className="buildhead">
        <span className="builddot" data-testid="build-dot" data-state={state} data-tone={tone} aria-hidden="true" />
        <span className="buildname">{app.name}</span>
        {meta && <span className="buildmeta mono">{meta}</span>}
        <span className="buildstate label">{state}</span>
      </span>
      {app.web ? (
        <span className="buildbtns">
          <button type="button" className="btn small" aria-label={`Start ${app.name}`} disabled={busy || !canStart} onClick={onStart}>
            Start
          </button>
          <button type="button" className="btn small" aria-label={`Stop ${app.name}`} disabled={busy || !canStop} onClick={onStop}>
            Stop
          </button>
          <button type="button" className="btn small" aria-label={`Open ${app.name}`} disabled={app.status !== "running"} title={app.status === "running" ? undefined : "Start the app first: Open shows it once it runs."} onClick={onOpen}>
            Open
          </button>
        </span>
      ) : (
        <span className="buildnote hint" data-testid="build-note">
          {app.note ?? ""}
        </span>
      )}
      {app.status === "failed" && app.output && (
        <pre className="buildout mono" data-testid="build-output">
          {app.output}
        </pre>
      )}
    </li>
  );
}

export function BuildsPanel({ backend, onOpen, pollMs = 2000, onStatus }: BuildsPanelProps) {
  const headId = useId();
  const [status, setStatus] = useState<BuildsStatus>(OFFLINE);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Only the latest answer counts (a slow poll never overwrites a newer one).
  const seq = useRef(0);
  const live = useRef(true);
  // Review r1: a poll tick is skipped while a refresh is still waiting (a slow launcher never piles calls up).
  const inFlight = useRef(0);
  const report = useRef(onStatus);
  report.current = onStatus;

  const refresh = useCallback(async () => {
    if (!backend) return;
    const n = ++seq.current;
    let s: BuildsStatus;
    inFlight.current += 1;
    try {
      s = await backend.status();
    } catch {
      s = OFFLINE;
    } finally {
      inFlight.current -= 1;
    }
    if (!live.current || n !== seq.current) return;
    const next = s && s.online && Array.isArray(s.apps) ? { online: true, apps: s.apps } : OFFLINE;
    setStatus(next);
    setLoaded(true);
    report.current?.(next);
  }, [backend]);

  useEffect(() => {
    live.current = true;
    if (!backend) {
      setStatus(OFFLINE);
      setLoaded(true);
      report.current?.(OFFLINE);
      return () => {
        live.current = false;
      };
    }
    void refresh();
    const t = setInterval(() => {
      if (inFlight.current === 0) void refresh();
    }, pollMs);
    return () => {
      live.current = false;
      clearInterval(t);
    };
  }, [backend, pollMs, refresh]);

  const act = async (name: string, run: (b: BuildsBackend) => Promise<unknown>) => {
    if (!backend) return;
    setBusy(name);
    setError(null);
    // The row's buttons stay disabled until the status after the call has arrived (no double Start).
    try {
      await run(backend);
      await refresh();
    } catch (e) {
      if (live.current) setError(message(e));
      await refresh();
    } finally {
      if (live.current) setBusy(null);
    }
  };

  const online = status.online;
  return (
    <section className="buildsec" aria-labelledby={headId} data-state={online ? "online" : "offline"}>
      <div className="sec">
        <h2 className="label" id={headId}>
          Project Iron builds
        </h2>
      </div>
      {online ? (
        <ul className="builds" role="list" aria-label="Builds">
          {status.apps.map((a) => (
            <BuildRow
              key={a.name}
              app={a}
              busy={busy === a.name}
              onStart={() => void act(a.name, (b) => b.start(a.name))}
              onStop={() => void act(a.name, (b) => b.stop(a.name))}
              onOpen={() => onOpen(a)}
            />
          ))}
        </ul>
      ) : loaded ? (
        <p className="sideempty buildoff" role="status">
          Demo launcher is not running on this PC. Start it with <code>node tools/iron-demo/launcher.mjs</code> (see tools/iron-demo/README.md).
        </p>
      ) : (
        <p className="sideempty">Asking the demo launcher…</p>
      )}
      {error && (
        <p className="sideempty builderr" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
