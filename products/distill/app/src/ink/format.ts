// SPDX-License-Identifier: AGPL-3.0-only
// T12: the pure helpers of an ink drawing (test/T12-CONTRACT.md "Names used by Vitest"): names and paths of an ink file and the
// Obsidian Excalidraw plugin's `.excalidraw.md` layout, read (plain `json` or lz-string `compressed-json`) and written. No Excalidraw code here.
import { compressToBase64 } from "lz-string";
import { decompressBase64Bounded } from "./lzBounded";
import { newId } from "../model/ids";

export const INK_SUFFIX = ".excalidraw.md";

// Review r1 must-fix 1: a hostile drawing is refused before it can hang the page. (A) [placeholder] values for Grant (ISSUES 81); the tests need them written as
// plain number expressions (digits, `_` and `*`).
/** The largest drawing file read (characters of its text; a UTF-8 file of that many bytes has at most that many). */
export const INK_MAX_FILE_BYTES = 20 * 1024 * 1024;
/**
 * The largest drawing JSON a compressed block may decompress to (a plain block is bounded by the file cap). (A) [placeholder] for Grant, ISSUES 82;
 * the contract allows 4 to 64 MiB.
 */
export const INK_MAX_JSON_CHARS = 32 * 1024 * 1024;
/** The most elements in one drawing. */
export const INK_MAX_ELEMENTS = 50_000;
/** The most entries in a drawing's files map. */
export const INK_MAX_FILES = 5_000;

const ULID = "[0-9A-HJKMNP-TV-Z]{26}";
const INK_NAME = new RegExp(`^ink-${ULID}\\.excalidraw\\.md$`);

/** "ink-<ULID>.excalidraw.md"; a name in `taken` gets a new id. */
export function newInkName(taken: Iterable<string>, id: () => string = () => newId()): string {
  const used = new Set(taken);
  for (;;) {
    const name = `ink-${id()}${INK_SUFFIX}`;
    if (!used.has(name)) return name;
  }
}

export const isInkName = (name: string): boolean => INK_NAME.test(name);
export const isInkEmbed = (target: string): boolean => /\.excalidraw\.md$/i.test(target);
export const inkEmbed = (name: string): string => `![[${name}]]`;
const noteBase = (notePath: string) => notePath.replace(/\.md$/i, "");
export const inkAssetPath = (notePath: string, name: string): string => `${noteBase(notePath)}.assets/${name}`;
export const inkPreviewPath = (notePath: string, name: string): string => `${noteBase(notePath)}.assets/${name.replace(/\.md$/i, "")}.svg`;

/** Targets of `![[...excalidraw.md]]` embeds in order (a `|size` suffix cut off), none inside code fences or inline code. */
export function inkEmbedsIn(noteText: string): string[] {
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of noteText.split(/\r?\n/)) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      const mark = f[1]!;
      if (fence === null) { fence = mark; continue; }
      if (mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) { fence = null; continue; }
    }
    if (fence !== null) continue;
    const plain = line.replace(/(`+)[\s\S]*?\1/g, (m) => " ".repeat(m.length));
    for (const m of plain.matchAll(/!\[\[([^\]\n]+?)\]\]/g)) {
      const target = m[1]!.split("|")[0]!.trim();
      if (isInkEmbed(target)) out.push(target);
    }
  }
  return out;
}

export interface InkElement { id: string; type: string; x: number; y: number; width: number; height: number; isDeleted?: boolean; [k: string]: unknown }
export interface InkScene { type: "excalidraw"; version: number; source: string; elements: InkElement[]; appState: Record<string, unknown>; files: Record<string, unknown> }
export type InkParse = { ok: true; scene: InkScene; compressed: boolean } | { ok: false; reason: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function asScene(v: unknown): InkScene | string {
  if (!isObj(v) || v.type !== "excalidraw") return "not an Excalidraw scene (type is not \"excalidraw\")";
  if (!Array.isArray(v.elements)) return "not an Excalidraw scene (elements is not a list)";
  if (v.elements.length > INK_MAX_ELEMENTS) return `drawing has too many elements (${v.elements.length}; at most ${INK_MAX_ELEMENTS})`;
  if (isObj(v.files) && Object.keys(v.files).length > INK_MAX_FILES) return `drawing has too many files (${Object.keys(v.files).length}; at most ${INK_MAX_FILES})`;
  for (const e of v.elements) {
    if (!isObj(e) || typeof e.id !== "string" || typeof e.type !== "string" || typeof e.x !== "number" || typeof e.y !== "number")
      return "not an Excalidraw scene (an element has no id, type or position)";
  }
  return {
    ...v,
    type: "excalidraw",
    version: typeof v.version === "number" ? v.version : 2,
    source: typeof v.source === "string" ? v.source : "https://excalidraw.com",
    elements: v.elements as InkElement[],
    appState: isObj(v.appState) ? v.appState : {},
    files: isObj(v.files) ? v.files : {},
  };
}

/** Reads the plugin's file; never throws. */
export function parseInk(text: string): InkParse {
  try {
    if (text.length > INK_MAX_FILE_BYTES || (text.length * 3 > INK_MAX_FILE_BYTES && new TextEncoder().encode(text).length > INK_MAX_FILE_BYTES))
      return { ok: false, reason: `drawing file too large (over ${INK_MAX_FILE_BYTES} bytes)` };
    const t = text.replace(/\r\n?/g, "\n");
    const fm = /^\uFEFF?---\n([\s\S]*?)\n---(?:\n|$)/.exec(t);
    if (!fm || !/^excalidraw-plugin:\s*\S/m.test(fm[1]!)) return { ok: false, reason: "not an Excalidraw drawing (no excalidraw-plugin key in the front matter)" };
    const at = t.lastIndexOf("\n## Drawing\n");
    if (at < 0) return { ok: false, reason: "no ## Drawing section" };
    const rest = t.slice(at + "\n## Drawing\n".length);
    const block = /^```(json|compressed-json)\n([\s\S]*?)\n```/.exec(rest);
    if (!block) return { ok: false, reason: "no json block in the ## Drawing section" };
    const compressed = block[1] === "compressed-json";
    let json = block[2]!;
    if (compressed) {
      const data = json.replace(/\s+/g, "");
      const dec = decompressBase64Bounded(data, INK_MAX_JSON_CHARS);
      if (!dec.ok) return { ok: false, reason: dec.tooLarge ? `drawing too large: its data decompresses past the size limit (${INK_MAX_JSON_CHARS} characters)` : "broken compressed drawing data" };
      if (!dec.text) return { ok: false, reason: "broken compressed drawing data" };
      json = dec.text;
    }
    let value: unknown;
    try { value = JSON.parse(json); } catch { return { ok: false, reason: compressed ? "broken compressed drawing data (not JSON)" : "broken JSON in the drawing" }; }
    const scene = asScene(value);
    if (typeof scene === "string") return { ok: false, reason: scene };
    return { ok: true, scene, compressed };
  } catch (e) {
    return { ok: false, reason: `not an Excalidraw drawing (${String(e)})` };
  }
}

export function textElementsOf(scene: InkScene): { id: string; text: string }[] {
  return scene.elements.filter((e) => !e.isDeleted && e.type === "text").map((e) => ({ id: e.id, text: typeof e.text === "string" ? e.text : "" }));
}

const WARNING = "==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠== You can decompress Drawing data with the command palette: 'Decompress current Excalidraw file'. For more info check in plugin settings under 'Saving'";

/**
 * Deterministic; deleted elements dropped (A). A plain `json` block unless `compress`. Review r1 must-fix 2: with `base` (the file as it was read) the output is
 * `base` byte for byte, line ends included, except the `## Text Elements` list and the Drawing block, which are written anew; without it (a new drawing), the template.
 */
export function serializeInk(scene: InkScene, opts: { compress?: boolean; base?: string } = {}): string {
  const kept: InkScene = { ...scene, elements: scene.elements.filter((e) => !e.isDeleted) };
  const json = JSON.stringify(kept, null, 2);
  const block = (eol: string) =>
    opts.compress ? `\`\`\`compressed-json${eol}${compressToBase64(json)}${eol}\`\`\`` : `\`\`\`json${eol}${json.replace(/\n/g, eol)}${eol}\`\`\``;
  // A text element's own text is kept on one line in the Text Elements list (the JSON block holds the real text).
  const texts = (eol: string) => textElementsOf(kept).map((t) => `${t.text.replace(/\r?\n/g, " ")} ^${t.id}${eol}${eol}`).join("");
  if (opts.base !== undefined) {
    return intoBase(opts.base, texts, block);
  }
  return `---\n\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n\n---\n${WARNING}\n\n\n# Excalidraw Data\n\n## Text Elements\n${texts("\n")}%%\n## Drawing\n${block("\n")}\n%%`;
}

/**
 * The base file with its Text Elements list and Drawing block replaced, everything else byte for byte. Review r2 must-fix 2 (A): a base with no
 * `## Text Elements` heading before its (last) Drawing block gets one inserted just before that block's `%%` line; a heading only after the drawing, or a
 * second one, is left where it is (the list nearest before the drawing is the one written). A base with no Drawing fence is refused with an Error, never
 * written from the template; so is one with no Drawing section.
 */
function intoBase(base: string, texts: (eol: string) => string, block: (eol: string) => string): string {
  const eol = base.includes("\r\n") ? "\r\n" : "\n";
  // The last `## Drawing` line and its fence.
  const drawRe = /(^|\n)## Drawing\r?\n/g;
  let draw = -1;
  let drawEnd = -1;
  for (let m = drawRe.exec(base); m; m = drawRe.exec(base)) {
    draw = m.index + m[1]!.length;
    drawEnd = m.index + m[0].length;
  }
  if (draw < 0) throw new Error("Not saved: the drawing file has no ## Drawing section, so Distill cannot save into it without losing the rest of the file");
  const fence = /^```(?:json|compressed-json)\r?\n[\s\S]*?\r?\n```/.exec(base.slice(drawEnd));
  if (!fence) throw new Error("Not saved: the ## Drawing section of this file has no json block where Distill expects it, so it cannot be saved without losing the rest of the file");
  const fenceEnd = drawEnd + fence[0].length;
  const drawing = base.slice(draw, drawEnd) + block(eol) + base.slice(fenceEnd);
  // The Text Elements list nearest before the drawing: the lines after its heading, up to the next `## ` or `%%` line.
  const headRe = /(^|\n)## Text Elements\r?\n/g;
  let listStart = -1;
  for (let m = headRe.exec(base); m && m.index < draw; m = headRe.exec(base)) listStart = m.index + m[0].length;
  if (listStart >= 0 && listStart <= draw) {
    const rest = base.slice(listStart, draw);
    const stop = /(^|\n)(## |%%)/.exec(rest);
    const listEnd = stop ? listStart + stop.index + stop[1]!.length : draw;
    return base.slice(0, listStart) + texts(eol) + base.slice(listEnd, draw) + drawing;
  }
  // No list before the drawing: insert one before the `%%` line that opens the drawing's comment (or right before `## Drawing`).
  const before = base.slice(0, draw);
  const pct = before.endsWith(`%%${eol}`) && (before.length === 2 + eol.length || before.endsWith(`\n%%${eol}`)) ? draw - (2 + eol.length) : draw;
  return base.slice(0, pct) + `## Text Elements${eol}` + texts(eol) + base.slice(pct, draw) + drawing;
}
