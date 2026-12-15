// SPDX-License-Identifier: AGPL-3.0-only
// T10: the AI notes section's body (RightPanel.dc.html, AI notes tab): the manual-note sentence, the busy line, the error, the entries
// of `<note>.assets/ai-notes.md` newest first with Copy, Delete and Insert into note, and the service label for the next send.
import type { Tab } from "../editor/workspace";
import type { AiController } from "./controller";
import { SERVICE_LABEL, actionLabel } from "./model";

const keep = (e: { preventDefault(): void }) => e.preventDefault();

export function AiNotesSection({ ai, tab }: { ai: AiController; tab: Tab }) {
  const entries = ai.entries();
  const enabled = ai.aiEnabled(tab);
  const error = ai.error(tab);
  return (
    <div className="ai-notes">
      {!enabled && (
        <div className="ai-manual-note" data-testid="ai-manual-note">
          <b>Manual note.</b> AI output stays here and never enters the page body.
        </div>
      )}
      {ai.isBusy(tab) && (
        <div className="ai-busy" data-testid="ai-busy" role="status">
          Working...
        </div>
      )}
      {error && (
        <div className="ai-error" data-testid="ai-error" role="alert">
          {error}
        </div>
      )}
      {entries.length === 0 ? (
        <p className="empty-line" data-testid="ai-notes-empty">
          No AI notes yet. Run Distill ▾ → Summarize
        </p>
      ) : (
        <div className="ai-notes-list" data-testid="ai-notes-list">
          {entries.map((e, i) => (
            <div key={`${i}:${e.time}:${e.action}`} className="ai-entry" data-testid="ai-entry" data-action={e.action} data-service={e.service}>
              <div className="ai-entry-head" data-testid="ai-entry-head">
                <span className="ai-spark" aria-hidden="true">
                  ✦
                </span>
                <b className="ai-entry-action" data-testid="ai-entry-action">
                  {actionLabel(e.action)}
                </b>
                <span className="ai-entry-meta" data-testid="ai-entry-meta">
                  {SERVICE_LABEL[e.service]} · {e.time}
                </span>
              </div>
              {e.action === "distill-selection" ? (
                <div className="ai-diff" data-testid="ai-diff">
                  <div className="ai-diff-old" data-testid="ai-diff-old">
                    {e.from ?? ""}
                  </div>
                  <div className="ai-diff-new" data-testid="ai-diff-new">
                    {e.text}
                  </div>
                </div>
              ) : (
                <div className="ai-entry-text" data-testid="ai-entry-text">
                  {e.text}
                </div>
              )}
              <div className="ai-entry-actions">
                <button type="button" className="ai-btn" data-testid="ai-copy" onMouseDown={keep} onClick={() => ai.copy(i)}>
                  Copy
                </button>
                <button type="button" className="ai-btn" data-testid="ai-delete" onMouseDown={keep} onClick={() => void ai.remove(i)}>
                  Delete
                </button>
                <button
                  type="button"
                  className="ai-btn ai-insert"
                  data-testid="ai-insert"
                  disabled={!enabled}
                  title={enabled ? "Insert into note at the cursor, as a marked > [!ai] callout" : "AI off: a manual note. Turn on AI (AI-enabled note) to insert"}
                  onMouseDown={keep}
                  onClick={() => ai.insert(i)}
                >
                  Insert into note
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {ai.available && (
        <div className="ai-service" data-testid="ai-service">
          Sends to {ai.label}
        </div>
      )}
    </div>
  );
}
