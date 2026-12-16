// SPDX-License-Identifier: AGPL-3.0-only
// T8: the Save picker (SPEC screen 4, first-pass layout from design/prototype/index.html `#picker`; not redlined). A page of
// its own: Electron opens it in a separate always-on-top window per Save request (`?picker=<id>`), the browser build shows it
// at `/?agent=…&picker=<id>`. Test ids, roles and names: test/T8-CONTRACT.md section 4. R2-2: a pick request has no picker
// page any more (it opens a request tab in the main window, src/picker/useRequests.ts); R2-3 replaces this Save picker.
// Save: the name field and Local / Shared (Shared first, A); Save writes through the Agent and returns the new Item. Esc cancels.
import { useCallback, useEffect, useRef, useState } from "react";
import type { JoltQueuedRequest } from "../contract";
import { Icon, JoltMark } from "../ds";
import type { PickerApi } from "./api";
import { cancelledResult, hostLabel, pickerTitle, saveNameOk } from "./model";

type Phase = { kind: "loading" } | { kind: "gone" } | { kind: "open"; req: JoltQueuedRequest } | { kind: "done"; status: "ok" | "cancelled" };

/** The Save request (a pick, or one no longer open, shows "gone": picks have no picker page since R2-2). */
async function load(api: PickerApi): Promise<Phase> {
  const req = await api.request();
  return req && req.mode === "save" ? { kind: "open", req } : { kind: "gone" };
}

export interface PickerPageProps {
  api: PickerApi;
}

export function PickerPage({ api }: PickerPageProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    load(api).then(
      (p) => live && setPhase(p),
      () => live && setPhase({ kind: "gone" }),
    );
    return () => {
      live = false;
    };
  }, [api]);

  useEffect(() => {
    if (phase.kind === "open") document.title = pickerTitle(phase.req);
  }, [phase]);

  if (phase.kind === "loading") return <div className="app pickpage" aria-busy="true" />;
  if (phase.kind === "gone")
    return (
      <div className="app pickpage">
        <p className="pkend" data-testid="picker-gone" role="status">
          This request is no longer open. The app that asked may have stopped waiting.
        </p>
      </div>
    );
  if (phase.kind === "done")
    return (
      <div className="app pickpage">
        <p className="pkend" data-testid="picker-done" data-status={phase.status} role="status">
          {phase.status === "ok" ? "Done. You can go back to the app." : "Cancelled."}
        </p>
      </div>
    );
  return (
    <div className="app pickpage">
      <SavePicker api={api} req={phase.req} onDone={(status) => setPhase({ kind: "done", status })} />
    </div>
  );
}

interface SavePickerProps {
  api: PickerApi;
  req: JoltQueuedRequest;
  onDone: (status: "ok" | "cancelled") => void;
}

function SavePicker({ api, req, onDone }: SavePickerProps) {
  const title = pickerTitle(req);
  const host = hostLabel(req.hostApp);
  const [name, setName] = useState(req.saveAs?.name ?? "");
  const [dest, setDest] = useState<"shared" | "local">("shared");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finished = useRef(false);

  const nameOk = saveNameOk(name);

  const finish = useCallback(
    async (run: () => Promise<void>, status: "ok" | "cancelled") => {
      if (finished.current) return;
      finished.current = true;
      setBusy(true);
      setError(null);
      try {
        await run();
        onDone(status);
      } catch (e) {
        finished.current = false;
        setBusy(false);
        if (status === "cancelled") onDone("cancelled");
        else setError(e instanceof Error ? e.message : String(e));
      }
    },
    [onDone],
  );
  const cancel = useCallback(() => void finish(() => api.answer(cancelledResult(req.requestId)), "cancelled"), [api, finish, req.requestId]);
  const doSave = useCallback(() => {
    if (!saveNameOk(name)) return;
    void finish(async () => {
      await api.save({ name, scope: dest });
    }, "ok");
  }, [api, finish, name, dest]);

  // Esc cancels; Enter saves (the name field's own Enter).
  const keys = useRef({ cancel });
  keys.current = { cancel };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        keys.current.cancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Sent: the dialog goes at once (it comes back with the error if the Agent refused the answer).
  if (busy) return null;

  return (
    <div className="pk" data-testid="picker" role="dialog" aria-modal="true" aria-labelledby="picker-title" data-mode="save" data-request-id={req.requestId}>
      <header className="pkhead">
        <span className="pkmark">
          <JoltMark size={20} />
        </span>
        <b className="pktitle" id="picker-title" data-testid="picker-title">
          {title}
        </b>
      </header>

      <div className="pkrow pksave">
        <label className="pkname">
          <span className="hint">Name</span>
          <input
            data-testid="picker-name"
            aria-label="Name"
            value={name}
            autoFocus
            spellCheck={false}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                doSave();
              }
            }}
          />
        </label>
        <div className="pkseg" data-testid="picker-dest" role="group" aria-label="Destination">
          {(["local", "shared"] as const).map((d) => (
            <button key={d} type="button" aria-pressed={dest === d} onClick={() => setDest(d)}>
              {d === "local" ? "Local" : "Shared"}
            </button>
          ))}
        </div>
        <p className="hint pkwhere">{dest === "shared" ? "Saves into Shared, folder /Inbox, where every PC sees it." : "Saves on this PC only, in the Jolt folder of your files."}</p>
      </div>

      <div className="pkgrid pkgrid-save" data-testid="picker-grid">
        <div className="pkfile">
          <Icon name={(req.saveAs?.mime ?? "").startsWith("image/") ? "image" : "file"} size={28} />
          <span>
            {host} wants to save a {req.saveAs?.mime ?? "file"}.
          </span>
        </div>
      </div>

      {error && (
        <p className="pkerr" data-testid="picker-error" role="alert">
          {error}
        </p>
      )}
      <footer className="pkfoot">
        <span data-testid="picker-selection">{nameOk ? `${name} · ${dest === "shared" ? "Shared" : "Local"}` : "Type a name"}</span>
        <button type="button" className="btn" data-testid="picker-cancel" onClick={cancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="btn primary" data-testid="picker-select" disabled={busy || !nameOk} onClick={doSave}>
          Save
        </button>
      </footer>
    </div>
  );
}
