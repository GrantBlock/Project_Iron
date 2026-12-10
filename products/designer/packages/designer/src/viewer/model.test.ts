import { Group, LineSegments, Mesh, Object3D, OrthographicCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { demoDesign } from "../demo/frame";
import { sampleGlb } from "../mesh/samples";
import { initialOrbit, orbitTo, VIEW_TARGETS } from "./camera";
import { aimCamera, pickPart } from "./engine";
import { bodiesBounds, FRAME_PARTS, frameBodies } from "./frame-model";
import { buildFrameModel, disposeModel, EDGES, gridFor, loadGlbModel, modelFromScene, niceStep, PART, type ViewerModel } from "./model";
import { countMeshes, groupByPart, partLabel, partNodes } from "./parts";

describe("part names", () => {
  it("reads node names as part names, the prototype's rule", () => {
    expect(partLabel("frame_1")).toBe("Frame");
    expect(partLabel("frame_10")).toBe("Frame");
    expect(partLabel("roller_bed_3")).toBe("Roller bed");
    expect(partLabel("guard_rails")).toBe("Guard rails");
    expect(partLabel("Control box")).toBe("Control box");
    expect(partLabel("motor2")).toBe("Motor2");
    expect(partLabel("")).toBe("Part");
    expect(partLabel("  ")).toBe("Part");
  });

  it("groups nodes by part, in order of first appearance", () => {
    const groups = groupByPart(["frame_1", "roller_bed_1", "frame_2", "gearbox", "roller_bed_2"], (n) => n);
    expect(groups).toEqual([
      { name: "Frame", nodes: ["frame_1", "frame_2"] },
      { name: "Roller bed", nodes: ["roller_bed_1", "roller_bed_2"] },
      { name: "Gearbox", nodes: ["gearbox"] },
    ]);
  });

  it("looks through single unnamed wrapper nodes for the part nodes", () => {
    const scene = new Group();
    const wrap = new Group();
    const inner = new Group();
    scene.add(wrap);
    wrap.add(inner);
    const a = new Mesh();
    const b = new Mesh();
    inner.add(a, b);
    expect(partNodes(scene)).toEqual([a, b]);
    const single = new Group();
    const only = new Mesh();
    single.add(only);
    expect(partNodes(single)).toEqual([only]);
  });
});

describe("sample frame", () => {
  const versions = demoDesign().versions;

  it("has the demo design's parts, body counts and sizes in every version", () => {
    for (const v of versions) {
      expect(v.model?.kind).toBe("frame");
      if (v.model?.kind !== "frame") continue;
      const bodies = frameBodies(v.model);
      for (const part of v.parts) {
        expect(bodies.filter((b) => b.part === part.name)).toHaveLength(part.bodies);
        const { min, max } = bodiesBounds(bodies, part.name);
        // L × W × H: x, z (depth), y (height)
        expect([max[0] - min[0], max[2] - min[2], max[1] - min[1]].map(Math.round)).toEqual([...part.size]);
      }
      const all = bodiesBounds(bodies);
      expect([all.max[0] - all.min[0], all.max[2] - all.min[2], all.max[1] - all.min[1]].map(Math.round)).toEqual([...v.size]);
    }
  });

  it("builds one group per part, in model order, each body a mesh with its edges", () => {
    const model = buildFrameModel({ length: 2400, width: 800, rollers: 14 });
    expect([...model.parts.keys()]).toEqual([...FRAME_PARTS]);
    expect(model.partList).toEqual(versions[0].parts.map((p) => ({ name: p.name, bodies: p.bodies })));
    for (const [name, group] of model.parts) {
      expect(group.name).toBe(name);
      group.traverse((o) => {
        if (o instanceof Mesh) {
          expect(o.userData[PART]).toBe(name);
          const edges = o.children.find((c) => c instanceof LineSegments && c.userData[EDGES]);
          expect(edges).toBeTruthy();
        }
      });
    }
    // A box's edges: 12 segments, each shared edge once.
    const leg = model.parts.get("Frame")!.children[0] as Mesh;
    expect((leg.children[0] as LineSegments).geometry.getAttribute("position").count).toBe(24);
    expect(leg.geometry.getAttribute("position").count).toBe(36);
    disposeModel(model);
  });

  it("uses the prototype's ground grid under the frame", () => {
    const model = buildFrameModel({ length: 2400, width: 800, rollers: 14 });
    expect(model.grid).toEqual({ y: 0, x0: -2200, x1: 2600, z0: -1200, z1: 1200, step: 200 });
  });
});

/** The part under (x, y) in a w × h view of `model` at `orbit` (the viewer's camera and picking). */
function partAt(model: ViewerModel, orbit: ReturnType<typeof initialOrbit>, w: number, h: number, x: number, y: number, hidden: string[] = []) {
  const camera = new OrthographicCamera();
  const centre = model.bounds.getCenter(new Vector3());
  const radius = model.bounds.getSize(new Vector3()).length() / 2;
  aimCamera(camera, orbit, centre, radius, radius * 3, w, h);
  return pickPart(model, new Set(hidden), camera, x, y, w, h);
}

describe("picking in the default Iso framing", () => {
  // The view's size on the desktop (1440 × 860) and on a phone (400 × 800), and a few others.
  const sizes: [number, number][] = [[705, 678], [398, 448], [1000, 500], [500, 900]];

  it("the view's centre is on a part and the point 15% down, centred, is empty (reference README)", () => {
    for (const v of demoDesign().versions) {
      if (v.model?.kind !== "frame") continue;
      const model = buildFrameModel(v.model);
      for (const [w, h] of sizes) {
        expect(partAt(model, initialOrbit(), w, h, w / 2, h / 2)).not.toBeNull();
        expect(partAt(model, initialOrbit(), w, h, w / 2, h * 0.15)).toBeNull();
      }
      disposeModel(model);
    }
  });

  it("never picks a hidden part", () => {
    const model = buildFrameModel({ length: 2400, width: 800, rollers: 14 });
    const [w, h] = sizes[0];
    const first = partAt(model, initialOrbit(), w, h, w / 2, h / 2)!;
    expect(partAt(model, initialOrbit(), w, h, w / 2, h / 2, [first])).not.toBe(first);
    expect(partAt(model, initialOrbit(), w, h, w / 2, h / 2, [...FRAME_PARTS])).toBeNull();
  });

  it("from the top, the middle of the frame is the roller bed", () => {
    const model = buildFrameModel({ length: 2400, width: 800, rollers: 14 });
    const t = VIEW_TARGETS.top;
    const centre = model.bounds.getCenter(new Vector3());
    // Find where x = 0 (between rollers is a gap; a roller sits at x = ±11.5 … check a roller's x).
    const roller = model.parts.get("Roller bed")!.children[7] as Mesh;
    roller.geometry.computeBoundingBox();
    const rx = roller.geometry.boundingBox!.getCenter(new Vector3()).x;
    const [w, h] = [800, 600];
    const s = Math.min(w, h) / (model.bounds.getSize(new Vector3()).length() / 2 * 1.95);
    const x = w / 2 + (rx - centre.x) * s;
    expect(partAt(model, orbitTo(t.yaw, t.pitch), w, h, x, h / 2 + 8)).toBe("Roller bed");
  });
});

describe("GLB models", () => {
  it("groups the sample conveyor's nodes into the six parts, with body counts", async () => {
    const model = await loadGlbModel(sampleGlb("conveyor"));
    expect(model.partList).toEqual([
      { name: "Frame", bodies: 10 },
      { name: "Roller bed", bodies: 14 },
      { name: "Guard rails", bodies: 8 },
      { name: "Gearbox", bodies: 1 },
      { name: "Drive motor", bodies: 1 },
      { name: "Control box", bodies: 1 },
    ]);
    for (const [name, group] of model.parts) {
      expect(group.parent).toBe(model.root);
      group.traverse((o) => {
        if (o instanceof Mesh) expect(o.userData[PART]).toBe(name);
      });
    }
    // Sizes are metres in the sample: 2.925 m long overall (as the frame in mm).
    const size = model.bounds.getSize(new Vector3());
    expect(size.x).toBeCloseTo(2.925, 3);
    expect(model.grid.step).toBeGreaterThan(0);
    expect(model.grid.y).toBeCloseTo(0, 6);
    disposeModel(model);
  });

  it("keeps where each node is when regrouping, and picks the parts", async () => {
    const model = await loadGlbModel(sampleGlb("table"));
    expect(model.partList).toEqual([
      { name: "Table top", bodies: 1 },
      { name: "Leg", bodies: 4 },
    ]);
    const top = model.parts.get("Table top")!.children[0];
    expect(top.getWorldPosition(new Vector3()).y).toBeCloseTo(0.73, 6);
    expect(partAt(model, orbitTo(0, 89.9), 600, 600, 300, 308)).toBe("Table top");
    disposeModel(model);
  });

  it("groups any scene by node name (unnamed nodes are 'Part')", () => {
    const scene = new Object3D();
    const named = (name: string) => {
      const m = new Mesh();
      m.name = name;
      return m;
    };
    const holder = new Group();
    holder.name = "arm_2";
    holder.add(named("x"), named("y"));
    scene.add(named("base_1"), holder, named("arm_1"), named(""));
    const model = modelFromScene(scene);
    expect(model.partList).toEqual([
      { name: "Base", bodies: 1 },
      { name: "Arm", bodies: 3 },
      { name: "Part", bodies: 1 },
    ]);
    expect(countMeshes(model.root)).toBe(5);
  });

  it("makes a tidy grid for any size", () => {
    expect([0.07, 1, 3, 13, 420].map(niceStep)).toEqual([0.1, 1, 5, 20, 500]);
    const model = buildFrameModel({ length: 2400, width: 800, rollers: 14 });
    const g = gridFor(model.bounds);
    expect(g.step).toBe(500);
    expect(g.x0).toBeLessThan(model.bounds.min.x);
    expect(g.x1).toBeGreaterThan(model.bounds.max.x);
  });
});
