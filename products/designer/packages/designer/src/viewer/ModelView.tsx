/**
 * The 3D view's canvas and its Three.js viewer, as a React component. The canvas is made here
 * (not rendered by React), so every mount gets a fresh WebGL context and an unmount gives it back.
 * Without WebGL the canvas stays, focusable and labelled, with no model drawn (`data-state`
 * "unavailable"), and the rest of the Designer works as before.
 */
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { VersionModel } from "../design";
import type { DesignerDisplay, DesignerView } from "../test-hook";
import { applyModelEdits, noEdits } from "./edits";
import { createViewer, webglAvailable, type Viewer } from "./engine";
import { buildFrameModel, disposeModel, loadGlbModel } from "./model";

export interface ModelViewProps {
  /** The canvas's accessible name ("3D model of the palletizer frame. ..."). */
  label: string;
  /** Changes when the model to show changes (the version id): the view re-frames. */
  modelKey: string;
  model: VersionModel | undefined;
  hidden: readonly string[];
  selected: string | null;
  display: DesignerDisplay;
  /** Rounded degrees from the camera; `orbited` after a drag or an arrow key. */
  onCamera(angles: { yaw: number; pitch: number }, orbited: boolean): void;
  /** A click picked a part, or empty space (null). */
  onPick(part: string | null): void;
  /** The view's CSS pixel size, whenever it changes. */
  onSize(size: { width: number; height: number }): void;
  /** Loading a GLB failed. */
  onModelError?(error: unknown): void;
}

export interface ModelViewHandle {
  goToView(view: DesignerView): void;
  fit(): void;
}

export const ModelView = forwardRef<ModelViewHandle, ModelViewProps>(function ModelView(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  useImperativeHandle(ref, () => ({
    goToView: (view) => viewerRef.current?.goToView(view),
    fit: () => viewerRef.current?.fit(),
  }), []);

  // The canvas and the viewer: made on mount, disposed on unmount (layout effects run in order,
  // so the effects below see the viewer in the same commit).
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const canvas = document.createElement("canvas");
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", latest.current.label);
    el.appendChild(canvas);
    canvasRef.current = canvas;

    let viewer: Viewer | null = null;
    if (webglAvailable()) {
      try {
        viewer = createViewer(canvas, {
          onCamera: (angles, orbited) => latest.current.onCamera(angles, orbited),
          onPick: (part) => latest.current.onPick(part),
          reducedMotion: typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches,
        });
      } catch (e) {
        console.warn("[designer] 3D view not available:", e);
      }
    }
    viewerRef.current = viewer;
    el.dataset.state = viewer ? "ready" : "unavailable";
    if (!viewer) canvas.title = "The 3D view is not available in this browser.";

    const measure = () => {
      const r = canvas.getBoundingClientRect();
      viewer?.resize(r.width, r.height);
      latest.current.onSize({ width: Math.round(r.width), height: Math.round(r.height) });
    };
    measure();
    let stop: () => void;
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      stop = () => window.removeEventListener("resize", measure);
    } else {
      const observer = new ResizeObserver(measure);
      observer.observe(canvas);
      stop = () => observer.disconnect();
    }
    return () => {
      stop();
      viewer?.dispose();
      viewerRef.current = null;
      canvasRef.current = null;
      canvas.remove();
    };
  }, []);

  const { label, modelKey, model, display, selected } = props;
  const hiddenKey = props.hidden.join("\n");
  // What identifies the model: the frame's sizes, or the GLB's bytes (the same object).
  const modelId = !model ? null : model.kind === "frame" ? `frame ${model.length} ${model.width} ${model.rollers}` : model.glb;
  // D07: chat edits drawn on top of the model (scale, move, turn).
  const editsId = noEdits(model?.edits) ? "" : JSON.stringify(model!.edits);

  useLayoutEffect(() => {
    canvasRef.current?.setAttribute("aria-label", label);
  }, [label]);

  useLayoutEffect(() => {
    if (canvasRef.current) canvasRef.current.dataset.display = display;
    viewerRef.current?.setDisplay(display);
  }, [display]);

  useLayoutEffect(() => {
    viewerRef.current?.setHidden(hiddenKey ? hiddenKey.split("\n") : []);
  }, [hiddenKey]);

  useLayoutEffect(() => {
    viewerRef.current?.setSelected(selected);
  }, [selected]);

  // The model: the sample frame is built at once; a GLB is parsed first (the view keeps the
  // previous model until it is ready, and none if it fails to load).
  useLayoutEffect(() => {
    const viewer = viewerRef.current;
    const model = latest.current.model;
    if (!viewer) return;
    if (!model) {
      viewer.setModel(null);
      return;
    }
    if (model.kind === "frame") {
      viewer.setModel(applyModelEdits(buildFrameModel(model), model.edits, 1));
      return;
    }
    let live = true;
    loadGlbModel(model.glb).then(
      (loaded) => {
        if (live && viewerRef.current === viewer) viewer.setModel(applyModelEdits(loaded, model.edits, 0.001));
        else disposeModel(loaded);
      },
      (e) => {
        if (!live) return;
        // Never leave the previous version's model on view under this version.
        if (viewerRef.current === viewer) viewer.setModel(null);
        latest.current.onModelError?.(e);
      },
    );
    return () => {
      live = false;
    };
    // modelKey: a new version re-frames even when its model is the same.
  }, [modelKey, modelId, editsId]);

  return <div className="p8-gl" ref={host} />;
});
