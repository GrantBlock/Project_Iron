import { OrthographicCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  anglesOf,
  blendOrbit,
  DEG,
  dragOrbit,
  dragPan,
  easeOut,
  frustum,
  initialOrbit,
  keyOrbit,
  orbitTo,
  PITCH_LIMIT,
  roundedAngles,
  VIEW_TARGETS,
  viewDirection,
  wheelZoom,
  ZOOM_MAX,
  ZOOM_MIN,
  type Orbit,
} from "./camera";
import { aimCamera } from "./engine";

/** The prototype's projection (P08 index.html, proj() and draw()): model point -> CSS pixels. */
function prototypeProject(v: [number, number, number], ctr: [number, number, number], rad: number, o: Orbit, W: number, H: number) {
  const cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), cp = Math.cos(o.pitch), sp = Math.sin(o.pitch);
  const s = (Math.min(W, H) / (rad * 1.95)) * o.zoom;
  const x = v[0] - ctr[0], y = v[1] - ctr[1], z = v[2] - ctr[2];
  const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
  const y2 = y * cp - z1 * sp;
  return [W / 2 + o.panX + x1 * s, H / 2 + o.panY + 8 - y2 * s];
}

/** The same point through the viewer's Three.js camera. */
function threeProject(v: [number, number, number], ctr: [number, number, number], rad: number, o: Orbit, W: number, H: number) {
  const camera = new OrthographicCamera();
  aimCamera(camera, o, new Vector3(...ctr), rad, rad * 2, W, H);
  const p = new Vector3(...v).project(camera);
  return [((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H];
}

describe("camera angles", () => {
  it("standard views report the prototype's angles once rounded", () => {
    const report = (view: keyof typeof VIEW_TARGETS) => {
      const t = VIEW_TARGETS[view];
      const o = orbitTo(t.yaw, t.pitch);
      return roundedAngles(anglesOf(viewDirection(o.yaw, o.pitch)));
    };
    expect(report("iso")).toEqual({ yaw: -35, pitch: 24 });
    expect(report("front")).toEqual({ yaw: 0, pitch: 0 });
    expect(report("top")).toEqual({ yaw: 0, pitch: 90 });
    expect(report("right")).toEqual({ yaw: -90, pitch: 0 });
  });

  it("Front looks along -z from +z, Top from above, Right from -x", () => {
    const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
    close(viewDirection(0, 0), [0, 0, 1]);
    close(viewDirection(0, 90 * DEG), [0, 1, 0]);
    close(viewDirection(-90 * DEG, 0), [-1, 0, 0]);
  });

  it("anglesOf inverts viewDirection and keeps the turn nearest the orbit's yaw", () => {
    const a = anglesOf(viewDirection(-35 * DEG, 24 * DEG));
    expect(a.yaw).toBeCloseTo(-35, 9);
    expect(a.pitch).toBeCloseTo(24, 9);
    expect(anglesOf(viewDirection(400 * DEG, 10 * DEG), 400).yaw).toBeCloseTo(400, 9);
    expect(anglesOf(viewDirection(400 * DEG, 10 * DEG)).yaw).toBeCloseTo(40, 9);
    expect(roundedAngles({ yaw: -0.2, pitch: 0.4 })).toEqual({ yaw: 0, pitch: 0 });
    expect(Object.is(roundedAngles({ yaw: -0.2, pitch: 0 }).yaw, 0)).toBe(true);
  });

  it("the Three.js camera's angles are the orbit's", () => {
    const camera = new OrthographicCamera();
    for (const [yaw, pitch] of [[-35, 24], [0, 0], [0, 89.9], [-90, 0], [130, -40], [-200, 60]]) {
      aimCamera(camera, orbitTo(yaw, pitch), new Vector3(10, 20, 30), 100, 200, 800, 600);
      const d = camera.getWorldDirection(new Vector3()).negate();
      const a = anglesOf([d.x, d.y, d.z], yaw);
      expect(a.yaw).toBeCloseTo(yaw, 6);
      expect(a.pitch).toBeCloseTo(pitch, 6);
    }
  });
});

describe("projection", () => {
  const ctr: [number, number, number] = [262, 442, 90];
  const rad = 1610;
  const points: [number, number, number][] = [[-1200, 0, -400], [1725, 885, 580], [0, 700, 0], [-900, 300, 500], [262, 442, 90]];

  it("draws every point where the prototype does (orbit, zoom and pan)", () => {
    const orbits: Orbit[] = [
      initialOrbit(),
      orbitTo(0, 0),
      orbitTo(0, 89.9),
      orbitTo(-90, 0),
      { yaw: 0.7, pitch: -0.3, zoom: 2.5, panX: 40, panY: -25 },
    ];
    for (const o of orbits) {
      for (const [W, H] of [[705, 680], [398, 448]]) {
        for (const p of points) {
          const [ex, ey] = prototypeProject(p, ctr, rad, o, W, H);
          const [ax, ay] = threeProject(p, ctr, rad, o, W, H);
          expect(ax).toBeCloseTo(ex, 3);
          expect(ay).toBeCloseTo(ey, 3);
        }
      }
    }
  });

  it("puts the model's centre 8 px below the view's centre, panned", () => {
    const f = frustum(800, 600, 100, { ...initialOrbit(), panX: 10, panY: 5 });
    expect(f.scale).toBeCloseTo(600 / 195, 9);
    expect(-f.left * f.scale).toBeCloseTo(410, 6);
    expect(f.top * f.scale).toBeCloseTo(313, 6);
    expect((f.right - f.left) * f.scale).toBeCloseTo(800, 6);
    expect((f.top - f.bottom) * f.scale).toBeCloseTo(600, 6);
  });
});

describe("controls", () => {
  it("dragging turns yaw and pitch 0.008 rad per pixel, pitch held within ±1.55", () => {
    const o = dragOrbit(initialOrbit(), 100, 10);
    expect(o.yaw).toBeCloseTo(-35 * DEG + 0.8, 9);
    expect(o.pitch).toBeCloseTo(24 * DEG + 0.08, 9);
    expect(dragOrbit(initialOrbit(), 0, 10_000).pitch).toBe(PITCH_LIMIT);
    expect(dragOrbit(initialOrbit(), 0, -10_000).pitch).toBe(-PITCH_LIMIT);
    expect(dragPan(initialOrbit(), 5, -3)).toMatchObject({ panX: 5, panY: -3 });
  });

  it("arrow keys orbit, + and - zoom, other keys are ignored", () => {
    const o = initialOrbit();
    expect(keyOrbit(o, "ArrowRight")).toMatchObject({ orbits: true, orbit: { yaw: o.yaw + 0.08 } });
    expect(keyOrbit(o, "ArrowLeft")?.orbit.yaw).toBeCloseTo(o.yaw - 0.08, 9);
    expect(keyOrbit(o, "ArrowUp")?.orbit.pitch).toBeCloseTo(o.pitch + 0.08, 9);
    expect(keyOrbit({ ...o, pitch: 1.54 }, "ArrowUp")?.orbit.pitch).toBe(PITCH_LIMIT);
    expect(keyOrbit(o, "ArrowDown")?.orbit.pitch).toBeCloseTo(o.pitch - 0.08, 9);
    expect(keyOrbit(o, "+")).toMatchObject({ orbits: false, orbit: { zoom: 1.1 } });
    expect(keyOrbit(o, "=")?.orbit.zoom).toBeCloseTo(1.1, 9);
    expect(keyOrbit(o, "-")?.orbit.zoom).toBeCloseTo(0.9, 9);
    expect(keyOrbit(o, "a")).toBeNull();
  });

  it("leaves keys with Ctrl, Cmd or Alt to the browser (Ctrl + / -, Alt + arrows)", () => {
    const o = initialOrbit();
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-"]) {
      expect(keyOrbit(o, key, { ctrlKey: true })).toBeNull();
      expect(keyOrbit(o, key, { metaKey: true })).toBeNull();
      expect(keyOrbit(o, key, { altKey: true })).toBeNull();
      expect(keyOrbit(o, key, { ctrlKey: false, metaKey: false, altKey: false })).not.toBeNull();
    }
  });

  it("the wheel zooms 10 % a notch within 0.4 … 5 and never turns the camera", () => {
    const o = initialOrbit();
    expect(wheelZoom(o, -100)).toEqual({ ...o, zoom: 1.1 });
    expect(wheelZoom(o, 100)).toEqual({ ...o, zoom: 0.9 });
    let z = o;
    for (let i = 0; i < 100; i++) z = wheelZoom(z, -1);
    expect(z.zoom).toBe(ZOOM_MAX);
    for (let i = 0; i < 100; i++) z = wheelZoom(z, 1);
    expect(z.zoom).toBe(ZOOM_MIN);
  });

  it("animations ease out from one orbit to the next, pan back to zero", () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(0.5)).toBeCloseTo(0.875, 9);
    const from = { yaw: 1, pitch: 0.5, zoom: 3, panX: 20, panY: -10 };
    const to = orbitTo(0, 0);
    expect(blendOrbit(from, to, 0)).toEqual(from);
    expect(blendOrbit(from, to, 1)).toEqual(to);
    expect(blendOrbit(from, to, 0.5)).toEqual({ yaw: 0.5, pitch: 0.25, zoom: 2, panX: 10, panY: -5 });
  });
});
