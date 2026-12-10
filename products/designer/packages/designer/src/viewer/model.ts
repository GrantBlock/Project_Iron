/**
 * What the viewer draws: a model as one group per part (so selecting and hiding work by name),
 * each body a mesh with its edges as a child line set, plus the ground grid under it.
 * Built in code for the sample frame, or loaded from a host's GLB with nodes grouped by name.
 */
import {
  Box3,
  BufferGeometry,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  LineSegments,
  LoadingManager,
  Mesh,
  Texture,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GlbError, parseGlb } from "../mesh/glb";
import { FRAME_GRID, FRAME_PARTS, frameBodies, type FrameBody, type FrameParams } from "./frame-model";
import { countMeshes, groupByPart, nodeName, partNodes } from "./parts";

/** The ground grid: lines every `step` at height `y`, from x0 to x1 and z0 to z1. */
export interface GridSpec {
  y: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  step: number;
}

export interface ViewerModel {
  /** Holds one group per part, in model order. */
  root: Group;
  /** Part name -> its group. */
  parts: Map<string, Group>;
  /** Parts in model order, with their body (mesh) counts. */
  partList: { name: string; bodies: number }[];
  /** Bounding box of every part (hidden ones too, as in the prototype). */
  bounds: Box3;
  grid: GridSpec;
}

/** Marks a mesh's edge lines, so the viewer can find and restyle them. */
export const EDGES = "designerEdges";
/** On every mesh and edge line set: the name of its part. */
export const PART = "designerPart";

/** Edges of a polygon mesh: every polygon's outline, each shared edge once. */
function polygonEdges(body: FrameBody): BufferGeometry {
  const seen = new Set<string>();
  const pos: number[] = [];
  for (const face of body.faces) {
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pos.push(...body.vertices[a], ...body.vertices[b]);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  return g;
}

/** Triangles of a polygon mesh (each face as a fan; the faces are convex). */
function polygonGeometry(body: FrameBody): BufferGeometry {
  const pos: number[] = [];
  for (const face of body.faces) {
    for (let i = 1; i + 1 < face.length; i++) pos.push(...body.vertices[face[0]], ...body.vertices[face[i]], ...body.vertices[face[i + 1]]);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function tag(mesh: Mesh, part: string, edges: BufferGeometry): void {
  mesh.userData[PART] = part;
  const lines = new LineSegments(edges);
  lines.userData[EDGES] = true;
  lines.userData[PART] = part;
  lines.raycast = () => {}; // never picked: clicks select faces
  mesh.add(lines);
}

function finish(root: Group, groups: Group[], grid: (bounds: Box3) => GridSpec): ViewerModel {
  const parts = new Map<string, Group>();
  for (const g of groups) parts.set(g.name, g);
  root.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(root);
  return {
    root,
    parts,
    partList: groups.map((g) => ({ name: g.name, bodies: countMeshes(g) })),
    bounds,
    grid: grid(bounds),
  };
}

/** The sample frame with `p`, as meshes (the prototype's geometry and grid). */
export function buildFrameModel(p: FrameParams): ViewerModel {
  const root = new Group();
  root.name = "Palletizer frame";
  const groups = FRAME_PARTS.map((name) => {
    const g = new Group();
    g.name = name;
    root.add(g);
    return g;
  });
  for (const body of frameBodies(p)) {
    const mesh = new Mesh(polygonGeometry(body));
    tag(mesh, body.part, polygonEdges(body));
    groups[FRAME_PARTS.indexOf(body.part as (typeof FRAME_PARTS)[number])].add(mesh);
  }
  return finish(root, groups, (b) => ({ y: b.min.y, ...FRAME_GRID }));
}

/** 1, 2 or 5 times a power of ten, at least `v`. */
export function niceStep(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** A grid for any model: about 14 cells across its larger plan side, reaching a third of it beyond. */
export function gridFor(bounds: Box3): GridSpec {
  const size = bounds.getSize(new Vector3());
  const span = Math.max(size.x, size.z, 1e-6);
  const step = niceStep(span / 14);
  const pad = span / 3;
  const down = (v: number) => Math.floor(v / step) * step;
  const up = (v: number) => Math.ceil(v / step) * step;
  return {
    y: bounds.min.y,
    x0: down(bounds.min.x - pad),
    x1: up(bounds.max.x + pad),
    z0: down(bounds.min.z - pad),
    z1: up(bounds.max.z + pad),
    step,
  };
}

/** Edges of a loaded mesh: creases sharper than this (degrees). */
const EDGE_ANGLE = 30;

/**
 * A loaded scene as a viewer model: its part nodes (`partNodes`) grouped into one group per
 * part name, keeping where each node is. The scene's own materials are disposed: the viewer draws
 * every model in its own flat style.
 */
export function modelFromScene(scene: Object3D): ViewerModel {
  scene.updateMatrixWorld(true);
  const root = new Group();
  root.name = scene.name;
  const groups = groupByPart(partNodes(scene), nodeName).map(({ name, nodes }) => {
    const g = new Group();
    g.name = name;
    root.add(g);
    for (const node of nodes) g.attach(node); // keeps the node's world transform
    return g;
  });
  for (const g of groups) {
    const meshes: Mesh[] = [];
    const others: Object3D[] = [];
    g.traverse((o) => {
      if (o instanceof Mesh) meshes.push(o);
      else if ("geometry" in o || "material" in o) others.push(o); // lines, line loops, points, sprites
    });
    // The viewer draws solid bodies only: other drawables are dropped, their GPU data freed.
    for (const o of others) {
      const drawable = o as Object3D & { geometry?: BufferGeometry; material?: Material | Material[] };
      drawable.geometry?.dispose();
      disposeMaterials(drawable.material);
      o.removeFromParent();
    }
    for (const mesh of meshes) {
      disposeMaterials(mesh.material as Material | Material[]);
      const ok = mesh.geometry?.getAttribute("position");
      tag(mesh, g.name, ok ? new EdgesGeometry(mesh.geometry, EDGE_ANGLE) : new BufferGeometry());
    }
  }
  // A part left with no bodies (it held only lines or points) is no part.
  const kept = groups.filter((g) => {
    if (countMeshes(g) > 0) return true;
    g.removeFromParent();
    return false;
  });
  return finish(root, kept, gridFor);
}

/**
 * Every `uri` in a glTF document that is not a `data:` URI (buffers, images, or any extension's).
 * A model must be self-contained: the viewer never fetches from a host a file names.
 */
export function externalUris(json: unknown): string[] {
  const found: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 64 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) walk(item, depth + 1);
      return;
    }
    for (const [k, item] of Object.entries(v)) {
      if (k === "uri" && (typeof item !== "string" || !item.trim().toLowerCase().startsWith("data:"))) found.push(String(item));
      else walk(item, depth + 1);
    }
  };
  walk(json, 0);
  return found;
}

/** Refuses every URL the loader asks for except data: and blob: (embedded data), as a second guard. */
const localOnly = new LoadingManager();
localOnly.setURLModifier((url) => (/^(data|blob):/i.test(url.trim()) ? url : "data:application/octet-stream,"));

/**
 * Parses a GLB (binary glTF) and groups its nodes into parts. Rejects (before parsing) a GLB that
 * points at any external file: buffers and images must be inside the GLB or `data:` URIs.
 */
export async function loadGlbModel(glb: ArrayBuffer | Uint8Array): Promise<ViewerModel> {
  const view = glb instanceof Uint8Array ? glb : new Uint8Array(glb);
  const { json } = parseGlb(view);
  const external = externalUris(json);
  if (external.length) throw new GlbError(`The model refers to external files (${external.length}); only self-contained GLBs are shown`);
  const bytes = view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
  const gltf = await new GLTFLoader(localOnly).parseAsync(bytes, "");
  return modelFromScene(gltf.scene);
}

function disposeMaterials(material: Material | Material[] | undefined): void {
  for (const m of Array.isArray(material) ? material : material ? [material] : []) {
    for (const value of Object.values(m)) if (value instanceof Texture) value.dispose();
    m.dispose();
  }
}

/** Frees a model's geometries (meshes and edges). Materials are the viewer's own and shared. */
export function disposeModel(model: ViewerModel): void {
  model.root.traverse((o) => {
    if (o instanceof Mesh || o instanceof LineSegments) o.geometry.dispose();
  });
  model.root.removeFromParent();
}
