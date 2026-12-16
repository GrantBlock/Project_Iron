// SPDX-License-Identifier: AGPL-3.0-only
// T9: the Jolt clipboard section of the right sidebar (RightPanel.dc.html's Clipboard tab, test/T9-CONTRACT.md "clips-section"): its own
// header below T1's four (not a `section-header`), the mark and title, RECENT · n, one card per listable clip; a click inserts the clip at
// the cursor of the active tab. Not built (A, ISSUES): the design's selected card with Insert at cursor / Pin / New page, the filter
// chips, the Sync toggle and the PINNED group.
import { useEffect, useMemo } from "react";
import type { Workspace } from "../editor/workspace";
import type { Clip } from "../platform/types";
import { NEEDS_HOST_TEXT, type Integrations } from "./controller";
import { clipAge } from "./model";
import "./integrations.css";

function hiddenText(n: number): string {
  return n === 1 ? "1 clip hidden: Jolt flagged it as a secret." : `${n} clips hidden: Jolt flagged them as secrets.`;
}

export function ClipsSection({ ws, ig }: { ws: Workspace; ig: Integrations }) {
  const { open, list, hidden, error } = ig.clips;
  const host = ig.status.host;
  const shown = open && host && list ? list : null;
  // Image thumbnails: one object URL per image clip of the list shown, revoked when the list changes.
  const thumbs = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of shown ?? []) if (c.kind === "image" && c.bytes) m.set(c.id, URL.createObjectURL(new Blob([c.bytes.slice().buffer as ArrayBuffer], { type: c.mime ?? "image/png" })));
    return m;
  }, [shown]);
  useEffect(() => () => thumbs.forEach((u) => URL.revokeObjectURL(u)), [thumbs]);
  const noNote = !ws.active;
  const now = Date.now();
  return (
    <section className="rp-section clips-section" data-testid="clips-section">
      <button type="button" className="section" data-testid="clips-header" aria-expanded={open} onClick={() => ig.setClipsOpen(!open)}>
        <span className="section-label">Jolt clipboard</span>
        <span className="rp-caret" aria-hidden="true" />
      </button>
      {open && (
        <div className="clips-body" data-testid="clips-body">
          <div className="clips-head">
            <span className="clips-mark" data-testid="clips-mark" aria-hidden="true" />
            <b className="clips-title" data-testid="clips-title">
              Jolt clipboard
            </b>
            <button type="button" className="clips-refresh" data-testid="clips-refresh" aria-label="Refresh clips" title="Refresh clips" onMouseDown={(e) => e.preventDefault()} onClick={() => void ig.fetchClips()}>
              ↻
            </button>
          </div>
          {!host || error ? (
            <p className="clips-unavailable" data-testid="clips-unavailable" role="status">
              {!host ? `The Jolt clipboard ${NEEDS_HOST_TEXT}.` : error}
            </p>
          ) : shown === null ? (
            <p className="clips-empty">Reading the clips…</p>
          ) : (
            <>
              <div className="clips-group-label" data-testid="clips-group-label">
                RECENT · {shown.length}
              </div>
              {shown.length === 0 ? (
                <p className="clips-empty" data-testid="clips-empty">
                  No clips in Jolt yet.
                </p>
              ) : (
                <div className="clips-list" data-testid="clips-list">
                  {shown.map((c) => (
                    <ClipCard key={c.id} clip={c} thumb={thumbs.get(c.id)} disabled={noNote} age={clipAge(c.createdAt, now)} onPick={() => void ig.insertClip(c)} />
                  ))}
                </div>
              )}
              {hidden > 0 && (
                <div className="clips-hidden-note" data-testid="clips-hidden-note">
                  {hiddenText(hidden)}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

function ClipCard({ clip, thumb, disabled, age, onPick }: { clip: Clip; thumb?: string; disabled: boolean; age: string; onPick: () => void }) {
  return (
    <button
      type="button"
      className="clip-item"
      data-testid="clip-item"
      data-id={clip.id}
      data-kind={clip.kind}
      disabled={disabled}
      title={disabled ? "Open a note to insert this clip" : "Insert at the cursor"}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
    >
      {clip.kind === "image" && (
        <span className="clip-thumb" data-testid="clip-thumb">
          {thumb && <img src={thumb} alt="" />}
        </span>
      )}
      <span className="clip-text" data-testid="clip-text">
        {clip.text ?? ""}
      </span>
      <span className="clip-meta" data-testid="clip-meta">
        <span className="clip-dot" data-testid="clip-dot" aria-hidden="true" />
        {`${clip.device} · ${clip.app}`}
        <span className="clip-spacer" />
        {age}
      </span>
    </button>
  );
}
