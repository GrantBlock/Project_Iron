import { describe, expect, it } from "vitest";
import { ExifError, stripLocation } from "./exif";

// Review r1 must-fix 3 and 4 (Hrongar's regression tests). Little-endian TIFF built by hand.
const enc = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u16 = (n: number) => [n & 255, n >> 8];
const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24];
const text = (b: Uint8Array) => String.fromCharCode(...b);
const DATE = "2026:12:13 18:05:00";
const SOS = [0xff, 0xda, 0, 4, 1, 2, 9, 8, 7, 0xff, 0xd9];

type Opts = { gpsCount?: number; dupGps?: boolean; thumb?: boolean };
/** IFD0: Orientation 6, ExifIFD, GPS (and a second GPS pointer when dupGps); Exif IFD: DateTimeOriginal; GPS IFD with
 *  a "GPS-SECRET" value; optional IFD1 pointing at a thumbnail that holds "THUMB-GPS". */
function tiff(o: Opts = {}): number[] {
  const n0 = o.dupGps ? 4 : 3;
  const IFD0 = 8, EXIF = IFD0 + 2 + n0 * 12 + 4, GPS = EXIF + 2 + 12 + 4, IFD1 = GPS + 2 + 12 + 4, DATA = IFD1 + 2 + 2 * 12 + 4;
  const date = enc(DATE + "\0"), secret = enc("GPS-SECRET"), thumb = enc("THUMB-GPS");
  const oDate = DATA, oSecret = oDate + 20, oThumb = oSecret + secret.length;
  const e = (tag: number, type: number, count: number, val: number[]) => [...u16(tag), ...u16(type), ...u32(count), ...val, ...Array(4 - val.length).fill(0)];
  const ifd0 = [...u16(n0), ...e(0x0112, 3, 1, u16(6)), ...e(0x8769, 4, 1, u32(EXIF)), ...e(0x8825, 4, 1, u32(GPS)), ...(o.dupGps ? e(0x8825, 4, 1, u32(GPS)) : []), ...u32(o.thumb ? IFD1 : 0)];
  const exif = [...u16(1), ...e(0x9003, 2, 20, u32(oDate)), ...u32(0)];
  const gps = [...u16(o.gpsCount ?? 1), ...e(0x001b, 7, secret.length, u32(oSecret)), ...u32(0)];
  const ifd1 = [...u16(2), ...e(0x0201, 4, 1, u32(oThumb)), ...e(0x0202, 4, 1, u32(thumb.length)), ...u32(0)];
  return [...enc("II"), ...u16(42), ...u32(IFD0), ...ifd0, ...exif, ...gps, ...ifd1, ...date, ...secret, ...thumb];
}
const app = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
const jpeg = (...segs: number[][]) => new Uint8Array([0xff, 0xd8, ...segs.flat(), ...SOS]);
const exifSeg = (o?: Opts) => app(0xe1, [...enc("Exif\0\0"), ...tiff(o)]);

function readIfd0(b: Uint8Array) {
  const t = 2 + 4 + 6;
  const r16 = (o: number) => b[t + o] | (b[t + o + 1] << 8);
  const n = r16(8);
  return Array.from({ length: n }, (_, i) => ({ tag: r16(10 + i * 12), v: r16(18 + i * 12) }));
}

describe("JPEG: fail closed (review r1, must-fix 4)", () => {
  it("normal case: GPS and the IFD1 thumbnail removed, orientation and date kept in place", () => {
    const r = stripLocation(jpeg(exifSeg({ thumb: true })));
    expect(r).toMatchObject({ kind: "jpeg", removed: true, exif: "kept" });
    expect(text(r.bytes)).not.toContain("GPS-SECRET");
    expect(text(r.bytes)).not.toContain("THUMB-GPS");
    expect(text(r.bytes)).toContain(DATE);
    expect(readIfd0(r.bytes).map((e) => e.tag)).toEqual([0x0112, 0x8769]);
    expect([...r.bytes.slice(-SOS.length)]).toEqual(SOS);
  });

  for (const [label, o] of [["a GPS IFD count out of range", { gpsCount: 4000 }], ["a duplicate GPS pointer", { dupGps: true }]] as const) {
    it(`${label}: the Exif is replaced by a minimal one (Orientation + DateTimeOriginal), no GPS bytes left`, () => {
      const r = stripLocation(jpeg(exifSeg(o)));
      expect(r.exif).toBe("minimal");
      expect(text(r.bytes)).not.toContain("GPS-SECRET");
      expect(text(r.bytes)).toContain(DATE);
      expect(text(r.bytes)).toContain("Exif\0\0MM");
      expect([...r.bytes.slice(-SOS.length)]).toEqual(SOS);
    });
  }

  it("an Exif with nothing readable is dropped whole", () => {
    const r = stripLocation(jpeg(app(0xe1, [...enc("Exif\0\0"), ...enc("XX"), 0, 0, 0, 0, 0, 0, ...enc("GPS-SECRET")])));
    expect(r.exif).toBe("dropped");
    expect(text(r.bytes)).not.toContain("GPS-SECRET");
  });

  it("main and extended XMP and APP13 (IPTC) are dropped; JFIF and ICC are kept", () => {
    const jfif = app(0xe0, enc("JFIF\0\x01\x01"));
    const icc = app(0xe2, enc("ICC_PROFILE\0x"));
    const xmp = app(0xe1, enc("http://ns.adobe.com/xap/1.0/\0<x photoshop:City='Somewhere'/>"));
    const ext = app(0xe1, enc("http://ns.adobe.com/xmp/extension/\0<x exif:GPSLatitude='1'/>"));
    const iptc = app(0xed, enc("Photoshop 3.0\0 City Somewhere"));
    const r = stripLocation(jpeg(jfif, xmp, ext, iptc, icc));
    expect(text(r.bytes)).not.toMatch(/Somewhere|GPSLatitude/);
    expect([...r.bytes]).toEqual([0xff, 0xd8, ...jfif, ...icc, ...SOS]);
  });

  it("Exif and XMP together", () => {
    const r = stripLocation(jpeg(exifSeg(), app(0xe1, enc("http://ns.adobe.com/xap/1.0/\0<gps/>"))));
    expect(text(r.bytes)).not.toMatch(/GPS-SECRET|<gps/);
    expect(text(r.bytes)).toContain(DATE);
  });

  it("a broken segment structure is not sent", () => {
    expect(() => stripLocation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x40, 0, 1, 2]))).toThrow(ExifError);
    expect(() => stripLocation(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2]))).toThrow(ExifError); // no SOS
  });
});

// ---- PNG, WebP, HEIC, others (must-fix 3) ----
function crcTable() {
  return Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
}
const T = crcTable();
const crc = (b: number[]) => {
  let c = 0xffffffff;
  for (const x of b) c = T[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const be32 = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => [...be32(data.length), ...enc(type), ...data, ...be32(crc([...enc(type), ...data]))];
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe("PNG, WebP, HEIC (review r1, must-fix 3)", () => {
  it("PNG: eXIf and text chunks (XMP) are dropped, the picture chunks kept byte for byte", () => {
    const ihdr = chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
    const idat = chunk("IDAT", [1, 2, 3]);
    const iend = chunk("IEND", []);
    const png = new Uint8Array([...SIG, ...ihdr, ...chunk("eXIf", tiff()), ...chunk("iTXt", enc("XML:com.adobe.xmp\0\0\0\0\0<gps/>")), ...idat, ...iend]);
    const r = stripLocation(png);
    expect(r).toMatchObject({ kind: "png", removed: true, changed: true });
    expect([...r.bytes]).toEqual([...SIG, ...ihdr, ...idat, ...iend]);
  });

  it("PNG without metadata is unchanged; a cut-short PNG is refused", () => {
    const png = new Uint8Array([...SIG, ...chunk("IHDR", Array(13).fill(0)), ...chunk("IEND", [])]);
    expect([...stripLocation(png).bytes]).toEqual([...png]);
    expect(() => stripLocation(png.subarray(0, png.length - 6))).toThrow(ExifError);
  });

  it("WebP: EXIF and XMP chunks dropped, VP8X flags and RIFF size updated", () => {
    const c = (type: string, data: number[]) => [...enc(type), ...u32(data.length), ...data, ...(data.length & 1 ? [0] : [])];
    const vp8x = c("VP8X", [0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const vp8 = c("VP8 ", [9, 9, 9]);
    const body = [...enc("WEBP"), ...vp8x, ...vp8, ...c("EXIF", tiff()), ...c("XMP ", enc("<gps/>"))];
    const webp = new Uint8Array([...enc("RIFF"), ...u32(body.length), ...body]);
    const r = stripLocation(webp);
    expect(text(r.bytes)).not.toMatch(/GPS-SECRET|<gps/);
    const dv = new DataView(r.bytes.buffer, r.bytes.byteOffset);
    expect(dv.getUint32(4, true)).toBe(r.bytes.length - 8);
    expect(r.bytes[20] & 0x0c).toBe(0);
    expect(text(r.bytes)).toContain("VP8 ");
  });

  it("HEIC is kept as uploaded and says the location was not removed", () => {
    const heic = new Uint8Array([0, 0, 0, 24, ...enc("ftypheic"), 0, 0, 0, 0, ...enc("mif1heic")]);
    expect(stripLocation(heic)).toMatchObject({ kind: "heic", removed: false, changed: false });
  });

  it("other formats (TIFF, AVIF, GIF, SVG) are refused", () => {
    for (const b of [[0x49, 0x49, 42, 0, 8, 0, 0, 0], [0, 0, 0, 24, ...enc("ftypavif")], enc("GIF89a...."), enc("<svg onload=x>")]) {
      expect(() => stripLocation(new Uint8Array(b))).toThrow(ExifError);
    }
  });
});
