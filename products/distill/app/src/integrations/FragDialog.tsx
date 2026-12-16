// SPDX-License-Identifier: AGPL-3.0-only
// T9: Insert from Frag (test/T9-CONTRACT.md "frag-dialog"): the host's Frag sessions; a click loads one and offers its summary and its
// shots (all checked at first, A); Insert puts the checked parts at the cursor, New note makes a note from the session. Escape closes.
import { useEffect, useState } from "react";
import type { FragSession, Platform } from "../platform/types";
import type { FragDialogState, Integrations } from "./controller";
import "./integrations.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const shotsText = (n: number) => (n === 1 ? "1 shot" : `${n} shots`);

export function FragDialog({ ig, platform, state }: { ig: Integrations; platform: Platform; state: FragDialogState }) {
  const { sessions, tabId } = state;
  const [loadError, setError] = useState<string | null>(null);
  const error = state.error ?? loadError;
  const [selected, setSelected] = useState<string | null>(null);
  const [session, setSession] = useState<FragSession | null>(null);
  const [summary, setSummary] = useState(true);
  const [shots, setShots] = useState<string[]>([]);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    setSession(null);
    setError(null);
    platform.integrations.frag.session(selected).then(
      (s) => {
        if (!live) return;
        setSession(s);
        setSummary(s.summary.trim() !== "");
        setShots(s.shots.map((x) => x.id));
      },
      (e: unknown) => live && setError(`This Frag session could not be read from the Netting host: ${errText(e)}`),
    );
    return () => {
      live = false;
    };
  }, [platform, selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      ig.closeFrag();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [ig]);

  const loaded = session && session.id === selected ? session : null;
  const canInsert = !!loaded && (summary || shots.length > 0);
  return (
    <>
      <div className="frag-scrim" aria-hidden="true" onClick={() => ig.closeFrag()} />
      <div className="frag-dialog" data-testid="frag-dialog" role="dialog" aria-modal="true" aria-label="Insert from Frag">
        <div className="frag-head">
          <strong>Insert from Frag</strong>
          <button type="button" className="ctl" data-testid="frag-close" onClick={() => ig.closeFrag()}>
            Close
          </button>
        </div>
        {sessions === null && !error && <p className="hint">Reading the Frag sessions…</p>}
        {sessions && sessions.length === 0 && <p className="hint">No Frag sessions on the Netting host.</p>}
        {sessions && sessions.length > 0 && (
          <div className="frag-sessions">
            {sessions.map((s) => (
              <button key={s.id} type="button" className="frag-session" data-testid="frag-session" data-id={s.id} aria-pressed={selected === s.id} onClick={() => setSelected(s.id)}>
                <span>{s.title}</span>
                <span className="hint">
                  {s.device} · {shotsText(s.shots)}
                </span>
              </button>
            ))}
          </div>
        )}
        {error && (
          <p className="frag-error" data-testid="frag-error" role="alert">
            {error}
          </p>
        )}
        {loaded && (
          <div className="frag-picks">
            <label>
              <input type="checkbox" data-testid="frag-summary-check" checked={summary} onChange={(e) => setSummary(e.target.checked)} />
              Summary
            </label>
            {loaded.shots.map((x) => (
              <label key={x.id}>
                <input
                  type="checkbox"
                  data-testid="frag-shot-check"
                  data-id={x.id}
                  checked={shots.includes(x.id)}
                  onChange={(e) => setShots((cur) => (e.target.checked ? [...cur.filter((y) => y !== x.id), x.id] : cur.filter((y) => y !== x.id)))}
                />
                {x.name}
              </label>
            ))}
          </div>
        )}
        <div className="frag-actions">
          <button type="button" className="ctl" data-testid="frag-new-note" disabled={!loaded} onClick={() => loaded && void ig.newNoteFromFrag(loaded)}>
            New note from session
          </button>
          <button
            type="button"
            className="ctl primary"
            data-testid="frag-insert"
            disabled={!canInsert}
            onClick={() => loaded && void ig.insertFrag(tabId, loaded, { summary, shots: loaded.shots.filter((x) => shots.includes(x.id)).map((x) => x.id) })}
          >
            Insert
          </button>
        </div>
      </div>
    </>
  );
}
