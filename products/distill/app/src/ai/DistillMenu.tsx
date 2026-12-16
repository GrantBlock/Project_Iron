// SPDX-License-Identifier: AGPL-3.0-only
// T10: the Distill menu (Distill.dc.html, screen 5): the no-AI group always, the five AI actions only while an AI service answers, the
// service sentence or the hint. A row's mousedown never takes the focus or the selection out of the editor; Escape and a click outside
// close it. A row that cannot run is aria-disabled with its reason as the title, and a click on it does nothing.
import { useEffect, useRef } from "react";
import type { Workspace } from "../editor/workspace";
import { NO_AI_HINT, type AiController } from "./controller";
import { AI_ACTIONS } from "./model";

function Item({ label, hint, reason, onRun }: { label: string; hint?: string; reason?: string | null; onRun: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      className="dm-item"
      data-testid="distill-item"
      aria-label={label}
      aria-disabled={reason ? "true" : undefined}
      title={reason ?? undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (!reason) onRun();
      }}
    >
      {label}
      {hint && (
        <>
          {" "}
          <span className="dm-hint">{hint}</span>
        </>
      )}
    </button>
  );
}

export function DistillMenu({ ai, ws, anchor }: { ai: AiController; ws: Workspace; anchor: () => HTMLElement | null }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      ai.closeMenu();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (t && (box.current?.contains(t) || anchor()?.contains(t))) return;
      ai.closeMenu();
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown, true);
    };
  }, [ai, anchor]);

  const tab = ws.active;
  const run = (fn: () => void) => () => {
    ai.closeMenu();
    fn();
  };
  const manual = !ai.aiEnabled(tab);
  return (
    <div className="distill-menu" role="menu" aria-label="Distill actions" data-testid="distill-menu" ref={box}>
      <div className="dm-label" data-testid="distill-menu-label">
        NO AI · ALWAYS WORKS OFFLINE
      </div>
      <Item label="Outline" hint="headings" onRun={run(() => ai.outline())} />
      <Item label="Collect actions" hint="→ new page" onRun={run(() => ai.openCollect())} />
      <Item label="Collect highlights" hint="==text==, quotes" onRun={run(() => void ai.runHighlights())} />
      {ai.available ? (
        <>
          <div className="dm-label" data-testid="distill-menu-label">
            {ai.mode === "claude" ? "AI · THROUGH CLAUDE" : "AI · THROUGH NETTING CORE"}
          </div>
          {AI_ACTIONS.map((a) => (
            <Item key={a.id} label={a.label} reason={ai.reasonFor(a.id, tab)} onRun={run(() => void ai.run(a.id))} />
          ))}
          <div className="dm-service" data-testid="distill-service">
            Sends to {ai.label}. Output goes to AI notes; {manual ? "this page's body is not touched." : "Insert into note is yours to click."}
          </div>
        </>
      ) : (
        <div className="dm-hint-line" data-testid="distill-hint">
          {NO_AI_HINT}
        </div>
      )}
    </div>
  );
}
