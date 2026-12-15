// SPDX-License-Identifier: AGPL-3.0-only
// T12: the ink dialog (test/T12-CONTRACT.md "UI ids and behaviour"): a modal over the editor with Distill's own tool bar (the design's Draw
// ribbon: Select, Type, Pen, Highlighter, Eraser, Lasso, Shapes and the four inks), the Excalidraw canvas, the save status and Done.
import { lazy, Suspense, useEffect } from "react";
import { INKS, type InkController, type InkTool } from "./controller";
import { loadExcalidraw } from "./controller";
import "./ink.css";

const InkCanvas = lazy(() => loadExcalidraw().then(() => import("./InkCanvas")));

const TOOLS: { id: InkTool; label: string; glyph: string }[] = [
  { id: "select", label: "Select", glyph: "⬚" },
  { id: "type", label: "Type", glyph: "T" },
  { id: "pen", label: "Pen", glyph: "✎" },
  { id: "highlighter", label: "Highlighter", glyph: "▍" },
  { id: "eraser", label: "Eraser", glyph: "⌫" },
  { id: "lasso", label: "Lasso", glyph: "◌" },
  { id: "shape", label: "Shapes", glyph: "▭" },
];

export function InkDialog({ ink }: { ink: InkController }) {
  const d = ink.drawing;
  useEffect(() => {
    // Escape saves and closes (A), unless Excalidraw is editing a text element: then Escape ends the text first.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const a = document.activeElement;
      if (a && a.tagName === "TEXTAREA" && a.closest("[data-testid='ink-canvas']")) return;
      e.preventDefault();
      e.stopPropagation();
      void ink.close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [ink]);
  if (!d) return null;
  // A tool or an ink keeps the keyboard and the pointer with the canvas (Excalidraw drops the first stroke after it lost the focus).
  const pick = (fn: () => void) => {
    fn();
    (document.querySelector("[data-testid='ink-canvas'] .excalidraw-container") as HTMLElement | null)?.focus();
  };
  return (
    <div className="ink-backdrop">
      <div className="ink-dialog" role="dialog" aria-modal="true" aria-label="Draw with pen" data-testid="ink-dialog">
        <div className="ink-tools" role="toolbar" aria-label="Pen tools" data-testid="ink-tools">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className="tool" data-testid={`ink-tool-${t.id}`} aria-pressed={ink.ready && ink.tool === t.id} disabled={!ink.ready} title={t.label} aria-label={t.label} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(() => ink.setTool(t.id))}>
              {t.glyph}
            </button>
          ))}
          <span className="tool-sep" aria-hidden="true" />
          {INKS.map((c) => (
            <button key={c.hex} type="button" className="ink-color" aria-label={c.name} title={c.name} data-color={c.hex} aria-pressed={ink.color === c.hex} style={{ background: c.hex }} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(() => ink.setColor(c.hex))} />
          ))}
          <span className="grow" />
          <span className="ink-status" data-testid="ink-status" role="status">
            {ink.status === "Unsaved ink" ? (ink.error ? `● Unsaved ink: ${ink.error}` : "● Unsaved ink") : ink.status}
          </span>
          <button type="button" className="ctl primary" data-testid="ink-close" onClick={() => void ink.close()}>
            Done
          </button>
        </div>
        <div className="ink-canvas" data-testid="ink-canvas">
          <Suspense fallback={<div className="ink-loading">Loading the canvas…</div>}>
            <InkCanvas key={d.seq} ink={ink} scene={d.scene} tool={ink.tool} color={ink.color} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
