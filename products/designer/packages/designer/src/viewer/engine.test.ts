// The engine with Three.js's WebGLRenderer replaced by a stub (jsdom has no WebGL): input
// handling, context restore, failure clean-up and that switching models frees the old ones.
import { BufferGeometry } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createViewer, type Viewer } from "./engine";
import { DEFAULT_COLORS, cssRgb, type ViewerColors } from "./look";
import { buildFrameModel, type ViewerModel } from "./model";

const renderers = vi.hoisted(() => [] as { render: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn>; forceContextLoss: ReturnType<typeof vi.fn> }[]);

vi.mock("three", async (importOriginal) => {
  const real = await importOriginal<typeof import("three")>();
  class StubRenderer {
    render = vi.fn();
    dispose = vi.fn();
    forceContextLoss = vi.fn();
    setPixelRatio() {}
    setClearColor() {}
    setSize() {}
    constructor() {
      renderers.push(this);
    }
  }
  return { ...real, WebGLRenderer: StubRenderer };
});

const colors = Object.fromEntries(Object.entries(DEFAULT_COLORS).map(([k, v]) => [k, cssRgb(v, v)])) as unknown as ViewerColors;

let canvas: HTMLCanvasElement;
let viewer: Viewer | null;
const onCamera = vi.fn();
const onPick = vi.fn();

beforeEach(() => {
  renderers.length = 0;
  onCamera.mockReset();
  onPick.mockReset();
  canvas = document.createElement("canvas");
  document.body.append(canvas);
  viewer = createViewer(canvas, { colors, onCamera, onPick, reducedMotion: true });
  viewer.resize(700, 600);
  viewer.setModel(buildFrameModel({ length: 2400, width: 800, rollers: 14 }));
});
afterEach(() => {
  viewer?.dispose();
  canvas.remove();
});

const key = (k: string, mods: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent("keydown", { key: k, cancelable: true, bubbles: true, ...mods });
  canvas.dispatchEvent(e);
  return e;
};

describe("keyboard", () => {
  it("arrow keys orbit (default prevented, reported as an orbit)", () => {
    const e = key("ArrowRight");
    expect(e.defaultPrevented).toBe(true);
    expect(onCamera).toHaveBeenLastCalledWith({ yaw: -30, pitch: 24 }, true);
  });

  it("keys with Ctrl, Cmd or Alt are left alone", () => {
    for (const mods of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      for (const k of ["ArrowRight", "+", "-"]) expect(key(k, mods).defaultPrevented).toBe(false);
    }
    expect(onCamera).not.toHaveBeenCalled();
    expect(viewer!.angles()).toEqual({ yaw: -35, pitch: 24 });
  });
});

describe("WebGL context", () => {
  it("draws again when the browser restores a lost context", () => {
    const r = renderers[0];
    const before = r.render.mock.calls.length;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(r.render.mock.calls.length).toBe(before + 1);
  });

  it("gives the renderer back if making the materials fails", () => {
    expect(() => createViewer(document.createElement("canvas"), { colors: {} as ViewerColors, onCamera, onPick })).toThrow();
    const failed = renderers.at(-1)!;
    expect(failed.dispose).toHaveBeenCalled();
    expect(failed.forceContextLoss).toHaveBeenCalled();
  });

  it("dispose frees the renderer and its context, and stops listening", () => {
    const r = renderers[0];
    viewer!.dispose();
    expect(r.dispose).toHaveBeenCalled();
    expect(r.forceContextLoss).toHaveBeenCalled();
    key("ArrowRight");
    expect(onCamera).not.toHaveBeenCalled();
    viewer = null;
  });
});

describe("switching models", () => {
  /** Live (not yet disposed) geometries of the models handed to the viewer. */
  function tracker() {
    const live = new Set<BufferGeometry>();
    return {
      live,
      add(model: ViewerModel) {
        model.root.traverse((o) => {
          const g = (o as { geometry?: BufferGeometry }).geometry;
          if (!g) return;
          live.add(g);
          g.addEventListener("dispose", () => live.delete(g));
        });
        return model;
      },
    };
  }

  it("30 switches leave the live geometry count flat; dispose frees the last model", () => {
    const t = tracker();
    const sizes = [
      { length: 2400, width: 800, rollers: 14 },
      { length: 2400, width: 1000, rollers: 14 },
      { length: 3000, width: 800, rollers: 18 },
    ];
    const counts: number[] = [];
    for (let i = 0; i < 30; i++) {
      viewer!.setModel(t.add(buildFrameModel(sizes[i % 3])));
      if (i % 3 === 2) counts.push(t.live.size);
    }
    expect(new Set(counts).size).toBe(1); // the same model (Alternative B) on show each time: same count
    expect(t.live.size).toBe(2 * 39); // Alternative B: 39 bodies, each a mesh and its edges
    viewer!.setModel(null);
    expect(t.live.size).toBe(0);
    viewer!.setModel(t.add(buildFrameModel(sizes[0])));
    viewer!.dispose();
    viewer = null;
    expect(t.live.size).toBe(0);
  });
});
