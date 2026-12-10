/**
 * Chat edits on a viewer model (D07): each edited part's group is scaled about its own centre,
 * then moved and turned; then the whole model is scaled about the centre of its base. Vectors in
 * the edits are `[L, W, H]` (x, depth z, height y); moves are mm, turned into model units with
 * `unitsPerMm` (1 for the frame built in mm, 0.001 for a GLB in metres).
 */
import { Box3, Euler, Matrix4, Quaternion, Vector3, type Object3D } from "three";
import type { ModelEdits, SizeMm } from "../design";
import { gridFor, type ViewerModel } from "./model";

/** `[L, W, H]` -> three's (x, y, z). */
const axes = (v: SizeMm | undefined, fallback: number): Vector3 => (v ? new Vector3(v[0], v[2], v[1]) : new Vector3(fallback, fallback, fallback));

/** Sets `o`'s transform to `m` times its current one. */
function premultiply(o: Object3D, m: Matrix4): void {
  o.updateMatrix();
  const next = new Matrix4().multiplyMatrices(m, o.matrix);
  next.decompose(o.position, o.quaternion, o.scale);
  o.updateMatrixWorld(true);
}

/** Scale `s` and turn `q` about `centre`, then move by `move`. */
function about(centre: Vector3, s: Vector3, q: Quaternion, move: Vector3): Matrix4 {
  return new Matrix4()
    .makeTranslation(centre.x + move.x, centre.y + move.y, centre.z + move.z)
    .multiply(new Matrix4().makeRotationFromQuaternion(q))
    .multiply(new Matrix4().makeScale(s.x, s.y, s.z))
    .multiply(new Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z));
}

/** True when `edits` change nothing. */
export function noEdits(edits: ModelEdits | undefined): boolean {
  return !edits || (!edits.scale && Object.keys(edits.parts ?? {}).length === 0);
}

/** `model` with `edits` applied in place (bounds and grid recomputed); unchanged without edits. */
export function applyModelEdits(model: ViewerModel, edits: ModelEdits | undefined, unitsPerMm: number): ViewerModel {
  if (noEdits(edits)) return model;
  model.root.updateMatrixWorld(true);
  for (const [name, e] of Object.entries(edits!.parts ?? {})) {
    const group = model.parts.get(name);
    if (!group) continue;
    const centre = new Box3().setFromObject(group).getCenter(new Vector3());
    const r = e.rotationDeg;
    const turn = new Quaternion().setFromEuler(r ? new Euler((r[0] * Math.PI) / 180, (r[2] * Math.PI) / 180, (r[1] * Math.PI) / 180) : new Euler());
    premultiply(group, about(centre, axes(e.scale, 1), turn, axes(e.offsetMm, 0).multiplyScalar(unitsPerMm)));
  }
  if (edits!.scale) {
    const box = new Box3().setFromObject(model.root);
    const base = box.getCenter(new Vector3()).setY(box.min.y);
    premultiply(model.root, about(base, axes(edits!.scale, 1), new Quaternion(), new Vector3()));
  }
  model.root.updateMatrixWorld(true);
  model.bounds = new Box3().setFromObject(model.root);
  model.grid = gridFor(model.bounds);
  return model;
}
