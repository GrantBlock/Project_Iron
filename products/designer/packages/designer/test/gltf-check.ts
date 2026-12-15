// Test helper: checks a GLB beyond its container. Every accessor must fit its buffer view, every
// buffer view its buffer, POSITION min/max must match the data, indices must point at vertices,
// and each triangle must face the way its normals say. Returns the parsed file.
import { parseGlb, type GltfJson, type ParsedGlb } from "../src/mesh/glb";

const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const BYTES: Record<number, number> = { 5126: 4, 5123: 2, 5125: 4 };

function fail(message: string): never {
  throw new Error(`Invalid glTF: ${message}`);
}

function read(json: GltfJson, bin: Uint8Array, index: number): number[] {
  const accessor = json.accessors?.[index] ?? fail(`no accessor ${index}`);
  const view = json.bufferViews?.[accessor.bufferView ?? -1] ?? fail(`accessor ${index} has no buffer view`);
  const width = SIZES[accessor.type] ?? fail(`accessor ${index} type ${accessor.type}`);
  const bytes = BYTES[accessor.componentType] ?? fail(`accessor ${index} component ${accessor.componentType}`);
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const length = accessor.count * width * bytes;
  if (start % bytes !== 0) fail(`accessor ${index} is not aligned`);
  if ((accessor.byteOffset ?? 0) + length > view.byteLength) fail(`accessor ${index} overruns its view`);
  if ((view.byteOffset ?? 0) + view.byteLength > bin.byteLength) fail(`view of accessor ${index} overruns the buffer`);
  const data = new DataView(bin.buffer, bin.byteOffset + start, length);
  return Array.from({ length: accessor.count * width }, (_, i) =>
    accessor.componentType === 5126 ? data.getFloat32(i * 4, true) : accessor.componentType === 5123 ? data.getUint16(i * 2, true) : data.getUint32(i * 4, true),
  );
}

export function checkGltf(bytes: Uint8Array): ParsedGlb {
  const parsed = parseGlb(bytes);
  const { json, bin } = parsed;
  if (!bin) fail("no BIN chunk");
  if (json.buffers?.length !== 1 || json.buffers[0].byteLength > bin.byteLength) fail("buffer does not match the BIN chunk");
  const scene = json.scenes?.[json.scene ?? 0] ?? fail("no scene");
  for (const n of scene.nodes ?? []) if (!json.nodes?.[n]) fail(`scene node ${n} missing`);
  for (const node of json.nodes ?? []) {
    const mesh = json.meshes?.[node.mesh ?? -1] ?? fail(`node ${node.name} has no mesh`);
    for (const primitive of mesh.primitives) {
      if (primitive.material !== undefined && !json.materials?.[primitive.material]) fail("missing material");
      const accessor = json.accessors?.[primitive.attributes.POSITION] ?? fail("no POSITION");
      const positions = read(json, bin, primitive.attributes.POSITION);
      const normals = read(json, bin, primitive.attributes.NORMAL);
      const indices = read(json, bin, primitive.indices ?? fail("no indices"));
      for (let axis = 0; axis < 3; axis++) {
        const values = positions.filter((_, i) => i % 3 === axis);
        if (Math.min(...values) !== accessor.min?.[axis] || Math.max(...values) !== accessor.max?.[axis]) fail(`POSITION min/max of ${node.name}`);
      }
      if (indices.length % 3 !== 0) fail("index count is not a multiple of 3");
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
        if (Math.max(a, b, c) >= accessor.count) fail("index out of range");
        const p = (i: number) => positions.slice(i * 3, i * 3 + 3);
        const [pa, pb, pc] = [p(a), p(b), p(c)];
        const u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
        const v = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
        const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const n = normals.slice(a * 3, a * 3 + 3);
        if (cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] <= 0) fail(`triangle ${t / 3} of ${node.name} faces inward`);
      }
    }
  }
  return parsed;
}
