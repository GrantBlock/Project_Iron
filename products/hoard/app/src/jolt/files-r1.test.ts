import { describe, expect, it } from "vitest";
import { baseMime, blobType, confirmedView, isPdf, safeName, sniffImage, viewKind } from "./files";

// Review r1 must-fix 1 and nits 3–4 (Hrongar's regression tests).
const enc = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const SVG = enc('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');

describe("preview types never come from the server's mime", () => {
  it("x.png sent as image/svg+xml gets an image/png blob type, and no preview unless the bytes are a PNG", () => {
    for (const mime of ["image/svg+xml", "image/svg+xml; charset=utf-8", "IMAGE/SVG+XML", "text/html"]) {
      const f = { name: "x.png", mime };
      expect(viewKind(f)).toBe("image");
      expect(blobType(f)).toBe("image/png");
      expect(confirmedView(f, SVG)).toBe("none");
      expect(confirmedView(f, PNG)).toBe("image");
    }
  });

  it("SVG, HEIC and unknown types are download only; text kinds get text/plain", () => {
    expect(viewKind({ name: "a.svg", mime: "image/svg+xml" })).toBe("none");
    expect(viewKind({ name: "a.heic", mime: "image/heic" })).toBe("none");
    expect(viewKind({ name: "a.bin", mime: "image/png" })).toBe("none");
    expect(blobType({ name: "a.svg", mime: "image/svg+xml" })).toBe("application/octet-stream");
    expect(blobType({ name: "a.html", mime: "text/html" })).toBe("text/plain");
    expect(blobType({ name: "n.md", mime: "text/html" })).toBe("text/plain");
  });

  it("sniffs png, jpeg, gif, webp and %PDF-", () => {
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(enc("GIF89a"))).toBe("image/gif");
    expect(sniffImage(enc("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImage(SVG)).toBeNull();
    expect(isPdf(enc("%PDF-1.4"))).toBe(true);
    expect(confirmedView({ name: "x.pdf", mime: "application/pdf" }, enc("<html><script>"))).toBe("none");
  });

  it("baseMime drops parameters and case", () => expect(baseMime(" Text/Markdown; charset=UTF-8")).toBe("text/markdown"));
});

describe("odd names are not listed", () => {
  it("rejects '', '.', '..', slashes, backslashes and control characters", () => {
    for (const n of ["", ".", "..", "../evil.txt", "a/b", "a\\b", "a\u0000b", "a\nb"]) expect(safeName(n), JSON.stringify(n)).toBe(false);
    for (const n of ["notes.md", "IMG 0001 (2).jpg", ".hidden", "a..b"]) expect(safeName(n)).toBe(true);
  });
});
