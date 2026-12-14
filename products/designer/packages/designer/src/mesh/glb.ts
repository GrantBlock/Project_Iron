// A minimal GLB (binary glTF 2.0) writer and reader, with no dependencies. The writer builds a
// scene of boxes: one node per box, each with its own mesh (POSITION, NORMAL, uint16 indices)
// and a named material. The reader checks the container (header, JSON chunk, BIN chunk) and
// returns the parsed JSON and the binary buffer. Safe in the browser and on the server.
// Spec: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#binary-gltf-layout

const MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"
const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;

type Vec3 = [number, number, number];

/** One box of the scene, in metres (glTF units), Y up. */
export interface GlbBox {
  /** Node and mesh name, e.g. "frame_1" (the viewer groups "frame_1", "frame_2" as "Frame"). */
  name: string;
  /** Centre of the box. */
  center: Vec3;
  /** Size along X, Y and Z. */
  size: Vec3;
  /** Name of a material in `GlbScene.materials`. */
  material: string;
}

export interface GlbMaterial {
  /** Material name, e.g. "matte_gray". */
  name: string;
  /** Linear RGBA, each 0 to 1. */
  color: [number, number, number, number];
  metallic: number;
  roughness: number;
}

export interface GlbScene {
  boxes: GlbBox[];
  materials: GlbMaterial[];
  /** `asset.generator`. */
  generator: string;
  /** `asset.extras`, e.g. `{ sample: true }`. */
  extras?: Record<string, unknown>;
}

/** The parts of a GLB the reader returns. `json` is the glTF document as parsed. */
export interface ParsedGlb {
  json: GltfJson;
  bin: Uint8Array | null;
}

/** The subset of the glTF JSON this module writes and reads. */
export interface GltfJson {
  asset: { version: string; generator?: string; extras?: Record<string, unknown> };
  scene?: number;
  scenes?: { nodes?: number[]; extras?: Record<string, unknown> }[];
  nodes?: { name?: string; mesh?: number; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[] }[];
  meshes?: { name?: string; primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  materials?: { name?: string; pbrMetallicRoughness?: Record<string, unknown> }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; min?: number[]; max?: number[] }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }[];
  buffers?: { byteLength: number; uri?: string }[];
}

export class GlbError extends Error {
  override readonly name = "GlbError";
}

// Each face: outward normal axis and sign, and the two in-face axes (u, v) with u × v = normal,
// so corners (-u,-v), (+u,-v), (+u,+v), (-u,+v) run counter-clockwise seen from outside.
const FACES: { axis: number; sign: number; u: number; v: number }[] = [
  { axis: 0, sign: 1, u: 1, v: 2 },
  { axis: 0, sign: -1, u: 2, v: 1 },
  { axis: 1, sign: 1, u: 2, v: 0 },
  { axis: 1, sign: -1, u: 0, v: 2 },
  { axis: 2, sign: 1, u: 0, v: 1 },
  { axis: 2, sign: -1, u: 1, v: 0 },
];
const CORNERS: [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/** 24 vertices (4 per face, so each face has its own normal) and 36 indices of a box at the origin. */
function boxGeometry(size: Vec3): { positions: Float32Array; normals: Float32Array; indices: Uint16Array } {
  const half = size.map((s) => s / 2);
  const positions = new Float32Array(24 * 3);
  const normals = new Float32Array(24 * 3);
  const indices = new Uint16Array(36);
  FACES.forEach((face, f) => {
    CORNERS.forEach(([cu, cv], c) => {
      const i = (f * 4 + c) * 3;
      const p: Vec3 = [0, 0, 0];
      p[face.axis] = face.sign * half[face.axis];
      p[face.u] = cu * half[face.u];
      p[face.v] = cv * half[face.v];
      positions.set(p, i);
      normals[i + face.axis] = face.sign;
    });
    indices.set([0, 1, 2, 0, 2, 3].map((k) => f * 4 + k), f * 6);
  });
  return { positions, normals, indices };
}

const pad4 = (n: number) => (n + 3) & ~3;

/** Builds a GLB 2.0 file from boxes. */
export function boxesToGlb(scene: GlbScene): Uint8Array {
  const materialIndex = new Map(scene.materials.map((m, i) => [m.name, i]));
  const views: Uint8Array[] = [];
  const json: GltfJson & Required<Pick<GltfJson, "nodes" | "meshes" | "accessors" | "bufferViews">> = {
    asset: { version: "2.0", generator: scene.generator, ...(scene.extras ? { extras: scene.extras } : {}) },
    scene: 0,
    scenes: [{ nodes: scene.boxes.map((_, i) => i) }],
    nodes: [],
    meshes: [],
    materials: scene.materials.map((m) => ({
      name: m.name,
      pbrMetallicRoughness: { baseColorFactor: m.color, metallicFactor: m.metallic, roughnessFactor: m.roughness },
    })),
    accessors: [],
    bufferViews: [],
    buffers: [],
  };
  let offset = 0;
  const addView = (bytes: Uint8Array, target: number): number => {
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target });
    views.push(bytes);
    offset += pad4(bytes.byteLength);
    return json.bufferViews.length - 1;
  };

  scene.boxes.forEach((box, b) => {
    const material = materialIndex.get(box.material);
    if (material === undefined) throw new GlbError(`Unknown material ${box.material}`);
    const { positions, normals, indices } = boxGeometry(box.size);
    const half = box.size.map((s) => s / 2);
    const position = json.accessors.push({
      bufferView: addView(new Uint8Array(positions.buffer), ARRAY_BUFFER),
      componentType: FLOAT,
      count: 24,
      type: "VEC3",
      min: half.map((h) => Math.fround(-h)),
      max: half.map((h) => Math.fround(h)),
    }) - 1;
    const normal = json.accessors.push({
      bufferView: addView(new Uint8Array(normals.buffer), ARRAY_BUFFER),
      componentType: FLOAT,
      count: 24,
      type: "VEC3",
    }) - 1;
    const index = json.accessors.push({
      bufferView: addView(new Uint8Array(indices.buffer), ELEMENT_ARRAY_BUFFER),
      componentType: UNSIGNED_SHORT,
      count: 36,
      type: "SCALAR",
    }) - 1;
    json.meshes.push({ name: box.name, primitives: [{ attributes: { POSITION: position, NORMAL: normal }, indices: index, material }] });
    json.nodes.push({ name: box.name, mesh: b, translation: [...box.center] });
  });

  const bin = new Uint8Array(offset);
  let at = 0;
  for (const view of views) {
    bin.set(view, at);
    at += pad4(view.byteLength);
  }
  json.buffers = [{ byteLength: bin.byteLength }];
  return encodeGlb(json, bin);
}

/** Packs a glTF document and its binary buffer into a GLB 2.0 container. */
export function encodeGlb(json: GltfJson, bin: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = pad4(text.byteLength);
  const binLength = pad4(bin.byteLength);
  const total = 12 + 8 + jsonLength + (bin.byteLength > 0 ? 8 + binLength : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, CHUNK_JSON, true);
  out.set(text, 20);
  out.fill(0x20, 20 + text.byteLength, 20 + jsonLength); // JSON pads with spaces
  if (bin.byteLength > 0) {
    const binStart = 20 + jsonLength;
    view.setUint32(binStart, binLength, true);
    view.setUint32(binStart + 4, CHUNK_BIN, true);
    out.set(bin, binStart + 8); // BIN pads with zeros (already zero)
  }
  return out;
}

/** True when `bytes` starts with the GLB magic "glTF". */
export function hasGlbMagic(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 4 && new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true) === MAGIC;
}

/** Reads a GLB 2.0 container; throws a `GlbError` when its header or chunks are malformed. */
export function parseGlb(bytes: Uint8Array): ParsedGlb {
  if (bytes.byteLength < 20 || !hasGlbMagic(bytes)) throw new GlbError("Not a GLB file");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== 2) throw new GlbError("Not glTF 2.0");
  if (view.getUint32(8, true) !== bytes.byteLength) throw new GlbError("GLB length does not match the file");
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== CHUNK_JSON) throw new GlbError("First chunk is not JSON");
  if (jsonLength % 4 !== 0 || 20 + jsonLength > bytes.byteLength) throw new GlbError("Bad JSON chunk length");
  let json: GltfJson;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as GltfJson;
  } catch {
    throw new GlbError("JSON chunk is not valid JSON");
  }
  if (json?.asset?.version !== "2.0") throw new GlbError("asset.version is not 2.0");
  let bin: Uint8Array | null = null;
  const binStart = 20 + jsonLength;
  if (binStart < bytes.byteLength) {
    if (binStart + 8 > bytes.byteLength) throw new GlbError("Truncated BIN chunk");
    const binLength = view.getUint32(binStart, true);
    if (view.getUint32(binStart + 4, true) !== CHUNK_BIN) throw new GlbError("Second chunk is not BIN");
    if (binLength % 4 !== 0 || binStart + 8 + binLength > bytes.byteLength) throw new GlbError("Bad BIN chunk length");
    bin = bytes.subarray(binStart + 8, binStart + 8 + binLength);
  }
  return { json, bin };
}
