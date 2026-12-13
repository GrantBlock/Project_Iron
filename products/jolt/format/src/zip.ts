// SPDX-License-Identifier: Apache-2.0
// A small zip reader and writer over Uint8Array (no zip64, no encryption). The reader works from the central directory: every name is
// checked and the declared sizes are summed against the limits BEFORE anything is inflated; inflating is then bounded again by the
// real output size (fflate's streaming Inflate fed in small slices).
import { Inflate, deflateSync } from "fflate";
import { JoltFormatError, type Limits } from "./errors";
import { checkPath, pathKey } from "./paths";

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
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface RawEntry {
  name: string;
  folder: boolean;
  /** Uncompressed size as declared by the central directory. */
  size: number;
  bytes?: Uint8Array;
  /** DOS modification time as an ISO string, when valid. */
  mtime?: string;
}

const bad = (msg: string): never => {
  throw new JoltFormatError("bad_zip", msg);
};

const utf8 = new TextDecoder("utf-8");

function dosTime(time: number, date: number): string | undefined {
  const y = 1980 + (date >>> 9);
  const mo = (date >>> 5) & 0x0f;
  const d = date & 0x1f;
  const h = time >>> 11;
  const mi = (time >>> 5) & 0x3f;
  const s = (time & 0x1f) * 2;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return undefined;
  const t = Date.UTC(y, mo - 1, d, h, mi, s);
  return Number.isFinite(t) ? new Date(t).toISOString() : undefined;
}

const SLICE = 1024;

function inflateBounded(raw: Uint8Array, max: number): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const inf = new Inflate((chunk) => {
    total += chunk.length;
    if (total > max) throw new JoltFormatError("too_large", "an entry inflates past its declared size or the size limit");
    chunks.push(chunk);
  });
  try {
    for (let at = 0; at < raw.length; at += SLICE) inf.push(raw.subarray(at, Math.min(raw.length, at + SLICE)), at + SLICE >= raw.length);
    if (raw.length === 0) inf.push(new Uint8Array(0), true);
  } catch (e) {
    if (e instanceof JoltFormatError) throw e;
    bad("an entry does not inflate");
  }
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

/** Reads a zip: checks count, names, duplicates and declared sizes first, then inflates (when `withBytes`). */
export function readZip(bytes: Uint8Array, limits: Limits, withBytes = true): RawEntry[] {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) bad("not a zip");
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) bad("no end of central directory");
  const count = v.getUint16(eocd + 10, true);
  const cdSize = v.getUint32(eocd + 12, true);
  const cdOffset = v.getUint32(eocd + 16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) bad("zip64 is not supported");
  if (cdOffset + cdSize > eocd) bad("central directory out of range");
  if (count > limits.maxEntries) throw new JoltFormatError("too_many_entries", `${count} entries, the limit is ${limits.maxEntries}`);

  interface Rec extends RawEntry { method: number; csize: number; crc: number; lho: number }
  const recs: Rec[] = [];
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > eocd || v.getUint32(p, true) !== 0x02014b50) bad("bad central directory");
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const time = v.getUint16(p + 12, true);
    const date = v.getUint16(p + 14, true);
    const crc = v.getUint32(p + 16, true);
    const csize = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const lho = v.getUint32(p + 42, true);
    if (p + 46 + nameLen > eocd) bad("bad central directory");
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (flags & 0x0001) bad("encrypted entries are not supported");
    if (csize === 0xffffffff || size === 0xffffffff || lho === 0xffffffff) bad("zip64 is not supported");
    const folder = name.endsWith("/");
    checkPath(folder ? name.slice(0, -1) : name);
    if (!folder && method !== 0 && method !== 8) bad(`unsupported compression method ${method}`);
    recs.push({ name, folder, size, method, csize, crc, lho, mtime: dosTime(time, date) });
  }

  const files = recs.filter((r) => !r.folder);
  const seen = new Set<string>();
  for (const r of files) {
    const k = pathKey(r.name);
    if (seen.has(k)) throw new JoltFormatError("duplicate_path", `duplicate entry path ${JSON.stringify(r.name)}`);
    seen.add(k);
  }
  let declared = 0;
  for (const r of files) declared += r.size;
  if (declared > limits.maxTotalBytes) throw new JoltFormatError("too_large", `${declared} bytes declared, the limit is ${limits.maxTotalBytes}`);

  if (withBytes) {
    let real = 0;
    for (const r of files) {
      if (r.lho + 30 > bytes.length || v.getUint32(r.lho, true) !== 0x04034b50) bad("bad local header");
      const start = r.lho + 30 + v.getUint16(r.lho + 26, true) + v.getUint16(r.lho + 28, true);
      if (start + r.csize > bytes.length) bad("entry data out of range");
      const raw = bytes.subarray(start, start + r.csize);
      let data: Uint8Array;
      if (r.method === 0) data = Uint8Array.from(raw);
      else data = inflateBounded(raw, Math.min(r.size, limits.maxTotalBytes - real));
      if (data.length !== r.size) bad(`entry ${JSON.stringify(r.name)} is not its declared size`);
      if (crc32(data) !== r.crc) bad(`entry ${JSON.stringify(r.name)} fails its CRC`);
      real += data.length;
      r.bytes = data;
    }
  }
  return recs.map(({ name, folder, size, bytes: b, mtime }) => (b ? { name, folder, size, bytes: b, mtime } : { name, folder, size, mtime }));
}

const enc = new TextEncoder();

/** Writes a zip of the given files in order (deflated when smaller, else stored), with a fixed timestamp (1980-01-01). */
export function writeZip(files: { name: string; bytes: Uint8Array }[]): Uint8Array {
  if (files.length >= 0xffff) throw new JoltFormatError("too_many_entries", "too many entries for a zip without zip64");
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const DOS_DATE = (0 << 9) | (1 << 5) | 1;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = f.bytes;
    if (data.length >= 0xffffffff) throw new JoltFormatError("too_large", "an entry is too large for a zip without zip64");
    const deflated = data.length > 0 ? deflateSync(data, { level: 6 }) : data;
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(data);
    const local = new Uint8Array(30);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, DOS_DATE, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    const cd = new Uint8Array(46);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, DOS_DATE, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    parts.push(local, name, body);
    central.push(cd, name);
    offset += local.length + name.length + body.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of all) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
