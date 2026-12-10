/**
 * The Three.js viewer (D04): draws a `ViewerModel` on a canvas with the prototype's orthographic
 * camera and controls. Drag orbits, Shift-drag or right-drag pans, the wheel and a pinch zoom,
 * arrow keys orbit and + / - zoom; standard views and Fit animate the camera; a click selects
 * the part under the pointer (or nothing, on empty space). Renders on demand, no idle loop.
 */
import {
  BufferGeometry,
  Euler,
  Float32BufferAttribute,
  LineSegments,
  Mesh,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import type { DesignerDisplay, DesignerView } from "../test-hook";
import {
  ANIMATION_MS,
  CLICK_SLOP,
  DEG,
  anglesOf,
  blendOrbit,
  dragOrbit,
  dragPan,
  easeOut,
  frustum,
  initialOrbit,
  keyOrbit,
  orbitTo,
  roundedAngles,
  VIEW_TARGETS,
  viewDirection,
  wheelZoom,
  zoomBy,
  type Orbit,
} from "./camera";
import { createMaterials, disposeMaterials, readColors, type ViewerColors, type ViewerMaterials } from "./look";
import { disposeModel, EDGES, PART, type GridSpec, type ViewerModel } from "./model";

export interface ViewerCallbacks {
  /**
   * The camera's angles changed (rounded degrees, read from the Three.js camera). `orbited` is
   * true when a drag or an arrow key turned it (the standard view no longer applies).
   */
  onCamera(angles: { yaw: number; pitch: number }, orbited: boolean): void;
  /** A click picked a part, or empty space (null). */
  onPick(part: string | null): void;
}

export interface Viewer {
  /** Shows `model` (null: none); the viewer owns it from now on and disposes it when replaced. */
  setModel(model: ViewerModel | null): void;
  setHidden(names: readonly string[]): void;
  setSelected(name: string | null): void;
  setDisplay(display: DesignerDisplay): void;
  /** Turns the camera to a standard view (animated), zoom 1, no pan. */
  goToView(view: DesignerView): void;
  /** Re-frames the model (zoom 1, no pan), keeping the angle. */
  fit(): void;
  /** The view's size in CSS pixels. */
  resize(width: number, height: number): void;
  /** The camera's angles, rounded degrees. */
  angles(): { yaw: number; pitch: number };
  /** Frees every GPU resource and gives the WebGL context back. */
  dispose(): void;
}

export interface ViewerOptions extends ViewerCallbacks {
  /** Colours; default: the tokens in effect on the canvas. */
  colors?: ViewerColors;
  /** Jump instead of animating (prefers-reduced-motion). */
  reducedMotion?: boolean;
}

/** True when this browser can make a WebGL 2 context (Three.js r163+ needs WebGL 2). */
export function webglAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.WebGL2RenderingContext !== "undefined";
}

function gridGeometry(g: GridSpec): BufferGeometry {
  const pos: number[] = [];
  for (let x = g.x0; x <= g.x1 + 1e-9; x += g.step) pos.push(x, g.y, g.z0, x, g.y, g.z1);
  for (let z = g.z0; z <= g.z1 + 1e-9; z += g.step) pos.push(g.x0, g.y, z, g.x1, g.y, z);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(pos, 3));
  return geometry;
}

const euler = new Euler(0, 0, 0, "YXZ");

/**
 * Points an orthographic camera along `orbit` at `centre` (yaw about y, then pitch about x; from
 * `reach` × 2 away) and, once the view has a size, sets its frustum so the model draws as in the
 * prototype (`frustum` in camera.ts). `radius`: half the model's bounding-box diagonal.
 */
export function aimCamera(
  camera: OrthographicCamera,
  orbit: Orbit,
  centre: Vector3,
  radius: number,
  reach: number,
  width: number,
  height: number,
): void {
  const distance = reach * 2;
  const [x, y, z] = viewDirection(orbit.yaw, orbit.pitch);
  camera.position.set(centre.x + x * distance, centre.y + y * distance, centre.z + z * distance);
  euler.set(-orbit.pitch, orbit.yaw, 0, "YXZ");
  camera.quaternion.setFromEuler(euler);
  camera.updateMatrixWorld();
  if (!width || !height) return;
  const f = frustum(width, height, radius, orbit);
  camera.left = f.left;
  camera.right = f.right;
  camera.top = f.top;
  camera.bottom = f.bottom;
  camera.near = 0;
  camera.far = distance * 2;
  camera.updateProjectionMatrix();
}

const raycaster = new Raycaster();
const ndc = new Vector2();

/**
 * The part drawn at (x, y) CSS pixels in a `width` × `height` view through `camera`, or null for
 * empty space. Hidden parts are never picked; in Wire the faces are still what is picked.
 */
export function pickPart(
  model: ViewerModel,
  hidden: ReadonlySet<string>,
  camera: OrthographicCamera,
  x: number,
  y: number,
  width: number,
  height: number,
): string | null {
  ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const targets: Mesh[] = [];
  for (const [name, group] of model.parts) {
    if (hidden.has(name)) continue;
    group.traverse((o) => {
      if (o instanceof Mesh) targets.push(o);
    });
  }
  const part = raycaster.intersectObjects(targets, false)[0]?.object.userData[PART];
  return typeof part === "string" ? part : null;
}

/**
 * Makes the viewer on `canvas`. Throws when WebGL is not available (the caller shows the view
 * without a model).
 */
export function createViewer(canvas: HTMLCanvasElement, options: ViewerOptions): Viewer {
  // preserveDrawingBuffer: the picture stays readable between frames (render on demand).
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);

  let materials: ViewerMaterials;
  try {
    materials = createMaterials(options.colors ?? readColors(canvas));
  } catch (e) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw e;
  }
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const grid = new LineSegments(new BufferGeometry(), materials.grid);
  grid.renderOrder = -1;
  grid.raycast = () => {};
  scene.add(grid);

  let model: ViewerModel | null = null;
  let hidden = new Set<string>();
  let selected: string | null = null;
  let display: DesignerDisplay = "shaded";
  let orbit: Orbit = initialOrbit();
  let width = 0;
  let height = 0;
  const centre = new Vector3();
  let radius = 1;
  let reach = 1; // the model and its grid fit in a sphere of this radius around the centre
  let lastReport = "";
  let animation = 0;
  let disposed = false;

  const dir = new Vector3();

  function placeCamera(): void {
    aimCamera(camera, orbit, centre, radius, reach, width, height);
  }

  function angles(): { yaw: number; pitch: number } {
    placeCamera();
    camera.getWorldDirection(dir).negate();
    return roundedAngles(anglesOf([dir.x, dir.y, dir.z], orbit.yaw / DEG));
  }

  function report(orbited: boolean): void {
    const a = angles();
    const key = `${a.yaw}/${a.pitch}/${orbited}`;
    if (key === lastReport) return;
    lastReport = key;
    options.onCamera(a, orbited);
  }

  function render(): void {
    if (disposed || !width || !height) return;
    placeCamera();
    renderer.render(scene, camera);
  }

  function paint(): void {
    if (!model) return;
    const wire = display === "wire";
    for (const [name, group] of model.parts) {
      group.visible = !hidden.has(name);
      const on = name === selected;
      group.traverse((o) => {
        if (o instanceof Mesh) o.material = wire ? materials.faceHidden : on ? materials.faceSelected : materials.face;
        else if (o instanceof LineSegments && o.userData[EDGES]) {
          o.material = wire ? (on ? materials.wireSelected : materials.wire) : on ? materials.edgeSelected : materials.edge;
          // The selected part's edges over the others' (the prototype draws them last when nearer).
          o.renderOrder = on ? 1 : 0;
        }
      });
    }
  }

  function stopAnimation(): void {
    if (animation) cancelAnimationFrame(animation);
    animation = 0;
  }

  /** Moves the camera to `to` (animated unless reduced motion), as the prototype's go(). */
  function go(to: Orbit): void {
    stopAnimation();
    lastReport = ""; // report the start too: the angles shown are always the camera's
    if (options.reducedMotion || !width || !height) {
      orbit = to;
      render();
      report(false);
      return;
    }
    const from = orbit;
    const t0 = performance.now();
    const step = (now: number) => {
      if (disposed) return;
      const k = Math.min(1, (now - t0) / ANIMATION_MS);
      orbit = k >= 1 ? to : blendOrbit(from, to, easeOut(k));
      render();
      report(false);
      animation = k < 1 ? requestAnimationFrame(step) : 0;
    };
    step(t0);
  }

  /* ---- input ---- */
  const events = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts: AddEventListenerOptions = {}) =>
    canvas.addEventListener(type, fn as EventListener, { ...opts, signal: events.signal });

  const pointers = new Map<number, { x: number; y: number }>();
  let drag: { x: number; y: number; startX: number; startY: number; moved: boolean; pan: boolean } | null = null;
  let pinch = 0;
  const local = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinchDistance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  on("pointerdown", (e) => {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Not capturable (synthetic event): the drag still works while the pointer stays on the view.
    }
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) {
      drag = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false, pan: e.shiftKey || e.button === 2 };
    } else if (pointers.size === 2) {
      pinch = pinchDistance();
      if (drag) drag.moved = true; // a pinch is never a click
    }
  });

  on("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 2) {
      const d = pinchDistance();
      if (pinch) {
        stopAnimation();
        orbit = zoomBy(orbit, d / pinch);
        render();
      }
      pinch = d;
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > CLICK_SLOP) drag.moved = true;
    if (!dx && !dy) return;
    stopAnimation();
    if (drag.pan) {
      orbit = dragPan(orbit, dx, dy);
      render();
    } else {
      orbit = dragOrbit(orbit, dx, dy);
      render();
      report(true);
    }
  });

  const release = (e: PointerEvent, cancelled: boolean) => {
    const at = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (pointers.size > 0) return;
    const click = !cancelled && drag && !drag.moved && at;
    drag = null;
    if (click) options.onPick(pick(at.x, at.y));
  };
  on("pointerup", (e) => release(e, false));
  on("pointercancel", (e) => release(e, true));
  on("contextmenu", (e) => e.preventDefault());
  // The browser gave a lost context back (Three.js re-creates its GPU data): draw again.
  canvas.addEventListener("webglcontextrestored", () => render(), { signal: events.signal });
  on(
    "wheel",
    (e) => {
      e.preventDefault();
      stopAnimation();
      orbit = wheelZoom(orbit, e.deltaY);
      render();
    },
    { passive: false },
  );
  on("keydown", (e) => {
    const next = keyOrbit(orbit, e.key, e);
    if (!next) return;
    e.preventDefault();
    stopAnimation();
    orbit = next.orbit;
    render();
    if (next.orbits) report(true);
  });

  /** The part drawn at (x, y) CSS pixels in the view, or null. */
  function pick(x: number, y: number): string | null {
    if (!model || !width || !height) return null;
    placeCamera();
    return pickPart(model, hidden, camera, x, y, width, height);
  }

  const viewer: Viewer = {
    setModel(next) {
      if (next === model) return;
      const first = !model;
      if (model) disposeModel(model);
      model = next;
      grid.geometry.dispose();
      grid.geometry = next ? gridGeometry(next.grid) : new BufferGeometry();
      if (next) {
        scene.add(next.root);
        next.bounds.getCenter(centre);
        radius = next.bounds.getSize(dir).length() / 2 || 1;
        const g = next.grid;
        const corners = [
          [g.x0, g.z0],
          [g.x0, g.z1],
          [g.x1, g.z0],
          [g.x1, g.z1],
        ].map(([x, z]) => Math.hypot(x - centre.x, g.y - centre.y, z - centre.z));
        reach = Math.max(radius, ...corners) * 1.1;
      }
      paint();
      // As the prototype: a new version re-frames at the current angle.
      if (first) render();
      else go({ ...orbit, zoom: 1, panX: 0, panY: 0 });
    },
    setHidden(names) {
      hidden = new Set(names);
      paint();
      render();
    },
    setSelected(name) {
      selected = name;
      paint();
      render();
    },
    setDisplay(next) {
      display = next;
      paint();
      render();
    },
    goToView(view) {
      const t = VIEW_TARGETS[view];
      go(orbitTo(t.yaw, t.pitch));
    },
    fit() {
      go({ ...orbit, zoom: 1, panX: 0, panY: 0 });
    },
    resize(w, h) {
      if (w === width && h === height) return;
      width = w;
      height = h;
      renderer.setSize(Math.max(1, w), Math.max(1, h), false);
      render();
    },
    angles,
    dispose() {
      if (disposed) return;
      disposed = true;
      stopAnimation();
      events.abort();
      if (model) disposeModel(model);
      model = null;
      grid.geometry.dispose();
      disposeMaterials(materials);
      renderer.dispose();
      // Give the WebGL context back now, not when the canvas is garbage-collected.
      renderer.forceContextLoss();
    },
  };
  placeCamera();
  return viewer;
}
