// SPDX-License-Identifier: AGPL-3.0-only
// T13: the AI notes as a bottom sheet on phone and tablet (test/T13-CONTRACT.md, A): as wide as the screen, on the bottom edge, at most 92 % of
// the height; it holds T10's AI notes section of the active note (its own ids: ai-entry, ai-copy, ai-delete, ai-insert, ...).
import { useEffect } from "react";
import type { AiController } from "../ai/controller";
import type { Tab } from "../editor/workspace";
import { AiNotesSection } from "../ai/AiNotesSection";

export function AiSheet({ ai, tab, onClose }: { ai: AiController; tab: Tab; onClose(): void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="ai-sheet-layer">
      <div className="ai-sheet" data-testid="ai-sheet" role="dialog" aria-modal="true" aria-label="AI notes">
        <div className="ai-sheet-top">
          <strong>AI notes</strong>
          <span className="grow" />
          <button type="button" className="ctl tap" data-testid="ai-sheet-close" aria-label="Close AI notes" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="ai-sheet-body">
          <AiNotesSection ai={ai} tab={tab} />
        </div>
      </div>
    </div>
  );
}
