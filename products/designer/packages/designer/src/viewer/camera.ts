/**
 * Camera maths for the viewer, the P08 prototype's conventions (pure functions, no Three.js).
 *
 * The camera orbits the model's centre. `yaw` turns it around the vertical axis (y), `pitch` tilts
 * it; Front (0 / 0) looks along the depth axis (-z), Top (0 / 90) looks down. The projection is
 * orthographic, as in the prototype: one model unit is `scale` CSS pixels, where
 * `scale = min(width, height) / (radius × 1.95) × zoom`, and the model's centre sits at
 * `(width / 2 + panX, height / 2 + panY + 8)` in the view.
 */
import type { DesignerView } from "../test-hook";

/** Where the camera is: angles in radians, zoom factor, pan in CSS pixels. */
export interface Orbit {
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
}

export const DEG = Math.PI / 180;
/** Drag and arrow keys stop the pitch here (radians), short of straight up or down. */
export const PITCH_LIMIT = 1.55;
export const ZOOM_MIN = 0.4;
export const ZOOM_MAX = 5;
/** Radians per CSS pixel of drag. */
export const DRAG_SPEED = 0.008;
/** Radians per arrow key press. */
export const KEY_STEP = 0.08;
/** Camera animation length (standard views, Fit, version switch). */
export const ANIMATION_MS = 320;
/** A press that moves more than this (CSS pixels) is a drag, not a click. */
export const CLICK_SLOP = 3;
/** The model's centre sits this many CSS pixels below the view's centre (the prototype's). */
export const CENTRE_DROP = 8;

/**
 * The standard views' angles in degrees, as the camera turns to them. Top is 89.9, as in the
 * prototype (it reports 90 once rounded).
 */
export const VIEW_TARGETS: Record<DesignerView, { yaw: number; pitch: number }> = {
  iso: { yaw: -35, pitch: 24 },
  front: { yaw: 0, pitch: 0 },
  top: { yaw: 0, pitch: 89.9 },
  right: { yaw: -90, pitch: 0 },
};

/** The orbit the viewer opens with: Iso, zoom 1, no pan. */
export function initialOrbit(): Orbit {
  return orbitTo(VIEW_TARGETS.iso.yaw, VIEW_TARGETS.iso.pitch);
}

/** An orbit at `yaw` / `pitch` degrees, zoom 1, no pan (where a standard view or Fit ends). */
export function orbitTo(yawDeg: number, pitchDeg: number, zoom = 1): Orbit {
  return { yaw: yawDeg * DEG, pitch: pitchDeg * DEG, zoom, panX: 0, panY: 0 };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Unit vector from the target towards the camera: `(sin yaw · cos pitch, sin pitch, cos yaw · cos pitch)`. */
export function viewDirection(yaw: number, pitch: number): [number, number, number] {
  const cp = Math.cos(pitch);
  return [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp];
}

/**
 * Yaw and pitch in degrees (not rounded) of a direction from the target towards the camera; the
 * inverse of `viewDirection`. Yaw is in (-180, 180]; pass `nearYaw` (degrees) to get the turn
 * closest to it instead (the prototype does not wrap yaw).
 */
export function anglesOf(dir: readonly [number, number, number], nearYaw?: number): { yaw: number; pitch: number } {
  const [x, y, z] = dir;
  const len = Math.hypot(x, y, z) || 1;
  const pitch = Math.asin(clamp(y / len, -1, 1)) / DEG;
  let yaw = Math.atan2(x, z) / DEG;
  if (nearYaw !== undefined && Number.isFinite(nearYaw)) yaw += 360 * Math.round((nearYaw - yaw) / 360);
  return { yaw, pitch };
}

/** Rounded degrees for the test hook and the axes readout. `-0` reads as 0. */
export function roundedAngles(a: { yaw: number; pitch: number }): { yaw: number; pitch: number } {
  return { yaw: Math.round(a.yaw) || 0, pitch: Math.round(a.pitch) || 0 };
}

/** Orbit by a drag of `dx`, `dy` CSS pixels (right turns yaw up, down tilts pitch up, as in the prototype). */
export function dragOrbit(o: Orbit, dx: number, dy: number): Orbit {
  return { ...o, yaw: o.yaw + dx * DRAG_SPEED, pitch: clamp(o.pitch + dy * DRAG_SPEED, -PITCH_LIMIT, PITCH_LIMIT) };
}

/** Pan by `dx`, `dy` CSS pixels. */
export function dragPan(o: Orbit, dx: number, dy: number): Orbit {
  return { ...o, panX: o.panX + dx, panY: o.panY + dy };
}

/** Zoom by `factor`, kept within `ZOOM_MIN` … `ZOOM_MAX`. */
export function zoomBy(o: Orbit, factor: number): Orbit {
  return { ...o, zoom: clamp(o.zoom * factor, ZOOM_MIN, ZOOM_MAX) };
}

/** One wheel notch: in (deltaY < 0) zooms in by 10 %, out by 10 %. */
export function wheelZoom(o: Orbit, deltaY: number): Orbit {
  return zoomBy(o, deltaY < 0 ? 1.1 : 0.9);
}

/** Modifier keys of a key press. */
export interface KeyModifiers {
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/**
 * The keyboard: arrows orbit (`orbits: true`), + / = and - zoom; null for any other key, and for
 * any key with Ctrl, Cmd or Alt held (browser and system shortcuts such as Ctrl + / - zoom pass through).
 */
export function keyOrbit(o: Orbit, key: string, mods: KeyModifiers = {}): { orbit: Orbit; orbits: boolean } | null {
  if (mods.ctrlKey || mods.metaKey || mods.altKey) return null;
  switch (key) {
    case "ArrowLeft":
      return { orbit: { ...o, yaw: o.yaw - KEY_STEP }, orbits: true };
    case "ArrowRight":
      return { orbit: { ...o, yaw: o.yaw + KEY_STEP }, orbits: true };
    case "ArrowUp":
      return { orbit: { ...o, pitch: Math.min(PITCH_LIMIT, o.pitch + KEY_STEP) }, orbits: true };
    case "ArrowDown":
      return { orbit: { ...o, pitch: Math.max(-PITCH_LIMIT, o.pitch - KEY_STEP) }, orbits: true };
    case "+":
    case "=":
      return { orbit: zoomBy(o, 1.1), orbits: false };
    case "-":
      return { orbit: zoomBy(o, 0.9), orbits: false };
    default:
      return null;
  }
}

/** CSS pixels per model unit. */
export function viewScale(width: number, height: number, radius: number, zoom: number): number {
  return (Math.min(width, height) / (Math.max(radius, 1e-9) * 1.95)) * zoom;
}

/**
 * The orthographic camera's frustum (model units, relative to the model's centre on the view
 * axis) that puts the centre at `(width / 2 + panX, height / 2 + panY + CENTRE_DROP)` pixels.
 */
export function frustum(width: number, height: number, radius: number, o: Orbit) {
  const s = viewScale(width, height, radius, o.zoom);
  const ox = width / 2 + o.panX;
  const oy = height / 2 + o.panY + CENTRE_DROP;
  return { left: -ox / s, right: (width - ox) / s, top: oy / s, bottom: (oy - height) / s, scale: s };
}

/** Ease-out cubic, the prototype's camera easing. */
export function easeOut(k: number): number {
  const t = clamp(k, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

/** The orbit `e` (0 … 1, eased) of the way from `from` to `to`. Yaw is not wrapped, as in the prototype. */
export function blendOrbit(from: Orbit, to: Orbit, e: number): Orbit {
  const mix = (a: number, b: number) => a + (b - a) * e;
  return {
    yaw: mix(from.yaw, to.yaw),
    pitch: mix(from.pitch, to.pitch),
    zoom: mix(from.zoom, to.zoom),
    panX: mix(from.panX, to.panX),
    panY: mix(from.panY, to.panY),
  };
}
