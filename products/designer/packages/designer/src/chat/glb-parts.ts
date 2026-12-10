// The parts of a GLB, for a version made from one (a mesh job's result, a saved version): the
// viewer's rule exactly (viewer/parts.ts). The glTF nodes are mirrored the way GLTFLoader builds
// them (a node with a one-primitive mesh is that mesh; with several, a group of them), the part
// nodes are the scene's top-level nodes or a single wrapper's children (`partNodes`), named with
// `partLabel` ("frame_1" … "frame_10" are the part "Frame" with 10 bodies). A part's bounding box
// is its meshes' POSITION min/max boxes under their full node transforms (A: each box's corners
// are transformed, so a turned body's box is a little larger than the body), in mm with glTF's
// Y up as H. Safe in the browser.
import { Box3, Matrix4, PropertyBinding, Quaternion, Vector3 } from "three";
import type { DesignPart, SizeMm } from "../design";
import { GlbError, parseGlb, type GltfJson } from "../mesh/glb";
import { groupByPart, partLabel, partNodes } from "../viewer/parts";

/** One object of the mirrored tree: what GLTFLoader would make of a node or a primitive. */
interface GlbObject {
  /** The name `nodeName` would read: the node's own name, else the mesh's (sanitized), else "". */
  name: string;
  /** A triangle primitive (a three.js Mesh); lines and points are not bodies. */
  mesh: boolean;
  local: Matrix4;
  world: Matrix4;
  children: GlbObject[];
  /** A mesh's local bounds, when its POSITION accessor has min and max. */
  box?: Box3;
  material?: number;
}

const TRIANGLES = new Set([undefined, 4, 5, 6]);
/** Deepest node nesting followed (a cycle or a pathological file stops here). */
const MAX_DEPTH = 64;
/** Most nodes plus primitives mirrored from one file (A: 100,000). */
export const MAX_OBJECTS = 100_000;

/** "roller_bed_3" -> "Roller bed": the viewer's rule (`partLabel`). Kept for callers of D07. */
export function partNameOf(nodeName: string | undefined): string {
  return partLabel(nodeName ?? "");
}

/** "brushed_aluminum" -> "Brushed aluminum". */
function materialName(name: string | undefined): string {
  const s = (name ?? "").replace(/[_-]+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "Unknown";
}

const object = (name: string, mesh: boolean): GlbObject => ({ name, mesh, local: new Matrix4(), world: new Matrix4(), children: [] });

function localMatrix(node: NonNullable<GltfJson["nodes"]>[number]): Matrix4 {
  if (node.matrix?.length === 16) return new Matrix4().fromArray(node.matrix);
  const t = node.translation?.length === 3 ? node.translation : [0, 0, 0];
  const r = node.rotation?.length === 4 ? node.rotation : [0, 0, 0, 1];
  const s = node.scale?.length === 3 ? node.scale : [1, 1, 1];
  return new Matrix4().compose(new Vector3(t[0], t[1], t[2]), new Quaternion(r[0], r[1], r[2], r[3]), new Vector3(s[0], s[1], s[2]));
}

/**
 * The default scene as GLTFLoader builds it (a group of the scene's root nodes). Each node is
 * built once, under the first parent that lists it (glTF allows one parent per node; a repeat,
 * or a cycle, is skipped), so a file cannot blow up by listing a node many times; and at most
 * `MAX_OBJECTS` nodes and primitives are mirrored (a GlbError past that).
 */
function mirror(json: GltfJson): GlbObject {
  const visited = new Set<number>();
  let budget = MAX_OBJECTS;
  const spend = (n: number) => {
    budget -= n;
    if (budget < 0) throw new GlbError(`The model has more than ${MAX_OBJECTS} nodes and primitives`);
  };
  const build = (index: number, depth: number): GlbObject | null => {
    const def = json.nodes?.[index];
    if (!def || depth > MAX_DEPTH || visited.has(index)) return null;
    visited.add(index);
    spend(1);
    let node: GlbObject | null = null;
    const meshDef = def.mesh === undefined ? undefined : json.meshes?.[def.mesh];
    if (meshDef) {
      const meshName = PropertyBinding.sanitizeNodeName(meshDef.name || `mesh_${def.mesh}`);
      spend(meshDef.primitives?.length ?? 0);
      const prims = (meshDef.primitives ?? []).map((p) => {
        const o = object(meshName, TRIANGLES.has(p.mode));
        const acc = json.accessors?.[p.attributes?.POSITION];
        if (acc?.min?.length === 3 && acc.max?.length === 3) {
          o.box = new Box3(new Vector3(acc.min[0], acc.min[1], acc.min[2]), new Vector3(acc.max[0], acc.max[1], acc.max[2]));
        }
        o.material = p.material;
        return o;
      });
      if (prims.length === 1) node = prims[0];
      else {
        node = object("", false);
        node.children.push(...prims);
      }
    }
    node ??= object("", false);
    if (def.name) node.name = def.name;
    node.local = localMatrix(def);
    for (const child of def.children ?? []) {
      const c = build(child, depth + 1);
      if (c) node.children.push(c);
    }
    return node;
  };
  const root = object("", false);
  const scene = json.scenes?.[json.scene ?? 0];
  for (const index of scene?.nodes ?? []) {
    const n = build(index, 0);
    if (n) root.children.push(n);
  }
  const place = (o: GlbObject, parent: Matrix4) => {
    o.world.multiplyMatrices(parent, o.local);
    for (const c of o.children) place(c, o.world);
  };
  place(root, new Matrix4());
  return root;
}

/** Box3 (metres, Y up) -> `[L, W, H]` in whole mm. */
const sizeMm = (b: Box3): SizeMm => [
  Math.round((b.max.x - b.min.x) * 1000),
  Math.round((b.max.z - b.min.z) * 1000),
  Math.round((b.max.y - b.min.y) * 1000),
];

/** The parts and overall size of a GLB; a GlbError when it has no mesh with bounds. */
export function partsFromGlb(bytes: Uint8Array): { parts: DesignPart[]; size: SizeMm } {
  const { json } = parseGlb(bytes);
  const root = mirror(json);
  const all = new Box3();
  const parts: DesignPart[] = [];
  for (const { name, nodes } of groupByPart(partNodes(root, (n) => n.mesh), (n) => n.name)) {
    let bodies = 0;
    let material: number | undefined;
    const box = new Box3();
    const walk = (o: GlbObject) => {
      if (o.mesh) {
        bodies += 1;
        if (material === undefined) material = o.material;
        if (o.box) box.union(o.box.clone().applyMatrix4(o.world));
      }
      for (const c of o.children) walk(c);
    };
    for (const n of nodes) walk(n);
    // As in the viewer: a part with no bodies is no part; bodies without bounds have no size.
    if (bodies === 0) continue;
    if (!box.isEmpty()) all.union(box);
    const size: SizeMm = box.isEmpty() ? [0, 0, 0] : sizeMm(box);
    parts.push({ name, bodies, size, material: materialName(json.materials?.[material ?? -1]?.name) });
  }
  if (all.isEmpty()) throw new GlbError("The model has no meshes with bounds");
  return { parts, size: sizeMm(all) };
}
