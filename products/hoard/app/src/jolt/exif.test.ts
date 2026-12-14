import { describe, expect, it } from "vitest";
import { ExifError, stripLocation } from "./exif";

// A JPEG skeleton: SOI, APP1 Exif (big-endian TIFF: IFD0 with Make, Orientation, GPS pointer; GPS IFD with a
// latitude rational and a text value), a fake SOS with picture bytes, EOI.
function jpeg(le = false) {
  const tiff: number[] = [];
  const u16 = (n: number) => (le ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number) => (le ? [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24] : [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  const IFD0 = 8, GPS = IFD0 + 2 + 3 * 12 + 4, DATA = GPS + 2 + 2 * 12 + 4;
  const make = [..."Cam\0"].map((c) => c.charCodeAt(0)); // 4 bytes: inline
  const lat = [...u32(37), ...u32(1), ...u32(46), ...u32(1), ...u32(29), ...u32(1)];
  const mark = [..."SECRET-PLACE"].map((c) => c.charCodeAt(0));
  tiff.push(...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(IFD0));
  tiff.push(...u16(3), ...u16(0x010f), ...u16(2), ...u32(4), ...make, ...u16(0x0112), ...u16(3), ...u32(1), ...u16(6), 0, 0, ...u16(0x8825), ...u16(4), ...u32(1), ...u32(GPS), ...u32(0));
  tiff.push(...u16(2), ...u16(2), ...u16(5), ...u32(3), ...u32(DATA), ...u16(0x1b), ...u16(7), ...u32(mark.length), ...u32(DATA + 24), ...u32(0));
  tiff.push(...lat, ...mark);
  const body = [..."Exif\0\0"].map((c) => c.charCodeAt(0)).concat(tiff);
  const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
  const sos = [0xff, 0xda, 0, 4, 1, 2, 9, 8, 7, 0xff, 0xd9];
  return { bytes: new Uint8Array([0xff, 0xd8, ...app1, ...sos]), sos };
}

const text = (b: Uint8Array) => String.fromCharCode(...b);

describe("stripLocation", () => {
  for (const le of [false, true]) {
    it(`removes the GPS pointer and values, keeps the rest (${le ? "II" : "MM"})`, () => {
      const { bytes, sos } = jpeg(le);
      expect(text(bytes)).toContain("SECRET-PLACE");
      const r = stripLocation(bytes);
      expect(r.changed).toBe(true);
      expect(r.bytes.length).toBe(bytes.length);
      expect(text(r.bytes)).not.toContain("SECRET-PLACE");
      expect(text(r.bytes)).toContain("Cam");
      expect([...r.bytes.slice(-sos.length)]).toEqual(sos);
      // IFD0 now has 2 entries: Make and Orientation, no 0x8825
      const t = 2 + 4 + 6; // SOI, APP1 header, "Exif\0\0"
      const r16 = (o: number) => (le ? r.bytes[t + o] | (r.bytes[t + o + 1] << 8) : (r.bytes[t + o] << 8) | r.bytes[t + o + 1]);
      expect(r16(8)).toBe(2);
      expect([r16(10), r16(22)]).toEqual([0x010f, 0x0112]);
      expect(r16(22 + 8)).toBe(6);
    });
  }

  it("leaves a JPEG without GPS and non-JPEG files untouched", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    expect(stripLocation(png)).toMatchObject({ bytes: png, changed: false, kind: "png", removed: true });
    const plain = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 0xff, 0xd9]);
    expect(stripLocation(plain).changed).toBe(false);
    expect([...stripLocation(plain).bytes]).toEqual([...plain]);
  });

  it("drops an XMP packet", () => {
    const xmp = [..."http://ns.adobe.com/xap/1.0/\0<x:xmpmeta exif:GPSLatitude='1'/>"].map((c) => c.charCodeAt(0));
    const seg = [0xff, 0xe1, (xmp.length + 2) >> 8, (xmp.length + 2) & 255, ...xmp];
    const b = new Uint8Array([0xff, 0xd8, ...seg, 0xff, 0xda, 0, 2, 5, 0xff, 0xd9]);
    const r = stripLocation(b);
    expect(text(r.bytes)).not.toContain("GPS");
    expect([...r.bytes]).toEqual([0xff, 0xd8, 0xff, 0xda, 0, 2, 5, 0xff, 0xd9]);
  });

  it("refuses a damaged JPEG instead of sending it with its location", () => {
    expect(() => stripLocation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x40, 0, 1, 2]))).toThrow(ExifError);
  });
});
