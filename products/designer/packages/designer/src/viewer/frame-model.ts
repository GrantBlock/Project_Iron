/**
 * The sample palletizer frame as solid bodies, built in code exactly as the P08 prototype draws
 * its `?project=frame` model (millimetres; x length, y up, z depth): boxes, and prisms for the
 * rollers (10 sides) and the drive motor (14 sides). Pure data: `model.ts` turns it into meshes.
 */

export type Vec3 = [number, number, number];

/** What changes between the sample versions. */
export interface FrameParams {
  /** Length along x, mm (Original 2,400). */
  length: number;
  /** Width (depth, z), mm (Original 800). */
  width: number;
  /** Number of rollers (Original 14). */
  rollers: number;
}

/** One body: corners and polygon faces (indices into `vertices`). */
export interface FrameBody {
  part: string;
  vertices: Vec3[];
  faces: number[][];
}

/** The parts in model order (the prototype's). */
export const FRAME_PARTS = ["Frame", "Roller bed", "Guard rails", "Gearbox", "Drive motor", "Control box"] as const;

function box(part: string, cx: number, cy: number, cz: number, w: number, h: number, d: number): FrameBody {
  const x = w / 2;
  const y = h / 2;
  const z = d / 2;
  const corners: Vec3[] = [
    [-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z],
    [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z],
  ];
  return {
    part,
    vertices: corners.map(([a, b, c]) => [a + cx, b + cy, c + cz]),
    faces: [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [3, 2, 6, 7], [0, 3, 7, 4], [1, 2, 6, 5]],
  };
}

/** A prism of `n` sides and radius `r` along `axis`, centred on (cx, cy, cz); the prototype's corner order. */
function prism(part: string, axis: "x" | "z", cx: number, cy: number, cz: number, len: number, r: number, n: number): FrameBody {
  const vertices: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a) * r;
    const s = Math.sin(a) * r;
    vertices.push(axis === "x" ? [cx - len / 2, cy + c, cz + s] : [cx + c, cy + s, cz - len / 2]);
  }
  for (let i = 0; i < n; i++) {
    const q = vertices[i];
    vertices.push(axis === "x" ? [cx + len / 2, q[1], q[2]] : [q[0], q[1], cz + len / 2]);
  }
  const faces: number[][] = [];
  for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  faces.push(Array.from({ length: n }, (_, i) => i), Array.from({ length: n }, (_, i) => n + i));
  return { part, vertices, faces };
}

/** Every body of the frame with `p`, in the prototype's order. */
export function frameBodies(p: FrameParams): FrameBody[] {
  const L = p.length;
  const hw = p.width / 2;
  const e = L / 2 - 60;
  const sides = [-(hw - 40), hw - 40];
  const bodies: FrameBody[] = [];
  // Frame: four legs, two side rails, four cross members.
  for (const x of [-e, e]) for (const z of sides) bodies.push(box("Frame", x, 350, z, 60, 700, 60));
  for (const z of sides) bodies.push(box("Frame", 0, 660, z, L, 80, 60));
  for (const x of [-e, -e / 3, e / 3, e]) bodies.push(box("Frame", x, 610, 0, 60, 60, p.width - 80));
  // Roller bed: evenly spaced rollers across the width.
  for (let k = 0; k < p.rollers; k++) {
    const x = -(L / 2 - 150) + (p.rollers > 1 ? (k * (L - 300)) / (p.rollers - 1) : 0);
    bodies.push(prism("Roller bed", "z", x, 708, 0, p.width - 100, 28, 10));
  }
  // Guard rails: a rail and three posts on each side.
  for (const z of [-(hw - 10), hw - 10]) {
    bodies.push(box("Guard rails", 0, 830, z, L, 110, 20));
    for (const x of [-(L / 2 - 100), 0, L / 2 - 100]) bodies.push(box("Guard rails", x, 760, z, 30, 80, 30));
  }
  bodies.push(box("Gearbox", L / 2 + 85, 560, 0, 230, 250, 250));
  bodies.push(prism("Drive motor", "x", L / 2 + 360, 560, 0, 330, 105, 14));
  bodies.push(box("Control box", -L / 2 + 300, 300, hw + 100, 300, 420, 160));
  return bodies;
}

/** Bounding box `{ min, max }` of `bodies` (all of them, or one part's). */
export function bodiesBounds(bodies: readonly FrameBody[], part?: string): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of bodies) {
    if (part !== undefined && b.part !== part) continue;
    for (const v of b.vertices) {
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], v[i]);
        max[i] = Math.max(max[i], v[i]);
      }
    }
  }
  return { min, max };
}

/** The prototype's ground grid under the frame (mm): x -2,200 … 2,600, z -1,200 … 1,200, every 200. */
export const FRAME_GRID = { x0: -2200, x1: 2600, z0: -1200, z1: 1200, step: 200 } as const;
