// SPDX-License-Identifier: AGPL-3.0-only
// Invented notes and files for the T5 tests (Lydia). Shared by e2e/t5-editor.spec.ts, e2e-electron/t5-editor.spec.ts and
// reference/specs/t5-editor.spec.ts. Node side only. Contract: test/T5-CONTRACT.md.
import { deflateSync } from "node:zlib";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Buffer): number => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer): Buffer => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/** A valid solid-colour PNG (default 8 x 8), made here so no binary file is checked in. */
export function makePng(r: number, g: number, b: number, size = 8): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
export const PNG_RED = makePng(200, 30, 30);
export const PNG_BLUE = makePng(30, 60, 200);

export const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
export const ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

/** The library every T5 e2e uses (browser fake and Electron). Invented. */
export const LIB = { id: "lib-local", name: "Plant Notes" };

export const SEED_ID = "01JF3Z8K6Q2W9X7V4T0RMB5N1C";
export const SEED_CREATED = "2026-12-12T15:04:00Z";
export const SEED_UPDATED = "2026-12-12T15:20:11Z";

export const CONVEYOR = `---
id: ${SEED_ID}
created: ${SEED_CREATED}
updated: ${SEED_UPDATED}
tags: [conveyor, triumph]
---
# Conveyor retrofit

Replace the Line 3 infeed drive. Drive sizing lives in [[VFD sizing]]; mechanical notes in [[Line 3 guides]].

Target speed ==42 ft/min== at the infeed, matched to the [[Line 3 guides|guide]] spacing.

## Tasks

- [x] Pull nameplate data from the Line 3 drive
- [ ] Confirm drive frame size with the vendor
- [ ] Order UHMW wear strip, 30 ft
- [ ] Book install window Dec 28

> [!note] Shutdown window is fixed. Anything not on site by Dec 26 waits for Q1.

Closing line of the note
`;

export const LINE3 = "# Line 3 guides\n\nGuide spacing is 11-1/4 inch at the infeed.\n";
export const VFD = "# VFD sizing\n\nTwo horsepower at 230 V.\n";

/** Live-preview marks, one line each. Line numbers (1-based): 1 heading, 3 inline marks, 5 link, 7 quote, 9 embed, 11 last. */
export const MARKS = `# Marks

Plain **bold** and _italic_ and \`code\` and ==mark== here.

Link [[Line 3 guides|guide]] here.

> Quoted words

![[Line 3 guides]]

last line
`;

/** A note with front matter that has an unknown key with an inline comment, and three tasks. */
export const TASKS = `---
id: 01JF3Z8K6Q2W9X7V4T0RMB5N1D
created: ${SEED_CREATED}
updated: ${SEED_UPDATED}
status: active   # keep this comment
---
# Tasks

- [ ] first task
- [x] second task
- [ ] third task
`;

/** No front matter, and a title that differs from the file name. */
export const ODD = "# Something else\n\nBody text here\n";

export const GALLERY = "# Gallery\n\n![[Gallery.assets/pic.png]]\n\nlast line\n";

/** The seed of every e2e: library-relative path -> text. Binary files are added by the caller. */
export const SEED_TEXT: Record<string, string> = {
  "Conveyor retrofit.md": CONVEYOR,
  "Line 3 guides.md": LINE3,
  "VFD sizing.md": VFD,
  "Marks.md": MARKS,
  "Tasks.md": TASKS,
  "Odd name.md": ODD,
  "Gallery.md": GALLERY,
};
export const SEED_BINARY: Record<string, Buffer> = { "Gallery.assets/pic.png": PNG_RED };

/** The text of a note after its front matter. */
export const bodyOf = (text: string): string => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
/** The front matter of a note as a key -> raw value map (first line of each top-level key only). */
export function frontMatterOf(text: string): Record<string, string> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  const out: Record<string, string> = {};
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const k = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (k) out[k[1]] = k[2];
  }
  return out;
}
