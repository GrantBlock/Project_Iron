// SPDX-License-Identifier: Apache-2.0
// T9b (Lydia): the tests' OWN zip writer and reader (no fflate, no @netting/jolt-format), so a fixture never depends on the code under
// test. Test-only: it uses node:zlib and Buffer. The browser e2e of the app imports it by relative path
// (`../../format/test/rawzip`), which is why it lives here and not in `app/`.
import { inflateRawSync } from "node:zlib";

const enc = new TextEncoder();
const dec = new TextDecoder();

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export type Bytes = Uint8Array | string;
export const toBytes = (b: Bytes): Uint8Array => (typeof b === "string" ? enc.encode(b) : b);
export const text = (b: Uint8Array): string => dec.decode(b);

export interface RawFile {
  /** Written exactly as given: `../x`, `a\\b`, `C:/x`, a name with NUL and a trailing `/` (a folder entry) are all allowed here. */
  path: string;
  data?: Bytes;
  /** Lie about the uncompressed size in the central directory and the local header (a zip-bomb header). */
  declaredSize?: number;
}

/** A zip of stored (uncompressed) entries, in the order given, written byte by byte. No zip64. */
export function zip(files: RawFile[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (v: number) => [v & 0xff, (v >>> 8) & 0xff];
  const u32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  for (const f of files) {
    const name = enc.encode(f.path);
    const data = toBytes(f.data ?? "");
    const size = f.declaredSize ?? data.byteLength;
    const crc = crc32(data);
    const local = Uint8Array.from([
      ...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(data.byteLength), ...u32(size), ...u16(name.byteLength), ...u16(0),
    ]);
    parts.push(local, name, data);
    central.push(
      Uint8Array.from([
        ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21),
        ...u32(crc), ...u32(data.byteLength), ...u32(size), ...u16(name.byteLength), ...u16(0), ...u16(0),
        ...u16(0), ...u16(0), ...u32(0), ...u32(offset),
      ]),
      name,
    );
    offset += local.byteLength + name.byteLength + data.byteLength;
  }
  const cdSize = central.reduce((n, p) => n + p.byteLength, 0);
  const end = Uint8Array.from([
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0),
  ]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/** Every file entry of a zip (stored or deflated; a folder entry, a name ending in `/`, is left out), by central directory. Throws on anything else. */
export function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.byteLength - 22; i >= Math.max(0, bytes.byteLength - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("rawzip: not a zip (no end of central directory)");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("rawzip: bad central directory");
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const lho = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    const lNameLen = v.getUint16(lho + 26, true);
    const lExtraLen = v.getUint16(lho + 28, true);
    const start = lho + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(start, start + csize);
    if (method === 0) out.set(name, Uint8Array.from(raw));
    else if (method === 8) out.set(name, Uint8Array.from(inflateRawSync(raw)));
    else throw new Error(`rawzip: unsupported method ${method}`);
  }
  return out;
}

export const NAMES = (bytes: Uint8Array): string[] => [...unzip(bytes).keys()].sort();

/** A 1x1 PNG-looking blob (only the signature matters to the tests) made unique by `tag`. */
export function fakePng(tag: string): Uint8Array {
  return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...enc.encode(`synthetic-png:${tag}`)]);
}

export interface ManifestInit {
  id?: string;
  ownerApp?: "collide" | "frag";
  title?: string;
  sourceDevice?: string;
  sessionRef?: string;
  created?: string;
  modified?: string;
  version?: number;
  primary?: string;
  items?: { path: string; kind?: string; title?: string; addedAt?: string }[];
}

/** The manifest the contract (T9b-CONTRACT.md "Manifest") demands, as a plain object. */
export function manifestOf(m: ManifestInit = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {
    formatVersion: 1,
    id: m.id ?? "jolt-test-0001",
    title: m.title ?? "Synthetic session",
    sourceDevice: m.sourceDevice ?? "pc-1",
    created: m.created ?? "2026-01-01T10:00:00.000Z",
    modified: m.modified ?? "2026-01-01T10:00:00.000Z",
    version: m.version ?? 1,
    items: m.items ?? [],
  };
  if (m.ownerApp) out.ownerApp = m.ownerApp;
  if (m.sessionRef) out.sessionRef = m.sessionRef;
  if (m.primary) out.primary = m.primary;
  return out;
}

/** A .jolt written by the tests' own writer: `manifest.json` first, then the files given (paths relative to the zip root). */
export function joltFixture(m: ManifestInit, files: Record<string, Bytes> = {}): Uint8Array {
  return zip([{ path: "manifest.json", data: JSON.stringify(manifestOf(m)) }, ...Object.entries(files).map(([path, data]) => ({ path, data }))]);
}

/** The usual app-session fixture of the specs: content/notes.md, content/plan.md, assets/start.png. */
export function sessionFixture(extra: ManifestInit = {}, extraFiles: Record<string, Bytes> = {}): Uint8Array {
  const base = {
    "content/notes.md": "# Notes\n\nsynthetic session notes\n",
    "content/plan.md": "# Plan\n\n- one\n- two\n",
    "assets/start.png": fakePng("start"),
  };
  return joltFixture(
    { ownerApp: "collide", items: [{ path: "assets/start.png", kind: "photo", title: "start.png", addedAt: "2026-01-01T10:00:00.000Z" }], ...extra },
    { ...base, ...extraFiles },
  );
}

/** Parse the manifest.json of a .jolt (throws when there is none). */
export function manifestFrom(bytes: Uint8Array): { [k: string]: unknown; modified: string; version: number; items: { path: string; kind?: string }[] } {
  const m = unzip(bytes).get("manifest.json");
  if (!m) throw new Error("rawzip: no manifest.json");
  return JSON.parse(text(m));
}
