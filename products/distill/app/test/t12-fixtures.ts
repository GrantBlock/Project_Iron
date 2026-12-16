// SPDX-License-Identifier: AGPL-3.0-only
// Invented notes and drawings for the T12 tests (Lydia). Node side only. Contract: test/T12-CONTRACT.md. The drawing fixtures are in test/fixtures/ink/ (written by the Obsidian
// Excalidraw plugin's layout; plain and compressed). Nothing real: invented names, no network.
import { readFileSync } from "node:fs";
import { LOCAL, SHARED, t4Seed } from "./t4-fixtures";
import type { T4Seed } from "./t4-fake-bridge";

export { LOCAL, SHARED };
const read = (n: string) => readFileSync(new URL(`./fixtures/ink/${n}`, import.meta.url), "utf8");
export const PLAIN_FILE = read("plain.excalidraw.md");
export const COMPRESSED_FILE = read("compressed.excalidraw.md");
export const OBSIDIAN_FILE = read("obsidian.excalidraw.md");
/** A pre-generated compressed drawing that expands to 64 MiB + 1 characters (24 KB of base64): over every cap the contract allows, with no compression at test time. */
export const BOMB_FILE = read("bomb.excalidraw.md");
/** A legitimate compressed drawing of 3.57 MiB of JSON (330,000 points in one stroke, a rectangle): the plugin's own default compression, must open (review r2). */
export const BIG_FILE = read("big.excalidraw.md");
export const FIXTURE_IDS = ["fixtureStroke1", "fixtureRect01", "fixtureText01"];

/** The note that already has an ink embed (Obsidian's own file name, plain block). */
export const SKETCH_NOTE = "Sketches/Site visit.md";
export const SKETCH_NAME = "Site sketch.excalidraw.md";
export const SKETCH_TEXT = `# Site visit\n\nBefore the sketch.\n\n![[${SKETCH_NAME}]]\n\nAfter the sketch.\n`;
export const COMPRESSED_NOTE = "Sketches/Roof.md";
export const COMPRESSED_NAME = "Roof.excalidraw.md";
export const COMPRESSED_TEXT = `# Roof\n\n![[${COMPRESSED_NAME}]]\n`;
export const BROKEN_NOTE = "Sketches/Broken.md";
export const BROKEN_NAME = "Broken.excalidraw.md";
export const BROKEN_FILE = PLAIN_FILE.replace(/```json\n[\s\S]*?\n```/, "```json\n{ not json\n```");
export const BROKEN_TEXT = `# Broken\n\n![[${BROKEN_NAME}]]\n`;
export const MISSING_NOTE = "Sketches/Missing.md";
export const MISSING_TEXT = "# Missing\n\n![[Nowhere.excalidraw.md]]\n";
/** A drawing made by Obsidian's plugin with everything the plugin keeps around the two parts Distill manages (review r1 must-fix 2). */
export const OBSIDIAN_NOTE = "Sketches/Plugin made.md";
export const OBSIDIAN_NAME = "Plugin made.excalidraw.md";
export const OBSIDIAN_TEXT = `# Plugin made\n\n![[${OBSIDIAN_NAME}]]\n`;
/** A drawing with its SVG already cached beside it (review r1 should-fix 2). */
export const CACHED_NOTE = "Sketches/Cached.md";
export const CACHED_NAME = "Cached.excalidraw.md";
export const CACHED_TEXT = `# Cached\n\n![[${CACHED_NAME}]]\n`;
export const CACHED_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120"><path d="M20 70 L300 76" stroke="#0B0B0A" fill="none"/></svg>';
/** Hostile drawings (review r1 must-fix 1): notes that embed them. */
export const BOMB_NOTE = "Sketches/Bomb.md";
export const BOMB_NAME = "Bomb.excalidraw.md";
export const MANY_NOTE = "Sketches/Many.md";
export const MANY_NAME = "Many.excalidraw.md";
export const HOSTILE_NOTE_TEXT = (name: string) => `# Hostile\n\nBefore.\n\n![[${name}]]\n\nAfter.\n`;

/** A note to draw in: T4's "Line 3 guides". */
export const DRAW_NOTE = "Line 3 guides.md";

export const assetsOf = (note: string) => note.replace(/\.md$/i, "") + ".assets";
export const t12Local = (): Record<string, string> => ({
  [SKETCH_NOTE]: SKETCH_TEXT,
  [`${assetsOf(SKETCH_NOTE)}/${SKETCH_NAME}`]: PLAIN_FILE,
  [COMPRESSED_NOTE]: COMPRESSED_TEXT,
  [`${assetsOf(COMPRESSED_NOTE)}/${COMPRESSED_NAME}`]: COMPRESSED_FILE,
  [BROKEN_NOTE]: BROKEN_TEXT,
  [`${assetsOf(BROKEN_NOTE)}/${BROKEN_NAME}`]: BROKEN_FILE,
  [MISSING_NOTE]: MISSING_TEXT,
  [OBSIDIAN_NOTE]: OBSIDIAN_TEXT,
  [`${assetsOf(OBSIDIAN_NOTE)}/${OBSIDIAN_NAME}`]: OBSIDIAN_FILE,
  [CACHED_NOTE]: CACHED_TEXT,
  [`${assetsOf(CACHED_NOTE)}/${CACHED_NAME}`]: PLAIN_FILE,
  [`${assetsOf(CACHED_NOTE)}/${CACHED_NAME.replace(/\.md$/, ".svg")}`]: CACHED_SVG,
});
export function t12Seed(): T4Seed {
  const s = t4Seed();
  Object.assign(s.libraries.find((l) => l.id === LOCAL.id)!.files, t12Local());
  return s;
}

/** The scene of a saved ink file, read the simple way (the json block), so the tests do not depend on the app's own parser. */
export function sceneOf(file: string): { elements: { id: string; type: string; isDeleted?: boolean; [k: string]: unknown }[]; [k: string]: unknown } {
  const m = /```json\n([\s\S]*?)\n```/.exec(file);
  if (!m) throw new Error("no json block");
  return JSON.parse(m[1]!) as ReturnType<typeof sceneOf>;
}

/** The plugin's file around a scene object, plain block, for building files the tests need (never the app's own writer). */
export function drawingFile(scene: object): string {
  const head = PLAIN_FILE.slice(0, PLAIN_FILE.indexOf("```json\n") + "```json\n".length);
  return `${head}${JSON.stringify(scene)}\n\`\`\`\n%%\n`;
}
const el = (i: number) => ({ id: `e${i}`, type: "rectangle", x: i, y: 0, width: 1, height: 1 });
/** A drawing with `n` elements and `files` entries in its files map. */
export const bigScene = (n: number, files = 0) => ({
  type: "excalidraw",
  version: 2,
  source: "https://excalidraw.com",
  elements: Array.from({ length: n }, (_, i) => el(i)),
  appState: {},
  files: Object.fromEntries(Array.from({ length: files }, (_, i) => [`f${i}`, { id: `f${i}`, mimeType: "image/png", dataURL: "data:,", created: 1 }])),
});

/**
 * The caps of src/ink/format.ts (review r1 must-fix 1), read from the source text: the browser specs run in Node's own module loader, which cannot import that file
 * (it is written for Vite). Each is `export const INK_MAX_...  = <number expression>` (digits, `_`, `*`, spaces). A missing constant is an error that says so.
 */
export function inkCaps(): { INK_MAX_FILE_BYTES: number; INK_MAX_JSON_CHARS: number; INK_MAX_ELEMENTS: number; INK_MAX_FILES: number } {
  const src = readFileSync(new URL("../src/ink/format.ts", import.meta.url), "utf8");
  const get = (name: string): number => {
    const m = new RegExp(`export const ${name}(?:\\s*:\\s*number)?\\s*=\\s*([0-9_*\\s]+);`).exec(src);
    if (!m) throw new Error(`src/ink/format.ts does not export ${name} as a number expression (review r1 must-fix 1)`);
    return Function(`"use strict"; return (${m[1]!.replace(/_/g, "")});`)() as number;
  };
  return { INK_MAX_FILE_BYTES: get("INK_MAX_FILE_BYTES"), INK_MAX_JSON_CHARS: get("INK_MAX_JSON_CHARS"), INK_MAX_ELEMENTS: get("INK_MAX_ELEMENTS"), INK_MAX_FILES: get("INK_MAX_FILES") };
}
