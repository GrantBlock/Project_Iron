import { BufferGeometry, Group, Line, LineBasicMaterial, LineSegments, Mesh, Object3D, OrthographicCamera, Points, Vector3, type Material } from "three";
import { describe, expect, it, vi } from "vitest";
import { demoDesign } from "../demo/frame";
import { sampleGlb } from "../mesh/samples";
import { initialOrbit, orbitTo, VIEW_TARGETS } from "./camera";
import { aimCamera, pickPart } from "./engine";
import { bodiesBounds, FRAME_PARTS, frameBodies } from "./frame-model";
import { blockedCalls } from "../../test/no-network";
import { GlbError } from "../mesh/glb";
import { buildFrameModel, disposeModel, EDGES, externalUris, gridFor, loadGlbModel, modelFromScene, niceStep, PART, type ViewerModel } from "./model";
import { countMeshes, groupByPart, partLabel, partNodes } from "./parts";

describe("part names", () => {
  it("reads node names as part names, the prototype's rule", () => {
    expect(partLabel("frame_1")).toBe("Frame");
    expect(partLabel("frame_10")).toBe("Frame");
    expect(partLabel("roller_bed_3")).toBe("Roller bed");
    expect(partLabel("guard_rails")).toBe("Guard rails");
    expect(partLabel("Control box")).toBe("Control box");
    expect(partLabel("motor2")).toBe("Motor2");
    expect(partLabel("Roller_Bed_3")).toBe("Roller Bed");
    expect(partLabel("frame-1")).toBe("Frame");
    expect(partLabel("leg 2")).toBe("Leg");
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

/** A GLB 2.0 container around `json` (and an optional BIN chunk). */
function glbOf(json: object, bin?: Uint8Array): Uint8Array {
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = Math.ceil(enc.length / 4) * 4;
  const binLen = bin ? Math.ceil(bin.length / 4) * 4 : 0;
  const total = 12 + 8 + jsonLen + (bin ? 8 + binLen : 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, total, true);
  v.setUint32(12, jsonLen, true);
  v.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + jsonLen);
  out.set(enc, 20);
  if (bin) {
    v.setUint32(20 + jsonLen, binLen, true);
    v.setUint32(24 + jsonLen, 0x004e4942, true);
    out.set(bin, 28 + jsonLen);
  }
  return out;
}

/** One triangle in buffer 0 (`uri` given: an external or data: buffer), node "bracket_1". */
function triangleGltf(uri: string, extra: object = {}) {
  return {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "bracket_1", mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36, uri }],
    ...extra,
  };
}

/** Node's own fetch (the test setup replaces the global one per test): it decodes data: URIs. */
const realFetch = globalThis.fetch;
const TRIANGLE = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const dataUri = () => `data:application/octet-stream;base64,${Buffer.from(TRIANGLE.buffer).toString("base64")}`;

describe("GLB files never reach the network", () => {
  it("finds every non-data: uri, in buffers, images and extensions", () => {
    expect(
      externalUris({
        buffers: [{ uri: "https://tracker.example.invalid/x.bin" }, { uri: "data:application/octet-stream;base64,AAAA" }],
        images: [{ uri: "texture.png" }, { bufferView: 1 }],
        extensions: { EXT_any: { files: [{ uri: "//cdn.example.invalid/y" }] } },
      }),
    ).toEqual(["https://tracker.example.invalid/x.bin", "texture.png", "//cdn.example.invalid/y"]);
    expect(externalUris({ buffers: [{ uri: " DATA:application/octet-stream;base64,AAAA" }] })).toEqual([]);
  });

  it("rejects a GLB whose buffer is on another host, before any request", async () => {
    await expect(loadGlbModel(glbOf(triangleGltf("https://tracker.example.invalid/x.bin")))).rejects.toBeInstanceOf(GlbError);
    expect(blockedCalls).toEqual([]);
  });

  it("rejects a GLB with an external image or a relative file", async () => {
    const image = triangleGltf(dataUri(), { images: [{ uri: "http://tracker.example.invalid/t.png" }] });
    await expect(loadGlbModel(glbOf(image))).rejects.toThrow(/external files/);
    await expect(loadGlbModel(glbOf(triangleGltf("model.bin")))).rejects.toThrow(/external files/);
    expect(blockedCalls).toEqual([]);
  });

  it("loads a GLB whose buffer is a data: URI (decoded locally, no request to any host)", async () => {
    const asked: string[] = [];
    // The loader reads data: URIs with fetch; in the browser that never leaves the page.
    vi.stubGlobal("fetch", (input: string | Request) => {
      const url = typeof input === "string" ? input : input.url;
      asked.push(url);
      return url.startsWith("data:") ? realFetch(url) : Promise.reject(new TypeError("Network is off in tests"));
    });
    const model = await loadGlbModel(glbOf(triangleGltf(dataUri())));
    expect(model.partList).toEqual([{ name: "Bracket", bodies: 1 }]);
    expect(asked.every((u) => u.startsWith("data:"))).toBe(true);
    disposeModel(model);
  });

  it("rejects bytes that are not a GLB", async () => {
    await expect(loadGlbModel(new Uint8Array([1, 2, 3]))).rejects.toBeInstanceOf(GlbError);
  });
});

describe("non-solid drawables in a loaded scene", () => {
  it("drops lines and points (their GPU data freed) and any part left with no bodies", () => {
    const disposed: string[] = [];
    const track = (name: string, o: { geometry: BufferGeometry; material: Material | Material[] }) => {
      o.geometry.addEventListener("dispose", () => disposed.push(`${name} geometry`));
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.addEventListener("dispose", () => disposed.push(`${name} material`));
    };
    const scene = new Group();
    const body = new Mesh(new BufferGeometry().setFromPoints([new Vector3(), new Vector3(1, 0, 0), new Vector3(0, 1, 0)]));
    body.name = "arm_1";
    const guide = new Line(new BufferGeometry(), new LineBasicMaterial());
    guide.name = "arm_2";
    const cloud = new Points(new BufferGeometry(), new LineBasicMaterial());
    cloud.name = "scan_1";
    track("line", guide);
    track("points", cloud);
    scene.add(body, guide, cloud);
    const model = modelFromScene(scene);
    expect(model.partList).toEqual([{ name: "Arm", bodies: 1 }]);
    expect(disposed.sort()).toEqual(["line geometry", "line material", "points geometry", "points material"]);
    let strays = 0;
    model.root.traverse((o) => {
      if (o instanceof Points || (o instanceof Line && !o.userData[EDGES])) strays++;
    });
    expect(strays).toBe(0);
  });
});
