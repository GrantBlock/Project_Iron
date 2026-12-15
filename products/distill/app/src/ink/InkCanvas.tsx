// SPDX-License-Identifier: AGPL-3.0-only
// T12: the Excalidraw canvas inside the ink dialog. Loaded lazily (the first canvas pulls the bundle); its fonts come from the app.
import "@excalidraw/excalidraw/index.css";
import { Excalidraw, newElementWith } from "@excalidraw/excalidraw";
import { useEffect, useMemo, useRef } from "react";
import type { InkElement, InkScene } from "./format";
import { HIGHLIGHT, HIGHLIGHTER_OPACITY, HIGHLIGHTER_WIDTH, PEN_WIDTH, type InkController, type InkTool } from "./controller";

type Api = {
  getSceneElementsIncludingDeleted(): readonly InkElement[];
  getAppState(): Record<string, unknown>;
  getFiles(): Record<string, unknown>;
  setActiveTool(t: { type: string }): void;
  updateScene(s: { appState?: Record<string, unknown>; elements?: readonly InkElement[] }): void;
};

const TOOL: Record<InkTool, string> = { select: "selection", type: "text", pen: "freedraw", highlighter: "freedraw", eraser: "eraser", lasso: "lasso", shape: "rectangle" };

function applyTool(api: Api, tool: InkTool, color: string) {
  const appState: Record<string, unknown> =
    tool === "highlighter"
      ? { currentItemStrokeColor: HIGHLIGHT, currentItemStrokeWidth: HIGHLIGHTER_WIDTH, currentItemOpacity: HIGHLIGHTER_OPACITY }
      : { currentItemStrokeColor: color, currentItemStrokeWidth: PEN_WIDTH, currentItemOpacity: 100 };
  api.updateScene({ appState: { ...appState, currentItemStrokeWidthKey: "thin" } });
  api.setActiveTool({ type: TOOL[tool] });
}

export default function InkCanvas({ ink, scene, tool, color }: { ink: InkController; scene: InkScene; tool: InkTool; color: string }) {
  const api = useRef<Api | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const current = useRef({ tool, color });
  const styled = useRef(new Set<string>());
  const initialIds = useMemo(() => new Set(scene.elements.map((e) => e.id)), [scene]);
  current.current = { tool, color };

  useEffect(() => {
    if (api.current) applyTool(api.current, tool, color);
  }, [tool, color]);

  // Pen input (A): a touch that comes while a pen is down never reaches Excalidraw (palm rejection); every pointer or key marks the user's
  // own change; a pointer capture Excalidraw asks for on a pointer the browser does not know is ignored, not thrown.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const pens = new Set<number>();
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "pen") {
        if (e.type === "pointerdown") pens.add(e.pointerId);
        else if (e.type === "pointerup" || e.type === "pointercancel") pens.delete(e.pointerId);
      } else if (e.pointerType === "touch" && pens.size > 0) {
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      if (e.type === "pointerdown") {
        ink.touch();
        const t = e.target as Element & { __inkSafe?: boolean };
        if (t && !t.__inkSafe && typeof t.setPointerCapture === "function") {
          const orig = t.setPointerCapture.bind(t);
          t.setPointerCapture = (id: number) => {
            try {
              orig(id);
            } catch {
              /* a synthetic or finished pointer */
            }
          };
          t.__inkSafe = true;
        }
      }
    };
    const onKey = () => ink.touch();
    const types = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
    for (const t of types) el.addEventListener(t, onPointer, true);
    // Touches of the palm also come through the window's own listeners (Excalidraw's moves and ups): drop them there too.
    const onWin = (e: PointerEvent) => {
      if (e.pointerType === "touch" && pens.size > 0) e.stopImmediatePropagation();
      if (e.pointerType === "pen" && (e.type === "pointerup" || e.type === "pointercancel")) queueMicrotask(() => pens.delete(e.pointerId));
    };
    for (const t of types) window.addEventListener(t, onWin, true);
    el.addEventListener("keydown", onKey, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      for (const t of types) el.removeEventListener(t, onPointer, true);
      for (const t of types) window.removeEventListener(t, onWin, true);
      el.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [ink]);

  // One Excalidraw element per drawing: its props never change while it is open (a new callback would hand the API over again).
  const canvas = useMemo(
    () => (
        <Excalidraw
          initialData={{ elements: scene.elements as never, appState: { ...scene.appState, viewBackgroundColor: "#ffffff" } as never, files: scene.files as never }}
          onExcalidrawAPI={(a) => {
            if (!a) return;
            const x = a as unknown as Api;
            api.current = x;
            ink.attach({ elements: () => x.getSceneElementsIncludingDeleted(), appState: () => x.getAppState(), files: () => x.getFiles() });
          }}
          onInitialize={(a) => {
            // The initial scene is loaded: from now on a pointer draws (before it Excalidraw drops the strokes).
            const x = a as unknown as Api;
            applyTool(x, current.current.tool, current.current.color);
            // Once more after Excalidraw's own first renders (its initial state would otherwise win the first stroke, A).
            setTimeout(() => {
              applyTool(x, current.current.tool, current.current.color);
              (host.current?.querySelector(".excalidraw-container") as HTMLElement | null)?.focus();
              ink.setReady();
            }, 50);
          }}
          onChange={(elements, appState) => ink.changed(elements as unknown as InkElement[], (appState as unknown as { selectedElementIds: Record<string, unknown> }).selectedElementIds ?? {})}
          onPointerUp={() => {
            // Excalidraw's widths are keys (thin, medium, bold): a new pen or highlighter stroke gets Distill's width and opacity (A).
            const x = api.current;
            const { tool: t } = current.current;
            if (!x || (t !== "pen" && t !== "highlighter")) return;
            setTimeout(() => {
              const all = x.getSceneElementsIncludingDeleted();
              const last = all[all.length - 1];
              if (!last || last.type !== "freedraw" || last.isDeleted || styled.current.has(last.id) || initialIds.has(last.id)) return;
              styled.current.add(last.id);
              const want = t === "highlighter" ? { strokeWidth: HIGHLIGHTER_WIDTH, opacity: HIGHLIGHTER_OPACITY } : { strokeWidth: PEN_WIDTH, opacity: 100 };
              if (last.strokeWidth === want.strokeWidth && last.opacity === want.opacity) return;
              x.updateScene({ elements: all.map((e) => (e.id === last.id ? (newElementWith(e as never, want as never) as unknown as InkElement) : e)) });
            }, 0);
          }}
          handleKeyboardGlobally={true}
          UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, toggleTheme: false, changeViewBackgroundColor: false, clearCanvas: false }, tools: { image: false } }}
          detectScroll={false}
        />
    ),
    [ink, scene, initialIds],
  );

  return (
    <div className="ink-excalidraw" ref={host}>
      {canvas}
    </div>
  );
}
