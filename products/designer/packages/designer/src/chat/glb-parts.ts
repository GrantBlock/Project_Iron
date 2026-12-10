// The parts of a generated mesh, for the version a mesh job adds: nodes grouped by name the
// prototype's way ("frame_1" … "frame_10" are the part "Frame" with 10 bodies), each part's
// bounding box from its POSITION accessors' min/max plus the node's translation (A: node rotation
// and scale are not applied), in mm with glTF's Y up as H. Safe in the browser.
import type { DesignPart, SizeMm } from "../design";
import { GlbError, parseGlb } from "../mesh/glb";

/** "roller_bed_3" -> "Roller bed"; "" -> "Mesh". */
export function partNameOf(nodeName: string | undefined): string {
  const base = (nodeName ?? "").replace(/[_\s-]*\d+$/, "").replace(/[_-]+/g, " ").trim();
  if (!base) return "Mesh";
  return base.charAt(0).toUpperCase() + base.slice(1).toLowerCase();
}

/** "brushed_aluminum" -> "Brushed aluminum". */
function materialName(name: string | undefined): string {
  const s = (name ?? "").replace(/[_-]+/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "Unknown";
}

type Box = { min: [number, number, number]; max: [number, number, number] };

function grow(box: Box | undefined, min: number[], max: number[]): Box {
  if (!box) return { min: [min[0], min[1], min[2]], max: [max[0], max[1], max[2]] };
  for (let i = 0; i < 3; i++) {
    box.min[i] = Math.min(box.min[i], min[i]);
    box.max[i] = Math.max(box.max[i], max[i]);
  }
  return box;
}

/** glTF metres [x, y, z] (Y up) -> `[L, W, H]` in whole mm. */
const sizeMm = (b: Box): SizeMm => [
  Math.round((b.max[0] - b.min[0]) * 1000),
  Math.round((b.max[2] - b.min[2]) * 1000),
  Math.round((b.max[1] - b.min[1]) * 1000),
];

/** The parts and overall size of a GLB; a GlbError when it has no mesh with bounds. */
export function partsFromGlb(bytes: Uint8Array): { parts: DesignPart[]; size: SizeMm } {
  const { json } = parseGlb(bytes);
  const groups = new Map<string, { bodies: number; box?: Box; material: string }>();
  let all: Box | undefined;
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined) continue;
    const mesh = json.meshes?.[node.mesh];
    if (!mesh) continue;
    const t = node.translation?.length === 3 ? node.translation : [0, 0, 0];
    let box: Box | undefined;
    for (const prim of mesh.primitives ?? []) {
      const acc = json.accessors?.[prim.attributes?.POSITION];
      if (!acc?.min || !acc.max || acc.min.length !== 3 || acc.max.length !== 3) continue;
      box = grow(box, acc.min.map((v, i) => v + t[i]), acc.max.map((v, i) => v + t[i]));
    }
    if (!box) continue;
    const name = partNameOf(node.name ?? mesh.name);
    const material = materialName(json.materials?.[mesh.primitives[0]?.material ?? -1]?.name);
    const group = groups.get(name) ?? { bodies: 0, material };
    group.bodies += 1;
    group.box = grow(group.box, box.min, box.max);
    groups.set(name, group);
    all = grow(all, box.min, box.max);
  }
  if (!all) throw new GlbError("The model has no meshes with bounds");
  const parts = [...groups].map(([name, g]) => ({ name, bodies: g.bodies, size: sizeMm(g.box!), material: g.material }));
  return { parts, size: sizeMm(all) };
}
