// T6: the session tab's Summary region (D22, success criterion 7: a summary is requested and saved in 2 actions):
// Summary request (Grant's wording from Settings, else a marked draft) with Copy request; the captured reply (the
// newest Markdown copy from Claude on this PC) or a pasted one, saved in one click with Save summary; the session's
// Summaries with a read-only view. Disconnect asks first and offers Request summary (improvement 12; A: it sits here
// until the session bar of T7/T8 holds it, and it does not end anything yet).
import { useEffect, useRef, useState } from "react";
import { Icon } from "../ds";
import type { Summary } from "../native/summary";
import { SUMMARY_SOURCE_LABEL } from "../native/summary";
import { classify } from "../native/safety";
import { Markdown } from "./Markdown";

export const DRAFT_MARK = "Draft (not yet approved by Grant)";

export interface SummaryPanelProps {
  /** The wording to request a summary with. */
  request: string;
  /** The wording is the unapproved draft (Grant has not set his in Settings). */
  draft: boolean;
  /** The captured reply (id and text), or null. */
  captured: { id: string; text: string; name: string } | null;
  summaries: readonly Summary[];
  onCopy: (text: string) => Promise<boolean>;
  /** Save the body; resolves true when it was saved. */
  onSave: (body: string) => Promise<boolean>;
  onView: (s: Summary) => Promise<string>;
}

export function SummaryPanel({ request, draft, captured, summaries, onCopy, onSave, onView }: SummaryPanelProps) {
  const [text, setText] = useState(request);
  useEffect(() => setText(request), [request]);
  const [pasted, setPasted] = useState("");
  const [savedCapture, setSavedCapture] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<{ id: string; text: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const capture = captured && captured.id !== savedCapture ? captured : null;
  const canSave = !busy && (pasted.trim().length > 0 || !!capture);

  const save = async () => {
    const usePasted = pasted.trim().length > 0;
    const body = usePasted ? pasted : capture?.text;
    if (!body) return;
    setBusy(true);
    try {
      if (await onSave(body)) {
        if (usePasted) setPasted("");
        else if (capture) setSavedCapture(capture.id);
      } else if (usePasted) {
        // Refused for a secret: the box keeps the text with each secret hidden, so it never stays on screen (A).
        const verdict = classify(pasted);
        if (verdict.flagged) setPasted(verdict.masked);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card summary" role="region" aria-labelledby="sum-title">
      <h3 id="sum-title">
        <Icon name="file-text" size={14} />
        Summary
      </h3>
      <label className="field">
        <span className="hint">Summary request: copy it into the Claude session, then copy Claude's reply</span>
        <textarea aria-label="Summary request" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {draft && <span className="hint draftmark">{DRAFT_MARK}. Set the wording in Settings → Summary request wording.</span>}
      <span className="inrow wrap">
        <button type="button" className="btn" disabled={!text.trim()} onClick={() => void onCopy(text)}>
          <Icon name="copy" />
          Copy request
        </button>
        <button type="button" className="btn primary" disabled={!canSave} onClick={() => void save()}>
          <Icon name="save" />
          Save summary
        </button>
        <span className="grow" />
        <button type="button" className="btn" onClick={() => setAsking(true)}>
          <Icon name="unplug" />
          Disconnect
        </button>
      </span>
      <span className="hint" data-testid="captured-reply">
        {capture ? `Reply captured: ${capture.name}` : "No reply captured yet: copy Claude's reply, or paste it below."}
      </span>
      <label className="field">
        <span className="hint">Pasted reply (used instead of the captured one)</span>
        <textarea aria-label="Pasted reply" rows={3} value={pasted} onChange={(e) => setPasted(e.target.value)} />
      </label>
      <h4 className="sumhead" id="sum-list">
        Summaries
      </h4>
      <ul className="cliplist sumlist" aria-labelledby="sum-list">
        {summaries.map((s) => (
          <li key={s.id} className="clipitem">
            <Icon name="file-text" size={14} />
            <span className="cn" title={s.savedTo}>
              {s.name}
            </span>
            <button
              type="button"
              className="btn"
              aria-pressed={viewing?.id === s.id}
              onClick={() => {
                if (viewing?.id === s.id) return setViewing(null);
                void onView(s).then(
                  (t) => setViewing({ id: s.id, text: t }),
                  () => undefined,
                );
              }}
            >
              View
            </button>
            <span className="cm">
              <span className="origin">{SUMMARY_SOURCE_LABEL[s.source]}</span>
              <span>· {s.savedTo}</span>
            </span>
          </li>
        ))}
      </ul>
      {!summaries.length && <span className="hint">No summaries saved for this session yet.</span>}
      {viewing && summaries.some((s) => s.id === viewing.id) && <Markdown text={viewing.text} label="Summary text" />}
      {asking && (
        <EndSessionDialog
          onRequest={() => {
            setAsking(false);
            void onCopy(text);
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </section>
  );
}

/** Improvement 12: before a session ends, offer to request its summary. */
function EndSessionDialog({ onRequest, onClose }: { onRequest: () => void; onClose: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="veil" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dialog card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="end-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <h3 id="end-title">End session</h3>
        <span className="hint">Ask Claude for a summary before you leave? Request summary copies the Summary request; paste it into the Claude session.</span>
        <span className="inrow wrap">
          <button ref={first} type="button" className="btn primary" onClick={onRequest}>
            <Icon name="copy" />
            Request summary
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Not now
          </button>
        </span>
      </div>
    </div>
  );
}
