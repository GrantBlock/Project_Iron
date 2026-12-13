// SPDX-License-Identifier: AGPL-3.0-only
// T8: the Picker and the Save picker (SPEC screen 4, first-pass layout from design/prototype/index.html `#picker`; not
// redlined). A page of its own: Electron opens it in a separate always-on-top window per request (`?picker=<id>`), the
// browser build shows it at `/?agent=…&picker=<id>`. Test ids, roles and names: test/T8-CONTRACT.md section 4.
// Pick: the Source tabs (only the request's sources, in its order), the Accepts chip, a grid of cards (only accepted types),
// the selection line, Cancel and Select. Two clicks: a card, then Select (or a double-click, or Enter). Esc cancels.
// Save: the name field and Local / Shared (Shared first, A); Save writes through the Agent and returns the new Item.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Device, JoltQueuedRequest } from "../contract";
import { Icon, JoltMark } from "../ds";
import type { PickerApi } from "./api";
import { SOURCE_LABELS, accepts, cancelledResult, cardMeta, hostLabel, okResult, pickerTitle, saveNameOk, selectionText, sourcesOf, type PickerEntry, type PickSource } from "./model";

/** What the dialog shows from its first paint: the first source's cards (or why they could not be read) and the PC names. */
interface Initial {
  lists: Partial<Record<PickSource, PickerEntry[]>>;
  failed: Partial<Record<PickSource, string>>;
  names: ReadonlyMap<string, string>;
}
type Phase = { kind: "loading" } | { kind: "gone" } | { kind: "open"; req: JoltQueuedRequest; initial: Initial } | { kind: "done"; status: "ok" | "cancelled" };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The request, the PC names and the first source's cards, read before the dialog shows (so it opens complete). */
async function load(api: PickerApi): Promise<Phase> {
  const req = await api.request();
  if (!req) return { kind: "gone" };
  const first = req.mode === "pick" ? sourcesOf(req)[0] : undefined;
  const [devices, entries] = await Promise.allSettled([api.devices(), first ? api.list(first) : Promise.resolve([])]);
  const initial: Initial = {
    lists: first && entries.status === "fulfilled" ? { [first]: entries.value } : {},
    failed: first && entries.status === "rejected" ? { [first]: messageOf(entries.reason) } : {},
    names: devices.status === "fulfilled" ? new Map(devices.value.map((d: Device) => [d.id, d.name])) : new Map(),
  };
  return { kind: "open", req, initial };
}

const iconOf = (e: PickerEntry): string => {
  if (e.mime.startsWith("image/")) return "image";
  if (e.kind === "clip") return "clipboard";
  if (e.mime.startsWith("text/")) return "file-text";
  return "file";
};

export interface PickerPageProps {
  api: PickerApi;
  /** The clock of the relative times (tests pass their own). */
  now?: () => number;
}

export function PickerPage({ api, now = Date.now }: PickerPageProps) {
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
      <Picker api={api} req={phase.req} initial={phase.initial} now={now} onDone={(status) => setPhase({ kind: "done", status })} />
    </div>
  );
}

interface PickerProps {
  api: PickerApi;
  req: JoltQueuedRequest;
  initial: Initial;
  now: () => number;
  onDone: (status: "ok" | "cancelled") => void;
}

function Picker({ api, req, initial, now, onDone }: PickerProps) {
  const save = req.mode === "save";
  const title = pickerTitle(req);
  const host = hostLabel(req.hostApp);
  const sources = useMemo(() => sourcesOf(req), [req]);
  const [source, setSource] = useState<PickSource>(sources[0]!);
  const [lists, setLists] = useState<Partial<Record<PickSource, PickerEntry[]>>>(initial.lists);
  const [failed, setFailed] = useState<Partial<Record<PickSource, string>>>(initial.failed);
  const names = initial.names;
  const [chosen, setChosen] = useState<string | null>(null);
  const [name, setName] = useState(req.saveAs?.name ?? "");
  const [dest, setDest] = useState<"shared" | "local">("shared");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finished = useRef(false);

  // The cards of the source in front (read once per source while the Picker is open).
  useEffect(() => {
    if (save || lists[source] || failed[source]) return;
    let live = true;
    api.list(source).then(
      (entries) => live && setLists((l) => ({ ...l, [source]: entries })),
      (e: unknown) => live && setFailed((f) => ({ ...f, [source]: messageOf(e) })),
    );
    return () => {
      live = false;
    };
  }, [api, source, save, lists, failed]);

  const shown = useMemo(() => (lists[source] ?? []).filter((e) => accepts(req.accept, e.mime)), [lists, source, req.accept]);
  const selected = shown.find((e) => e.id === chosen) ?? null;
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
  const pick = useCallback(
    (e: PickerEntry | null) => {
      if (!e) return;
      void finish(() => api.answer(okResult(req.requestId, e)), "ok");
    },
    [api, finish, req.requestId],
  );
  const doSave = useCallback(() => {
    if (!saveNameOk(name)) return;
    void finish(async () => {
      await api.save({ name, scope: dest });
    }, "ok");
  }, [api, finish, name, dest]);

  // Esc cancels; Enter selects the chosen card (pick) or saves (save; the name field's own Enter).
  const keys = useRef({ cancel, pick, doSave, selected, save });
  keys.current = { cancel, pick, doSave, selected, save };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      if (e.key === "Escape") {
        e.preventDefault();
        k.cancel();
      } else if (e.key === "Enter" && !k.save) {
        const t = e.target as HTMLElement | null;
        if (t?.closest?.("[data-testid='picker-cancel'], [data-testid='picker-sources']")) return;
        e.preventDefault();
        k.pick(k.selected);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Sent: the dialog goes at once (it comes back with the error if the Agent refused the answer).
  if (busy) return null;

  const chooseSource = (s: PickSource) => {
    setSource(s);
    setChosen(null);
  };

  return (
    <div className="pk" data-testid="picker" role="dialog" aria-modal="true" aria-labelledby="picker-title" data-mode={save ? "save" : "pick"} data-request-id={req.requestId}>
      <header className="pkhead">
        <span className="pkmark">
          <JoltMark size={20} />
        </span>
        <b className="pktitle" id="picker-title" data-testid="picker-title">
          {title}
        </b>
      </header>

      {save ? (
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
      ) : (
        <div className="pkrow">
          <div className="pkseg" data-testid="picker-sources" role="group" aria-label="Source">
            {sources.map((s) => (
              <button key={s} type="button" aria-pressed={source === s} onClick={() => chooseSource(s)}>
                {SOURCE_LABELS[s]}
              </button>
            ))}
          </div>
          <span className="pkacc" data-testid="picker-accepts">
            Accepts: {req.accept.length ? req.accept.join(", ") : "anything"}
          </span>
        </div>
      )}

      {save ? (
        <div className="pkgrid pkgrid-save" data-testid="picker-grid">
          <div className="pkfile">
            <Icon name={(req.saveAs?.mime ?? "").startsWith("image/") ? "image" : "file"} size={28} />
            <span>
              {host} wants to save a {req.saveAs?.mime ?? "file"}.
            </span>
          </div>
        </div>
      ) : (
        <div className="pkgrid" data-testid="picker-grid" role="listbox" aria-label={SOURCE_LABELS[source]}>
          {!lists[source] && !failed[source] && <p className="hint pkempty">Loading…</p>}
          {failed[source] && (
            <p className="hint pkempty" role="alert">
              {SOURCE_LABELS[source]} could not be read: {failed[source]}
            </p>
          )}
          {lists[source] && shown.length === 0 && (
            <p className="hint pkempty" data-testid="picker-empty">
              Nothing {host} accepts here.
            </p>
          )}
          {shown.map((e) => (
            <button
              key={`${e.kind}:${e.id}`}
              type="button"
              className="pkcard"
              data-testid="picker-card"
              aria-selected={chosen === e.id}
              data-item-id={e.id}
              data-scope={e.scope}
              data-kind={e.kind}
              onClick={() => setChosen(e.id)}
              onDoubleClick={() => {
                setChosen(e.id);
                pick(e);
              }}
            >
              <span className="pkth">
                <Icon name={iconOf(e)} size={26} />
              </span>
              <b data-testid="picker-card-name">{e.name}</b>
              <span data-testid="picker-card-meta">{cardMeta(e, names, now())}</span>
            </button>
          ))}
        </div>
      )}

      {error && (
        <p className="pkerr" data-testid="picker-error" role="alert">
          {error}
        </p>
      )}
      <footer className="pkfoot">
        <span data-testid="picker-selection">{save ? (nameOk ? `${name} · ${dest === "shared" ? "Shared" : "Local"}` : "Type a name") : selectionText(selected, names)}</span>
        <button type="button" className="btn" data-testid="picker-cancel" onClick={cancel} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="btn primary" data-testid="picker-select" disabled={busy || (save ? !nameOk : !selected)} onClick={() => (save ? doSave() : pick(selected))}>
          {save ? "Save" : "Select"}
        </button>
      </footer>
    </div>
  );
}
