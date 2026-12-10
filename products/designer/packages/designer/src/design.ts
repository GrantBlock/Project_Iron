/**
 * The design the Designer shows: its versions, each version's parts, and the chat thread.
 * Sizes are whole millimetres, `[L, W, H]`: L along x, W the depth, H the height (HOOK.md).
 */

/** `[L, W, H]` in mm. */
export type SizeMm = readonly [number, number, number];

export interface DesignPart {
  /** "Frame", "Roller bed", ... */
  name: string;
  /** Number of bodies (meshes) in the part. */
  bodies: number;
  /** Bounding box of the part. */
  size: SizeMm;
  material: string;
  /** Move from the part's place in the model, `[x, y, z]` in mm (chat `transform`, D07). */
  offsetMm?: SizeMm;
  /** Turn about the part's centre, `[x, y, z]` in degrees (chat `transform`, D07). */
  rotationDeg?: SizeMm;
}

export interface DesignVersion {
  /** Unique within the design. */
  id: string;
  /** "Original", "Alternative A", ... */
  name: string;
  /** Short note under the name in the version strip, e.g. "Vault v1" or "1,000 mm wide". */
  note: string;
  /** Parts in model order. */
  parts: DesignPart[];
  /** Bounding box of the whole model. */
  size: SizeMm;
  /** Parts this version hides (chat `set_visibility`, D07); opening the version hides them. */
  hidden?: string[];
  /** The mesh task whose GLB this version shows, when a mesh job made it (D07). */
  mesh?: { taskId: string };
  /** What the viewer draws; none: an empty view. */
  model?: VersionModel;
  /** The host's saved copy of this version (D08): its id in `listVersions` and when it was saved. */
  saved?: { id: string; createdAt: string };
}

/**
 * A version's 3D model: the sample frame built in code (`kind: "frame"`, the prototype's geometry
 * with these sizes in mm), or a GLB from the host or the mesh provider, its nodes grouped into
 * parts by name ("frame_1" -> "Frame").
 */
export type VersionModel = (
  | { kind: "frame"; length: number; width: number; rollers: number }
  | { kind: "glb"; glb: Uint8Array }
) & {
  /** Chat edits drawn on top of the model (D07); none: the model as built or loaded. */
  edits?: ModelEdits;
};

/**
 * Chat edits as the viewer applies them (D07). Vectors are `[L, W, H]` axes (x, depth, height).
 * Each part is scaled about its own centre, then moved and turned; then the whole model is scaled
 * about the centre of its base.
 */
export interface ModelEdits {
  /** Whole-model scale factors. */
  scale?: SizeMm;
  /** Per part: scale factors, a move in mm and a turn in degrees. */
  parts?: Record<string, { scale?: SizeMm; offsetMm?: SizeMm; rotationDeg?: SizeMm }>;
}

export interface DesignMessage {
  role: "user" | "assistant";
  /** Plain text; always rendered as text, never as HTML. */
  text: string;
  /** A file the message refers to, e.g. "palletizer-frame.step · Vault". */
  reference?: string;
  /** The mesh job this message started (D07): its status is shown under the text. */
  jobId?: string;
}

export interface Design {
  id: string;
  /** "Palletizer frame": the header card's title and the breadcrumb's last step. */
  name: string;
  /** The project the design belongs to, shown above the title on a phone. */
  project: string;
  /** Oldest first: the order of the version strip. */
  versions: DesignVersion[];
  /** The chat thread so far. */
  messages: DesignMessage[];
}

/** Whole millimetres with a thousands comma: 2925 -> "2,925". */
export function formatMm(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** "2,925 × 985 × 885 mm". */
export function formatSize(size: SizeMm): string {
  return `${size.map(formatMm).join(" × ")} mm`;
}

/** "10 bodies", "1 body". */
export function formatBodies(n: number): string {
  return `${n} ${n === 1 ? "body" : "bodies"}`;
}

export const SIZE_LABEL = "Size L × W × H";

/**
 * The Details rows (HOOK.md `details`): with no part selected the version's name, parts, bodies,
 * overall size and units; with a part selected its name, bodies, size and material.
 */
export function detailsFor(version: DesignVersion, selected: string | null): { title: string; rows: Record<string, string> } {
  const part = selected ? version.parts.find((p) => p.name === selected) : undefined;
  if (part) {
    return { title: part.name, rows: { Bodies: String(part.bodies), [SIZE_LABEL]: formatSize(part.size), Material: part.material } };
  }
  const bodies = version.parts.reduce((sum, p) => sum + p.bodies, 0);
  return {
    title: version.name,
    rows: { Parts: String(version.parts.length), Bodies: String(bodies), [SIZE_LABEL]: formatSize(version.size), Units: "Millimeters" },
  };
}

/** Name of the next alternative after `count` versions: 3 -> "Alternative C" (Original is the first). */
export function nextAlternativeName(count: number): string {
  let n = Math.max(1, count);
  let letters = "";
  while (n > 0) {
    n -= 1;
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26);
  }
  return `Alternative ${letters}`;
}

/**
 * The next alternative's name that no version has yet (D08: saved versions loaded back can leave
 * gaps): after Original, A and B "Alternative C"; after Original, A, B and a saved D "Alternative E".
 */
export function freshAlternativeName(versions: readonly { name: string }[]): string {
  const used = new Set(versions.map((v) => v.name));
  let n = versions.length;
  while (used.has(nextAlternativeName(n))) n += 1;
  return nextAlternativeName(n);
}
