/**
 * Exporting a version's model (D08): the model the viewer draws (the sample frame or a GLB, with
 * the chat edits on top) as a GLB, for Save and Download, or as a binary STL, for Download.
 *
 * The export is built fresh from the viewer model: one node per part, named with the part's name,
 * holding its bodies "<Part_name>_1", "<Part_name>_2", ... (so `partLabel` reads them back as the
 * same part), each body's world transform baked into its vertices, no edge lines. GLB is in metres
 * (glTF's unit), STL in millimetres (A: STL has no unit; mm is the usual one). The GLB's scene
 * carries the version's details in `extras.designer`, so a saved version loads back with its note,
 * part sizes and materials (`savedVersion`).
 */
import { BufferGeometry, Matrix4, Mesh, MeshStandardMaterial, Group, Scene, type Material } from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import type { DesignVersion, VersionModel } from "../design";
import { applyModelEdits } from "../viewer/edits";
import { buildFrameModel, disposeModel, loadGlbModel, type ViewerModel } from "../viewer/model";

export type ExportFormat = "glb" | "stl";

/** The viewer model of `model` (edits applied) and how many of its units make a metre. */
export async function versionViewerModel(model: VersionModel): Promise<{ viewer: ViewerModel; unitsPerMetre: number }> {
  if (model.kind === "frame") return { viewer: applyModelEdits(buildFrameModel(model), model.edits, 1), unitsPerMetre: 1000 };
  return { viewer: applyModelEdits(await loadGlbModel(model.glb), model.edits, 0.001), unitsPerMetre: 1 };
}

/** "Roller bed" -> "Roller_bed": a body's node name base that `partLabel` reads back as the part. */
const bodyBase = (part: string) => part.trim().replace(/\s+/g, "_") || "Part";

/**
 * A scene of `viewer`'s parts (except `hidden`), its bodies' world transforms baked in and scaled
 * by `scale`. Every body of a part gets the part's material, named after it (`materials`).
 */
export function exportScene(viewer: ViewerModel, options: { hidden?: readonly string[]; scale: number; materials?: Record<string, string> }): Scene {
  const scene = new Scene();
  const hidden = new Set(options.hidden ?? []);
  const materials = new Map<string, Material>();
  const material = (name: string) => {
    let m = materials.get(name);
    if (!m) materials.set(name, (m = new MeshStandardMaterial({ name })));
    return m;
  };
  viewer.root.updateMatrixWorld(true);
  const scale = new Matrix4().makeScale(options.scale, options.scale, options.scale);
  for (const { name } of viewer.partList) {
    const group = viewer.parts.get(name);
    if (!group || hidden.has(name)) continue;
    const part = new Group();
    part.name = name;
    const base = bodyBase(name);
    let n = 0;
    group.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const source = o.geometry as BufferGeometry;
      const position = source.getAttribute("position");
      if (!position) return;
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", position.clone());
      const normal = source.getAttribute("normal");
      if (normal) geometry.setAttribute("normal", normal.clone());
      if (source.index) geometry.setIndex(source.index.clone());
      const world = new Matrix4().multiplyMatrices(scale, o.matrixWorld);
      geometry.applyMatrix4(world);
      // A mirroring transform turns the triangles inside out: wind them back.
      if (world.determinant() < 0) flipWinding(geometry);
      if (!normal) geometry.computeVertexNormals();
      const body = new Mesh(geometry, material(options.materials?.[name] ?? name));
      body.name = `${base}_${++n}`;
      part.add(body);
    });
    if (n > 0) scene.add(part);
  }
  return scene;
}

function flipWinding(g: BufferGeometry): void {
  if (g.index) {
    const a = g.index.array;
    for (let i = 0; i + 2 < a.length; i += 3) [a[i + 1], a[i + 2]] = [a[i + 2], a[i + 1]];
    g.index.needsUpdate = true;
    return;
  }
  for (const attr of Object.values(g.attributes)) {
    const w = attr.itemSize;
    const a = attr.array;
    for (let t = 0; t + 2 < attr.count; t += 3) {
      for (let k = 0; k < w; k++) [a[(t + 1) * w + k], a[(t + 2) * w + k]] = [a[(t + 2) * w + k], a[(t + 1) * w + k]];
    }
    attr.needsUpdate = true;
  }
}

/** Frees an export scene's geometries and materials. */
function disposeScene(scene: Scene): void {
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    (o.material as Material).dispose();
  });
}

/** Version details stored in a saved GLB's scene extras (`extras.designer`). */
export interface SavedVersionDetails {
  format: 1;
  design: string;
  name: string;
  note: string;
  parts: DesignVersion["parts"];
  size: DesignVersion["size"];
  hidden?: string[];
  mesh?: { taskId: string };
}

export function versionDetails(designName: string, version: DesignVersion): SavedVersionDetails {
  return {
    format: 1,
    design: designName,
    name: version.name,
    note: version.note,
    parts: version.parts.map((p) => ({ ...p })),
    size: version.size,
    ...(version.hidden?.length ? { hidden: [...version.hidden] } : {}),
    ...(version.mesh ? { mesh: { ...version.mesh } } : {}),
  };
}

export interface ExportOptions {
  /** Parts left out (Download leaves out the parts hidden in the view; Save keeps every part). */
  hidden?: readonly string[];
  /** The design's name, stored with the version in the GLB. */
  designName?: string;
}

/** `version`'s model as GLB bytes (metres), with its details in the scene's extras. */
export async function exportGlb(version: DesignVersion, options: ExportOptions = {}): Promise<Uint8Array> {
  if (!version.model) throw new Error(`${version.name} has no model to export`);
  const { viewer, unitsPerMetre } = await versionViewerModel(version.model);
  const materials = Object.fromEntries(version.parts.map((p) => [p.name, p.material]));
  const scene = exportScene(viewer, { hidden: options.hidden, scale: 1 / unitsPerMetre, materials });
  disposeModel(viewer);
  try {
    if (scene.children.length === 0) throw new Error("Every part is hidden: nothing to export");
    scene.userData.designer = versionDetails(options.designName ?? "", version);
    const out = await new GLTFExporter().parseAsync(scene, { binary: true });
    if (!(out instanceof ArrayBuffer)) throw new Error("The GLB exporter returned no binary");
    return new Uint8Array(out);
  } finally {
    disposeScene(scene);
  }
}

/** `version`'s model as a binary STL (millimetres): 80-byte header, triangle count, 50 bytes each. */
export async function exportStl(version: DesignVersion, options: ExportOptions = {}): Promise<Uint8Array> {
  if (!version.model) throw new Error(`${version.name} has no model to export`);
  const { viewer, unitsPerMetre } = await versionViewerModel(version.model);
  const scene = exportScene(viewer, { hidden: options.hidden, scale: 1000 / unitsPerMetre });
  disposeModel(viewer);
  try {
    if (scene.children.length === 0) throw new Error("Every part is hidden: nothing to export");
    scene.updateMatrixWorld(true);
    const view = new STLExporter().parse(scene, { binary: true }) as DataView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  } finally {
    disposeScene(scene);
  }
}

export const EXPORT_TYPES: Record<ExportFormat, string> = { glb: "model/gltf-binary", stl: "model/stl" };

/**
 * A safe file name for a download: "Palletizer frame", "Alternative A", "glb" ->
 * "palletizer-frame-alternative-a.glb". Letters and digits (any script) are kept, everything else
 * becomes one "-", at most 100 characters before the extension; "model" when nothing is left.
 */
export function downloadFileName(designName: string, versionName: string, format: ExportFormat): string {
  const slug = `${designName} ${versionName}`
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100)
    .replace(/-+$/, "");
  return `${slug || "model"}.${format}`;
}

/** Hands `bytes` to the browser as a file download (a Blob and an object URL, revoked after). */
export function downloadBytes(bytes: Uint8Array, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    // The download has started from the click; give the browser a moment before the URL goes.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
