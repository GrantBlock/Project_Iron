// S2 test fixtures (Lydia): Collide files made with Collide's OWN writer (products/collide/app/src/io/collideFile.ts,
// imported read only; nothing under products/collide/ is edited). Used by src/collide/*.test.ts, src/native/collide/*.test.ts,
// e2e/s2-collide-tab.spec.ts and e2e-electron/s2-collide-tab.spec.ts. No secrets, no customer data: placeholder text and flat colours.
import { deflateSync } from "node:zlib";
import { decodeCollide, encodeCollide, type CollidePackage, type MarkdownPackage, type SnipPackage } from "../../../../../collide/app/src/io/collideFile";

const CRC = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (const v of b) c = CRC[(c ^ v) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Uint8Array) => {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
};

/** A flat-colour RGB PNG of w x h (a real, decodable picture). */
export function makePng(w: number, h: number, rgb: [number, number, number] = [30, 107, 82]): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = new Uint8Array(1 + w * 3);
  for (let x = 0; x < w; x++) row.set(rgb, 1 + x * 3);
  const raw = new Uint8Array(row.length * h);
  for (let y = 0; y < h; y++) raw.set(row, y * row.length);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", new Uint8Array(deflateSync(raw))), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const SNIP_W = 400;
export const SNIP_H = 300;
const rect = (id: string, callout: number) => ({ id, type: "rect" as const, x: 40, y: 30, w: 120, h: 80, stroke: "#e5484d", strokeWidth: 3, callout, note: "Placeholder note" });

/** A snip package with `shapes` rectangles (default 1). */
export function snipPackage(o: { title?: string; shapes?: number } = {}): SnipPackage {
  const n = o.shapes ?? 1;
  return {
    kind: "snip",
    title: o.title ?? "Board",
    doc: { version: 1, source: { kind: "image", width: SNIP_W, height: SNIP_H }, shapes: Array.from({ length: n }, (_, i) => rect(`s${i + 1}`, i + 1)) },
    source: makePng(SNIP_W, SNIP_H),
    images: [],
    preview: makePng(40, 30),
  };
}
export const SNIP_PNG = () => makePng(SNIP_W, SNIP_H);

/** The text of a markup folder's `annotations.json` with `shapes` rectangles (default 1): the same document a snip package holds.
 *  It must parse with Collide's own `parseAnnotations` (src/collide/files.test.ts checks that). */
export function annotationsJson(shapes = 1): string {
  return JSON.stringify(snipPackage({ shapes }).doc);
}

/** A Markdown package (`file` is the .md name inside). */
export function markdownPackage(o: { title?: string; file?: string; text?: string } = {}): MarkdownPackage {
  const file = o.file ?? "notes.md";
  return { kind: "markdown", title: o.title ?? file, file, text: o.text ?? "# Placeholder notes\n\nFirst line.\n", shapes: [], pictures: [], preview: makePng(40, 30) };
}

/** Collide's own writer. */
export const collideBytes = (pkg: CollidePackage): Uint8Array => encodeCollide(pkg);

/** What a .collide file holds, as a plain comparable object (Collide's own reader). */
export function readBack(bytes: Uint8Array): { kind: "snip" | "markdown" | "pdf"; title: string; shapes: number; text: string | null; sourceBytes: number | null } {
  const p = decodeCollide(bytes);
  if (p.kind === "snip") return { kind: "snip", title: p.title, shapes: p.doc.shapes.length, text: null, sourceBytes: p.source.length };
  if (p.kind === "markdown") return { kind: "markdown", title: p.title, shapes: p.shapes.length, text: p.text, sourceBytes: null };
  return { kind: "pdf", title: p.title, shapes: p.pages.reduce((n, pg) => n + pg.shapes.length, 0), text: null, sourceBytes: p.pdf.length };
}

export const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
export const fromB64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
