// Location removal for photos (OPEN-9 (A), TEST-CONTRACT "H5", Location): in-house, no dependency.
// For a JPEG, the Exif GPS IFD pointer (tag 0x8825 in IFD0) is removed and the GPS IFD and every value it points to
// are zeroed, in place, so no other offset moves: date, camera, orientation and every byte from the first SOS marker
// on stay as they were. XMP packets (APP1 "http://ns.adobe.com/xap/1.0/") that mention GPS are dropped whole (A),
// since XMP can repeat the location. Anything that is not a JPEG is returned unchanged (HEIC kept as uploaded (A)).

export type StripResult = { bytes: Uint8Array; changed: boolean; kind: "jpeg" | "other" };

/** Thrown when a JPEG's metadata cannot be read safely: the photo is not uploaded, so a location is never leaked. */
export class ExifError extends Error {}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
const XMP = "http://ns.adobe.com/xap/1.0/\0";

export const isJpeg = (b: Uint8Array) => b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, Math.min(b.length, at + n)));

/** Remove the location from a photo. JPEG: see the file header. Others: unchanged. */
export function stripLocation(input: Uint8Array): StripResult {
  if (!isJpeg(input)) return { bytes: input, changed: false, kind: "other" };
  const out = input.slice();
  const drop: Array<[number, number]> = [];
  let changed = false;
  let p = 2;
  while (p + 4 <= out.length) {
    if (out[p] !== 0xff) throw new ExifError("The photo's metadata is damaged.");
    const marker = out[p + 1];
    if (marker === 0xff) {
      p += 1; // fill byte
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break; // start of scan: picture data follows, untouched
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      p += 2;
      continue;
    }
    const len = (out[p + 2] << 8) | out[p + 3];
    if (len < 2 || p + 2 + len > out.length) throw new ExifError("The photo's metadata is damaged.");
    if (marker === 0xe1) {
      const body = p + 4;
      if (ascii(out, body, 6) === "Exif\0\0") {
        if (stripTiff(out, body + 6, p + 2 + len)) changed = true;
      } else if (ascii(out, body, XMP.length) === XMP && /gps/i.test(ascii(out, body, len - 2))) {
        drop.push([p, p + 2 + len]);
      }
    }
    p += 2 + len;
  }
  if (drop.length === 0) return { bytes: out, changed, kind: "jpeg" };
  const parts: Uint8Array[] = [];
  let at = 0;
  for (const [a, b] of drop) {
    parts.push(out.subarray(at, a));
    at = b;
  }
  parts.push(out.subarray(at));
  const joined = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of parts) {
    joined.set(x, o);
    o += x.length;
  }
  return { bytes: joined, changed: true, kind: "jpeg" };
}

/** Edit the TIFF block [start, end) in place. Returns true when a GPS IFD was removed. */
function stripTiff(b: Uint8Array, start: number, end: number): boolean {
  const size = end - start;
  if (size < 8) throw new ExifError("The photo's metadata is damaged.");
  const order = ascii(b, start, 2);
  if (order !== "II" && order !== "MM") throw new ExifError("The photo's metadata is damaged.");
  const le = order === "II";
  const dv = new DataView(b.buffer, b.byteOffset + start, size);
  const ok = (o: number, n: number) => o >= 0 && o + n <= size;
  const r16 = (o: number) => dv.getUint16(o, le);
  const r32 = (o: number) => dv.getUint32(o, le);
  const zero = (o: number, n: number) => {
    if (ok(o, n)) b.fill(0, start + o, start + o + n);
  };

  const ifd0 = r32(4);
  if (!ok(ifd0, 2)) throw new ExifError("The photo's metadata is damaged.");
  const count = r16(ifd0);
  if (!ok(ifd0, 2 + count * 12 + 4)) throw new ExifError("The photo's metadata is damaged.");
  let gps = -1;
  let at = -1;
  for (let i = 0; i < count; i++) {
    const e = ifd0 + 2 + i * 12;
    if (r16(e) === 0x8825) {
      at = i;
      gps = r32(e + 8);
    }
  }
  if (at < 0) return false;

  // 1. The GPS IFD: zero every value stored outside the entry, then the IFD itself.
  if (ok(gps, 2)) {
    const n = r16(gps);
    if (ok(gps, 2 + n * 12)) {
      for (let i = 0; i < n; i++) {
        const e = gps + 2 + i * 12;
        const bytes = (TYPE_SIZE[r16(e + 2)] ?? 1) * r32(e + 4);
        if (bytes > 4) zero(r32(e + 8), bytes);
      }
      zero(gps, 2 + n * 12 + 4);
    }
  }
  // 2. Remove the pointer from IFD0: later entries and the next-IFD offset move up 12 bytes; the freed tail is zeroed.
  const entry = start + ifd0 + 2 + at * 12;
  const tail = start + ifd0 + 2 + count * 12 + 4;
  b.copyWithin(entry, entry + 12, tail);
  b.fill(0, tail - 12, tail);
  dv.setUint16(ifd0, count - 1, le);
  return true;
}
