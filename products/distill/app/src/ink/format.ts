// SPDX-License-Identifier: AGPL-3.0-only
// T12: the pure helpers of an ink drawing (test/T12-CONTRACT.md "Names used by Vitest"): names and paths of an ink file and the
// Obsidian Excalidraw plugin's `.excalidraw.md` layout, read (plain `json` or lz-string `compressed-json`) and written. No Excalidraw code here.
import { compressToBase64, decompressFromBase64 } from "lz-string";
import { newId } from "../model/ids";

export const INK_SUFFIX = ".excalidraw.md";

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
      const dec = data ? decompressFromBase64(data) : null;
      if (!dec) return { ok: false, reason: "broken compressed drawing data" };
      json = dec;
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

/** Deterministic; deleted elements dropped (A). A plain `json` block unless `compress`. */
export function serializeInk(scene: InkScene, opts: { compress?: boolean } = {}): string {
  const kept: InkScene = { ...scene, elements: scene.elements.filter((e) => !e.isDeleted) };
  // A text element's own text is kept on one line in the Text Elements list (the JSON block holds the real text).
  const texts = textElementsOf(kept).map((t) => `${t.text.replace(/\r?\n/g, " ")} ^${t.id}\n\n`).join("");
  const json = JSON.stringify(kept, null, 2);
  const body = opts.compress ? `\`\`\`compressed-json\n${compressToBase64(json)}\n\`\`\`` : `\`\`\`json\n${json}\n\`\`\``;
  return `---\n\nexcalidraw-plugin: parsed\ntags: [excalidraw]\n\n---\n${WARNING}\n\n\n# Excalidraw Data\n\n## Text Elements\n${texts}%%\n## Drawing\n${body}\n%%`;
}
