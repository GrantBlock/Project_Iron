// Location removal for photos (OPEN-9 (A), TEST-CONTRACT "H5" Location, review r1 must-fix 3 and 4). In-house, no
// dependency. It fails closed: what cannot be rewritten safely is dropped, and a file whose structure cannot be read
// is not sent at all.
// - JPEG: in each Exif APP1, the GPS IFD pointer (0x8825 in IFD0) is removed (later entries move up; same length) and
//   the GPS IFD and every value it points to are zeroed; IFD1 (the thumbnail, which can carry its own Exif) is
//   removed the same way. Date, camera, orientation and every byte from the first SOS on stay. If anything in that
//   Exif cannot be checked (an offset or count out of range, a duplicate pointer), the segment is replaced by a
//   minimal Exif with only Orientation and DateTimeOriginal (or dropped when even those cannot be read). Every XMP
//   packet (main and extended) and every APP13 (Photoshop/IPTC, which can hold a city) is dropped whole (A).
// - PNG: the eXIf chunk and the text chunks (tEXt, zTXt, iTXt; XMP lives there) are dropped.
// - WebP: the EXIF and "XMP " chunks are dropped, the VP8X flags and the RIFF size are updated.
// - HEIC/HEIF: sent as uploaded (A, ISSUES): `removed: false`, and the app says so.
// - Anything else is refused (ExifError): Hoard cannot tell whether it holds a location.

export type PhotoKind = "jpeg" | "png" | "webp" | "heic";
export type StripResult = { bytes: Uint8Array; kind: PhotoKind; changed: boolean; removed: boolean; exif?: "kept" | "minimal" | "dropped" };

/** The photo cannot be sent: its metadata could not be read safely, or its format is not one Hoard can clean. */
export class ExifError extends Error {}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
const latin1 = new TextDecoder("latin1");
const ascii = (b: Uint8Array, at: number, n: number) => latin1.decode(b.subarray(at, Math.min(b.length, at + n)));
const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);

export const isJpeg = (b: Uint8Array) => b.length >= 4 && starts(b, [0xff, 0xd8, 0xff]);
export const isPng = (b: Uint8Array) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const isWebp = (b: Uint8Array) => b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP";
export const isHeic = (b: Uint8Array) => b.length >= 12 && ascii(b, 4, 4) === "ftyp" && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|heif)$/.test(ascii(b, 8, 4));

const damaged = () => new ExifError("The photo's metadata is damaged.");

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of parts) {
    out.set(x, o);
    o += x.length;
  }
  return out;
}

/** Remove the location from a photo (see the file header). Throws ExifError when it cannot be sent safely. */
export function stripLocation(input: Uint8Array): StripResult {
  if (isJpeg(input)) return stripJpeg(input);
  if (isPng(input)) return stripPng(input);
  if (isWebp(input)) return stripWebp(input);
  if (isHeic(input)) return { bytes: input, kind: "heic", changed: false, removed: false };
  throw new ExifError("Hoard can only send JPEG, PNG, WebP and HEIC photos.");
}

// ---- JPEG ----

function stripJpeg(b: Uint8Array): StripResult {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let changed = false;
  let exif: StripResult["exif"];
  let p = 2;
  for (;;) {
    if (p + 4 > b.length || b[p] !== 0xff) throw damaged();
    const marker = b[p + 1];
    if (marker === 0xff) {
      parts.push(b.subarray(p, p + 1)); // fill byte
      p += 1;
      continue;
    }
    if (marker === 0xda) {
      parts.push(b.subarray(p)); // start of scan: the picture data, untouched
      break;
    }
    if (marker === 0xd9 || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) throw damaged();
    const len = (b[p + 2] << 8) | b[p + 3];
    if (len < 2 || p + 2 + len > b.length) throw damaged();
    const seg = b.subarray(p, p + 2 + len);
    const body = p + 4;
    if (marker === 0xe1 && ascii(b, body, 6) === "Exif\0\0") {
      const r = cleanExifSegment(seg);
      if (r.seg !== seg) changed = true;
      if (r.seg) parts.push(r.seg);
      exif = exif === "dropped" || r.how === "dropped" ? "dropped" : exif === "minimal" || r.how === "minimal" ? "minimal" : "kept";
    } else if (marker === 0xe1 || marker === 0xed) {
      changed = true; // XMP (main or extended), other APP1, APP13 Photoshop/IPTC: dropped whole
    } else {
      parts.push(seg);
    }
    p += 2 + len;
  }
  return { bytes: changed ? concat(parts) : b.slice(), kind: "jpeg", changed, removed: true, ...(exif ? { exif } : {}) };
}

/** One Exif APP1 segment: cleaned in place, or replaced by a minimal one, or dropped (seg null). */
function cleanExifSegment(seg: Uint8Array): { seg: Uint8Array | null; how: "kept" | "minimal" | "dropped" } {
  const copy = seg.slice();
  try {
    const touched = stripTiff(copy, 10, copy.length);
    return { seg: touched ? copy : seg, how: "kept" };
  } catch {
    const min = minimalExif(seg.subarray(10));
    return min ? { seg: min, how: "minimal" } : { seg: null, how: "dropped" };
  }
}

type Tiff = { le: boolean; size: number; r16(o: number): number; r32(o: number): number; ok(o: number, n: number): boolean };

function tiffOf(b: Uint8Array, start: number, end: number): Tiff {
  const size = end - start;
  if (size < 8) throw damaged();
  const order = ascii(b, start, 2);
  if (order !== "II" && order !== "MM") throw damaged();
  const le = order === "II";
  const dv = new DataView(b.buffer, b.byteOffset + start, size);
  const ok = (o: number, n: number) => Number.isInteger(o) && o >= 0 && n >= 0 && o + n <= size;
  const r16 = (o: number) => {
    if (!ok(o, 2)) throw damaged();
    return dv.getUint16(o, le);
  };
  const r32 = (o: number) => {
    if (!ok(o, 4)) throw damaged();
    return dv.getUint32(o, le);
  };
  if (r16(2) !== 42) throw damaged();
  return { le, size, r16, r32, ok };
}

type Entry = { at: number; tag: number; type: number; count: number; value: number; bytes: number };

/** Read an IFD strictly: every entry and every out-of-line value must lie inside the TIFF block. */
function readIfd(t: Tiff, at: number): { entries: Entry[]; next: number; end: number } {
  const n = t.r16(at);
  const end = at + 2 + n * 12 + 4;
  if (!t.ok(at, 2 + n * 12 + 4)) throw damaged();
  const entries: Entry[] = [];
  for (let i = 0; i < n; i++) {
    const e = at + 2 + i * 12;
    const type = t.r16(e + 2);
    const count = t.r32(e + 4);
    const bytes = (TYPE_SIZE[type] ?? 1) * count;
    const value = t.r32(e + 8);
    if (bytes > 4 && !t.ok(value, bytes)) throw damaged();
    entries.push({ at: e, tag: t.r16(e), type, count, value, bytes });
  }
  return { entries, next: t.r32(at + 2 + n * 12), end };
}

/** Zero an IFD and its out-of-line values (and, for IFD1, the thumbnail it points to). */
function zeroIfd(b: Uint8Array, start: number, t: Tiff, ifd: { entries: Entry[]; end: number }, at: number, thumbnail: boolean) {
  const z = (o: number, n: number) => b.fill(0, start + o, start + o + n);
  for (const e of ifd.entries) if (e.bytes > 4) z(e.value, e.bytes);
  if (thumbnail) {
    const off = ifd.entries.find((e) => e.tag === 0x0201)?.value;
    const len = ifd.entries.find((e) => e.tag === 0x0202)?.value;
    if (off !== undefined || len !== undefined) {
      if (off === undefined || len === undefined || !t.ok(off, len)) throw damaged();
      z(off, len);
    }
  }
  z(at, ifd.end - at);
}

/** Edit the TIFF block [start, end) of `b` in place: GPS IFD and IFD1 removed. Throws when anything is out of
 *  range or repeated (the caller then falls back). Returns true when something was removed. */
export function stripTiff(b: Uint8Array, start: number, end: number): boolean {
  const t = tiffOf(b, start, end);
  const ifd0At = t.r32(4);
  const ifd0 = readIfd(t, ifd0At);
  const gpsEntries = ifd0.entries.filter((e) => e.tag === 0x8825);
  if (gpsEntries.length > 1) throw damaged();
  // Check everything before changing anything.
  const gps = gpsEntries[0] ? readIfd(t, gpsEntries[0].value) : null;
  if (gps) for (const e of gps.entries) if (e.tag === 0x8825) throw damaged();
  const ifd1 = ifd0.next ? readIfd(t, ifd0.next) : null;
  if (ifd1 && ifd1.next !== 0) throw damaged(); // a chain past IFD1 is not expected
  if (!gps && !ifd1) return false;

  const dv = new DataView(b.buffer, b.byteOffset + start, t.size);
  const nextAt = ifd0At + 2 + ifd0.entries.length * 12;
  if (ifd1) {
    zeroIfd(b, start, t, ifd1, ifd0.next, true);
    dv.setUint32(nextAt, 0, t.le);
  }
  if (gps) {
    zeroIfd(b, start, t, gps, gpsEntries[0].value, false);
    // Remove the pointer: later entries and the next-IFD offset move up 12 bytes; the freed tail is zeroed.
    const entry = start + gpsEntries[0].at;
    const tail = start + nextAt + 4;
    b.copyWithin(entry, entry + 12, tail);
    b.fill(0, tail - 12, tail);
    dv.setUint16(ifd0At, ifd0.entries.length - 1, t.le);
  }
  return true;
}

/** A new Exif APP1 with only Orientation and DateTimeOriginal read from `tiff`, or null if neither can be read. */
export function minimalExif(tiff: Uint8Array): Uint8Array | null {
  let orientation: number | null = null;
  let date: string | null = null;
  try {
    const t = tiffOf(tiff, 0, tiff.length);
    const n = t.r16(t.r32(4));
    const ifd0 = t.r32(4);
    for (let i = 0; i < n && i < 512; i++) {
      const e = ifd0 + 2 + i * 12;
      const tag = t.r16(e);
      if (tag === 0x0112 && t.r16(e + 2) === 3) {
        const v = t.r16(e + 8);
        if (v >= 1 && v <= 8) orientation = v;
      }
      if (tag === 0x8769) {
        try {
          const ex = t.r32(e + 8);
          const m = t.r16(ex);
          for (let j = 0; j < m && j < 512; j++) {
            const x = ex + 2 + j * 12;
            if (t.r16(x) === 0x9003 && t.r16(x + 2) === 2 && t.r32(x + 4) === 20) {
              const s = ascii(tiff, t.r32(x + 8), 19);
              if (t.ok(t.r32(x + 8), 20) && /^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d$/.test(s)) date = s;
            }
          }
        } catch {
          // no date
        }
      }
    }
  } catch {
    // keep what was read
  }
  if (orientation === null && date === null) return null;
  // Big-endian TIFF: IFD0 = [Orientation?, ExifIFD?], Exif IFD = [DateTimeOriginal], then the 20-byte date.
  const n0 = (orientation !== null ? 1 : 0) + (date !== null ? 1 : 0);
  const ifd0 = 8;
  const exifAt = ifd0 + 2 + n0 * 12 + 4;
  const dateAt = exifAt + 2 + 12 + 4;
  const size = date !== null ? dateAt + 20 : exifAt;
  const t = new Uint8Array(size);
  const dv = new DataView(t.buffer);
  t.set([0x4d, 0x4d, 0, 42, 0, 0, 0, 8]);
  dv.setUint16(ifd0, n0);
  let e = ifd0 + 2;
  if (orientation !== null) {
    dv.setUint16(e, 0x0112);
    dv.setUint16(e + 2, 3);
    dv.setUint32(e + 4, 1);
    dv.setUint16(e + 8, orientation);
    e += 12;
  }
  if (date !== null) {
    dv.setUint16(e, 0x8769);
    dv.setUint16(e + 2, 4);
    dv.setUint32(e + 4, 1);
    dv.setUint32(e + 8, exifAt);
    dv.setUint16(exifAt, 1);
    dv.setUint16(exifAt + 2, 0x9003);
    dv.setUint16(exifAt + 4, 2);
    dv.setUint32(exifAt + 6, 20);
    dv.setUint32(exifAt + 10, dateAt);
    for (let i = 0; i < 19; i++) t[dateAt + i] = date.charCodeAt(i);
  }
  const len = 2 + 6 + size;
  const head = new Uint8Array([0xff, 0xe1, len >> 8, len & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  return concat([head, t]);
}

// ---- PNG ----

const PNG_DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt"]);

function stripPng(b: Uint8Array): StripResult {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let changed = false;
  let p = 8;
  let ended = false;
  while (p < b.length) {
    if (p + 12 > b.length) throw damaged();
    const len = dv.getUint32(p);
    const type = ascii(b, p + 4, 4);
    if (!/^[A-Za-z]{4}$/.test(type) || p + 12 + len > b.length) throw damaged();
    const chunk = b.subarray(p, p + 12 + len);
    if (PNG_DROP.has(type)) changed = true;
    else parts.push(chunk);
    p += 12 + len;
    if (type === "IEND") {
      ended = true;
      break;
    }
  }
  if (!ended) throw damaged();
  if (p < b.length) changed = true; // bytes after IEND are dropped
  return { bytes: changed ? concat(parts) : b.slice(), kind: "png", changed, removed: true };
}

// ---- WebP ----

function stripWebp(b: Uint8Array): StripResult {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const riff = dv.getUint32(4, true);
  if (riff + 8 > b.length || riff < 4) throw damaged();
  const end = 8 + riff;
  const kept: Uint8Array[] = [];
  let changed = end < b.length;
  let p = 12;
  while (p < end) {
    if (p + 8 > end) throw damaged();
    const type = ascii(b, p, 4);
    const len = dv.getUint32(p + 4, true);
    const full = 8 + len + (len & 1);
    if (p + 8 + len > end) throw damaged();
    const chunk = b.slice(p, Math.min(end, p + full));
    if (type === "EXIF" || type === "XMP ") changed = true;
    else {
      if (type === "VP8X" && len >= 1 && (chunk[8] & 0x0c) !== 0) {
        chunk[8] &= ~0x0c; // no EXIF, no XMP any more
        changed = true;
      }
      kept.push(chunk);
    }
    p += full;
  }
  if (!changed) return { bytes: b.slice(), kind: "webp", changed, removed: true };
  const body = concat(kept);
  const head = new Uint8Array(12);
  head.set(b.subarray(0, 4));
  new DataView(head.buffer).setUint32(4, body.length + 4, true);
  head.set(b.subarray(8, 12), 8);
  return { bytes: concat([head, body]), kind: "webp", changed, removed: true };
}
