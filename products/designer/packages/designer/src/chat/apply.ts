// Applies a chat result to a design (pure functions, tested without React). The model edits
// (transform, set_material, set_visibility) of one reply make ONE new version from the version the
// request started from: "Alternative C", "D", ... at the end of the strip. Mesh operations are
// returned as jobs to start; ask_user questions go into the reply message.
import { formatMm, formatSize, nextAlternativeName, type Design, type DesignPart, type DesignVersion, type ModelEdits, type SizeMm } from "../design";
import { MAX_PROMPT_LENGTH } from "../mesh/errors";
import { CHAT_LIMITS, type ChatDesignContext, type ChatHistoryMessage, type ChatOperation, type ChatRequest, type ChatResult } from "./types";

/** A mesh job a reply asks for. `sourceTaskId` set: refine that task's mesh; else generate. */
export interface MeshJobRequest {
  kind: "generate" | "refine";
  prompt: string;
  /** Version the job starts from (refine), or null (generate). */
  fromVersionId: string | null;
  /** Mesh task of `fromVersionId`, when it has one. */
  sourceTaskId: string | null;
}

export interface AppliedReply {
  design: Design;
  /** The version the edits made, if any. */
  version: DesignVersion | null;
  /** The assistant message text: the reply, the new version's name, questions and notes. */
  message: string;
  /** Mesh jobs to start, in order. */
  jobs: MeshJobRequest[];
}

const AXES = ["long", "wide", "tall"] as const;

const round = (n: number) => Math.round(n);
const roundSize = (v: readonly number[]): SizeMm => [round(v[0]), round(v[1]), round(v[2])];

/** `name` matched to a part of `parts` (exact, then case-insensitive). */
export function findPart(parts: readonly DesignPart[], name: string): DesignPart | undefined {
  const lower = name.trim().toLowerCase();
  return parts.find((p) => p.name === name) ?? parts.find((p) => p.name.toLowerCase() === lower);
}

/** `name` matched to a version (exact, then case-insensitive). */
export function findVersion(versions: readonly DesignVersion[], name: string): DesignVersion | undefined {
  const lower = name.trim().toLowerCase();
  return versions.find((v) => v.name === name) ?? versions.find((v) => v.name.toLowerCase() === lower);
}

/** An id not used by any version of `design`. */
export function nextVersionId(design: Design): string {
  const used = new Set(design.versions.map((v) => v.id));
  let n = design.versions.length + 1;
  while (used.has(`v${n}`)) n += 1;
  return `v${n}`;
}

/** A short note for the version strip, from the first edit that changed something. */
function noteFor(edits: readonly ChatOperation[], from: DesignVersion, to: DesignVersion): string {
  for (const op of edits) {
    if (op.type === "ask_user" || op.type === "generate_mesh" || op.type === "refine_mesh") continue;
    // The part's own name (the edit may spell it in another case); skip edits of unknown parts.
    const part = op.part === undefined ? undefined : findPart(from.parts, op.part)?.name;
    if (op.part !== undefined && part === undefined) continue;
    if (op.type === "transform" && op.scale_xyz_mm) {
      const axis = [0, 1, 2].find((i) => to.size[i] !== from.size[i]);
      if (axis !== undefined) return `${formatMm(to.size[axis])} mm ${AXES[axis]}`;
      if (part) return `${part} resized`;
    }
    if (op.type === "transform" && part && (op.translate_mm || op.rotate_deg)) return `${part} ${op.translate_mm ? "moved" : "turned"}`;
    if (op.type === "set_material") return part ? `${part} in ${op.material.toLowerCase()}` : `In ${op.material.toLowerCase()}`;
    if (op.type === "set_visibility") return `${part} ${op.shown ? "shown" : "hidden"}`;
  }
  return `From ${from.name}`;
}

/**
 * Applies the model edits to a copy of `from`. Returns the new version's content and a note per
 * edit that could not be applied (unknown part). Sizes: `scale_xyz_mm` is the new `[L, W, H]` in
 * mm; on the whole model every part is scaled by the same factors (a mesh scales as a whole, A).
 */
function applyEdits(
  from: DesignVersion,
  edits: readonly ChatOperation[],
): { parts: DesignPart[]; size: SizeMm; hidden: string[]; notes: string[]; changed: number; modelEdits: ModelEdits } {
  let parts = from.parts.map((p) => ({ ...p }));
  // What the viewer draws on top of the version's model (cumulative over versions).
  const prev = from.model?.edits;
  const modelEdits: ModelEdits = { ...(prev?.scale ? { scale: prev.scale } : {}), parts: { ...(prev?.parts ?? {}) } };
  const partEdit = (name: string) => (modelEdits.parts![name] = { ...(modelEdits.parts![name] ?? {}) });
  let size: SizeMm = from.size;
  const hidden = new Set(from.hidden ?? []);
  const notes: string[] = [];
  let changed = 0;
  const lookup = (name: string) => {
    const p = findPart(parts, name);
    if (!p) notes.push(`There is no part named "${name}" in ${from.name}.`);
    return p;
  };

  for (const op of edits) {
    if (op.type === "transform") {
      if (op.part === undefined) {
        const target = op.scale_xyz_mm!;
        const f = [0, 1, 2].map((i) => (size[i] > 0 ? target[i] / size[i] : 1));
        // (A) Part moves stay in the model's own mm: the viewer scales them with the model.
        parts = parts.map((p) => ({ ...p, size: roundSize(p.size.map((s, i) => s * f[i])) }));
        modelEdits.scale = factors(modelEdits.scale, f);
        size = roundSize(target);
        changed += 1;
        continue;
      }
      const p = lookup(op.part);
      if (!p) continue;
      if (op.scale_xyz_mm) {
        const next = roundSize(op.scale_xyz_mm);
        // (A) Without part positions, the overall box grows to hold a part that outgrows it.
        size = roundSize(size.map((s, i) => Math.max(s, next[i])));
        const e = partEdit(p.name);
        e.scale = factors(e.scale, next.map((n, i) => (p.size[i] > 0 ? n / p.size[i] : 1)));
        p.size = next;
      }
      if (op.translate_mm) p.offsetMm = partEdit(p.name).offsetMm = roundSize((p.offsetMm ?? [0, 0, 0]).map((s, i) => s + op.translate_mm![i]));
      if (op.rotate_deg) p.rotationDeg = partEdit(p.name).rotationDeg = roundSize((p.rotationDeg ?? [0, 0, 0]).map((s, i) => normalizeDeg(s + op.rotate_deg![i])));
      changed += 1;
    } else if (op.type === "set_material") {
      if (op.part === undefined) {
        parts = parts.map((p) => ({ ...p, material: op.material }));
        changed += 1;
        continue;
      }
      const p = lookup(op.part);
      if (!p) continue;
      p.material = op.material;
      changed += 1;
    } else if (op.type === "set_visibility") {
      const p = lookup(op.part);
      if (!p) continue;
      if (op.shown) hidden.delete(p.name);
      else hidden.add(p.name);
      changed += 1;
    }
  }
  if (Object.keys(modelEdits.parts!).length === 0) delete modelEdits.parts;
  return { parts, size, hidden: parts.filter((p) => hidden.has(p.name)).map((p) => p.name), notes, changed, modelEdits };
}

/** `prev` (or 1, 1, 1) times `f`, per axis, rounded to 6 decimals. */
function factors(prev: SizeMm | undefined, f: readonly number[]): SizeMm {
  const p = prev ?? [1, 1, 1];
  const r = (n: number) => Math.round(n * 1e6) / 1e6;
  return [r(p[0] * f[0]), r(p[1] * f[1]), r(p[2] * f[2])];
}

function normalizeDeg(d: number): number {
  const r = ((d % 360) + 360) % 360;
  return round(r > 180 ? r - 360 : r);
}

const isEdit = (op: ChatOperation) => op.type === "transform" || op.type === "set_material" || op.type === "set_visibility";

/**
 * Applies `result` to `design`, starting from version `fromId`. Model edits make one new version
 * (none when nothing could be applied). The message is the reply, then "Saved as Alternative C."
 * when a version was made, then any questions and notes.
 */
export function applyChatResult(design: Design, fromId: string, result: ChatResult): AppliedReply {
  const from = design.versions.find((v) => v.id === fromId) ?? design.versions[0];
  const lines: string[] = [];
  if (result.reply.trim()) lines.push(result.reply.trim());
  let next = design;
  let version: DesignVersion | null = null;

  const edits = result.operations.filter(isEdit);
  if (from && edits.length) {
    const { parts, size, hidden, notes, changed, modelEdits } = applyEdits(from, edits);
    if (changed > 0) {
      const name = nextAlternativeName(design.versions.length);
      version = { id: nextVersionId(design), name, note: "", parts, size, ...(hidden.length ? { hidden } : {}) };
      version.note = noteFor(edits, from, version);
      if (from.mesh) version.mesh = { ...from.mesh };
      // The same model, drawn with the edits: sizes and moves reach the viewer; hidden parts are
      // hidden when the version is opened. (A) The viewer's flat look shows no materials.
      if (from.model) version.model = { ...from.model, edits: modelEdits };
      next = { ...design, versions: [...design.versions, version] };
      lines.push(`Saved as ${name}, from ${from.name}: ${formatSize(size)}.`);
    }
    lines.push(...notes);
  }

  const jobs: MeshJobRequest[] = [];
  for (const op of result.operations) {
    if (op.type === "generate_mesh") {
      jobs.push({ kind: "generate", prompt: op.prompt, fromVersionId: null, sourceTaskId: null });
    } else if (op.type === "refine_mesh") {
      const source = findVersion(design.versions, op.version);
      if (!source) {
        lines.push(`There is no version named "${op.version}".`);
        continue;
      }
      // (A) A version without a mesh task (the sample design) is made again from text instead.
      const taskId = source.mesh?.taskId ?? null;
      const prompt = taskId ? op.prompt : clip(`${design.name}, ${op.prompt}`, MAX_PROMPT_LENGTH);
      jobs.push({ kind: taskId ? "refine" : "generate", prompt, fromVersionId: source.id, sourceTaskId: taskId });
    } else if (op.type === "ask_user") {
      lines.push(op.question);
    }
  }
  if (jobs.length) lines.push(jobs.length === 1 ? "Making the mesh now; it is added as a new version when it is ready." : `Making ${jobs.length} meshes now; each is added as a new version when it is ready.`);
  return { design: next, version, message: lines.join("\n\n") || "Done.", jobs };
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max);
}

/** The chat's view of `version` with `hidden` parts and the selection (sent with each message). */
export function chatContext(design: Design, version: DesignVersion, selected: string | null, hidden: readonly string[]): ChatDesignContext {
  const name = (s: string) => clip(s, CHAT_LIMITS.name);
  return {
    name: name(design.name),
    version: name(version.name),
    versions: design.versions.slice(-CHAT_LIMITS.versions).map((v) => ({ name: name(v.name), note: clip(v.note, CHAT_LIMITS.note) })),
    parts: version.parts.slice(0, CHAT_LIMITS.parts).map((p) => ({
      name: name(p.name),
      bodies: p.bodies,
      size: roundSize(p.size),
      material: name(p.material),
      shown: !hidden.includes(p.name) && !(version.hidden ?? []).includes(p.name),
    })),
    size: roundSize(version.size),
    selected: selected ? name(selected) : null,
  };
}

/** Largest request body the browser sends (the route reads at most 16 KB). */
export const MAX_CHAT_REQUEST_BYTES = 15 * 1024;

/**
 * Largest design context sent (A: 8 KB, about 50 parts), so a big generated mesh cannot push the
 * request over the route's 16 KB cap: the message (at most 2,000 characters) and some history
 * always fit beside it.
 */
export const MAX_CHAT_DESIGN_BYTES = 8 * 1024;

const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

/**
 * `design` cut to `maxBytes` of JSON: older versions dropped first (the current one kept), then
 * parts from the end of the list (the selected one kept).
 */
export function fitDesignContext(design: ChatDesignContext, maxBytes = MAX_CHAT_DESIGN_BYTES): ChatDesignContext {
  if (jsonBytes(design) <= maxBytes) return design;
  let versions = design.versions;
  let parts = design.parts;
  const fits = () => jsonBytes({ ...design, versions, parts }) <= maxBytes;
  while (!fits() && versions.length > 1) {
    const drop = versions.findIndex((v) => v.name !== design.version);
    if (drop < 0) break;
    versions = versions.filter((_, i) => i !== drop);
  }
  while (!fits() && parts.length > 1) {
    let drop = parts.length - 1;
    if (parts[drop].name === design.selected) drop -= 1;
    parts = parts.filter((_, i) => i !== drop);
  }
  return { ...design, versions, parts };
}

/**
 * The request for `text`: the design context cut to `MAX_CHAT_DESIGN_BYTES`, and the newest
 * history that fits in `maxBytes` of JSON (older messages are dropped first, long ones cut).
 */
export function buildChatRequest(context: ChatDesignContext, thread: readonly ChatHistoryMessage[], text: string, maxBytes = MAX_CHAT_REQUEST_BYTES): ChatRequest {
  const design = fitDesignContext(context, Math.min(MAX_CHAT_DESIGN_BYTES, maxBytes));
  let history = thread
    .filter((m) => m.text.trim() !== "")
    .slice(-CHAT_LIMITS.history)
    .map((m) => ({ role: m.role, text: clip(m.text.trim(), CHAT_LIMITS.historyText) }));
  const size = (h: ChatHistoryMessage[]) => jsonBytes({ design, history: h, text });
  while (history.length && size(history) > maxBytes) history = history.slice(1);
  return { design, history, text: text.trim() };
}
