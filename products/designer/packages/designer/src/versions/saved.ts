/**
 * Saved versions back from the host (D08): a `LoadedModel` (the host's version and its GLB) as a
 * version of the strip, and the saved versions merged into the design. Safe in the browser.
 */
import { partsFromGlb } from "../chat/glb-parts";
import type { Design, DesignPart, DesignVersion, SizeMm } from "../design";
import type { LoadedModel, ModelVersion } from "../host";
import { isMeshTaskId } from "../mesh/errors";
import { parseGlb } from "../mesh/glb";

/** Id of a saved version in the strip: "saved-" and the host's version id. */
export const savedId = (hostVersionId: string) => `saved-${hostVersionId}`;

const MAX_TEXT = 200;
/** Most parts in a saved version's details (and hidden names). */
export const MAX_PARTS = 1000;
/** Largest size along any axis, in mm (A: 100 m). */
export const MAX_SIZE_MM = 100_000;
/** Most bodies in one part. */
export const MAX_BODIES = 100_000;
/** Longest version name in the strip (the local store's label limit). */
export const MAX_LABEL = 80;

const text = (v: unknown): v is string => typeof v === "string" && v.length <= MAX_TEXT;
const size = (v: unknown): v is SizeMm =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= MAX_SIZE_MM);

function part(v: unknown): DesignPart | null {
  if (!v || typeof v !== "object") return null;
  const p = v as Record<string, unknown>;
  if (!text(p.name) || !p.name || !text(p.material) || !size(p.size)) return null;
  if (typeof p.bodies !== "number" || !Number.isInteger(p.bodies) || p.bodies < 0 || p.bodies > MAX_BODIES) return null;
  return { name: p.name, bodies: p.bodies, size: [p.size[0], p.size[1], p.size[2]], material: p.material };
}

export interface VersionDetails {
  note: string;
  parts: DesignPart[];
  size: SizeMm;
  hidden?: string[];
  mesh?: { taskId: string };
}

/**
 * The version details a saved GLB carries (`exportGlb`), checked; null when absent or malformed
 * (unknown format, a bad or duplicate part, a size over 100 m, too many parts or bodies). Hidden
 * names are kept only when they name a part.
 */
export function readVersionDetails(glb: Uint8Array): VersionDetails | null {
  const d = parseGlb(glb).json.scenes?.[0]?.extras?.designer as Record<string, unknown> | undefined;
  if (!d || typeof d !== "object" || d.format !== 1 || !text(d.note) || !size(d.size)) return null;
  if (!Array.isArray(d.parts) || d.parts.length === 0 || d.parts.length > MAX_PARTS) return null;
  const parts = d.parts.map(part);
  if (parts.some((p) => p === null)) return null;
  const names = new Set(parts.map((p) => p!.name));
  if (names.size !== parts.length) return null;
  const hidden =
    Array.isArray(d.hidden) && d.hidden.length <= MAX_PARTS
      ? [...new Set(d.hidden.filter((n): n is string => typeof n === "string" && names.has(n)))]
      : [];
  const task = (d.mesh as { taskId?: unknown } | undefined)?.taskId;
  return {
    note: d.note,
    parts: parts as DesignPart[],
    size: [d.size[0], d.size[1], d.size[2]],
    ...(hidden.length ? { hidden } : {}),
    ...(typeof task === "string" && isMeshTaskId(task) ? { mesh: { taskId: task } } : {}),
  };
}

/** True when `a` and `b` list the same part names, in order, with the same body counts. */
const sameParts = (a: readonly DesignPart[], b: readonly DesignPart[]) =>
  a.length === b.length && a.every((p, i) => p.name === b[i].name && p.bodies === b[i].bodies);

/**
 * The name a saved version shows: the host's label, trimmed, at most 80 characters ("…" when
 * cut); "Saved <id>" when the label is missing or blank.
 */
export function versionLabel(v: Pick<ModelVersion, "id" | "label">): string {
  const label = typeof v.label === "string" ? v.label.replace(/\s+/g, " ").trim() : "";
  if (!label) return `Saved ${String(v.id).slice(0, 64)}`;
  return label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL - 1).trimEnd()}…` : label;
}

/** "Saved 10 Dec 2026", or "Saved" when the date does not read. */
function savedNote(v: ModelVersion): string {
  const date = new Date(v.createdAt);
  return Number.isNaN(date.getTime()) ? "Saved" : `Saved ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
}

/**
 * A saved version as a version of the strip: named with the host's label (`versionLabel`), its
 * details from the GLB (`readVersionDetails`) when they list the same parts and body counts as
 * the file's nodes (`partsFromGlb`), else the file's parts and sizes with the note "Saved <date>".
 * Throws a GlbError when the bytes are not a GLB with meshes.
 */
export function savedVersion(loaded: LoadedModel): DesignVersion {
  const { version, glb } = loaded;
  const fromFile = partsFromGlb(glb);
  const stored = readVersionDetails(glb);
  const details: VersionDetails = stored && sameParts(stored.parts, fromFile.parts) ? stored : { ...fromFile, note: savedNote(version) };
  return {
    id: savedId(version.id),
    name: versionLabel(version),
    ...details,
    model: { kind: "glb", glb },
    saved: { id: version.id, createdAt: version.createdAt },
  };
}

/** The host's versions to show: one per label, the latest save of each, in order of first save. */
export function latestPerLabel(versions: readonly ModelVersion[]): ModelVersion[] {
  const byLabel = new Map<string, ModelVersion>();
  // A Map keeps a key at its first insertion's place; a later save of the label replaces the value.
  for (const v of versions) byLabel.set(versionLabel(v), v);
  return [...byLabel.values()];
}

/**
 * `design` with the saved versions in the strip: a saved version takes the place of the version
 * with its name (the sample's Original, or a version made in chat), the others go at the end.
 * Returns the design and, for each replaced version, its old id -> the saved version's id.
 */
export function mergeSaved(design: Design, saved: readonly DesignVersion[]): { design: Design; replaced: Map<string, string> } {
  const versions = [...design.versions];
  const replaced = new Map<string, string>();
  for (const v of saved) {
    const at = versions.findIndex((x) => x.name === v.name);
    if (at >= 0) {
      replaced.set(versions[at].id, v.id);
      versions[at] = v;
    } else versions.push(v);
  }
  return { design: { ...design, versions }, replaced };
}
