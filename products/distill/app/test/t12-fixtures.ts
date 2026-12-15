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
