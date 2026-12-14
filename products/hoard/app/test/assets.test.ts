import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appFile, designFile, netFontFile } from "./helpers";

// H1 acceptance: icons, manifest and fonts are real files, byte copies of the design assets.
const ICON_FILES = ["favicon-16.png", "favicon-32.png", "favicon-48.png", "favicon-180.png", "favicon-192.png", "favicon-512.png", "favicon.ico", "favicon.svg", "hoard-icon-512.svg"];
const pngSize = (b: Buffer) => ({ sig: b.subarray(0, 8).toString("hex"), w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

describe("H1 icons (public/icons/)", () => {
  for (const f of ICON_FILES) {
    it(`${f} is byte-identical to design/app-icons/Hoard/white-on-gold/${f}`, () => {
      const mine = appFile("public", "icons", f);
      expect(existsSync(mine), `${mine} missing`).toBe(true);
      expect(readFileSync(mine).equals(readFileSync(designFile("white-on-gold", f)))).toBe(true);
    });
  }
});

describe("H1 manifest (public/manifest.webmanifest)", () => {
  const m = () => JSON.parse(readFileSync(appFile("public", "manifest.webmanifest"), "utf8"));
  it("is valid JSON with name, start_url, display, colours", () => {
    const j = m();
    expect(j.name).toBe("Hoard");
    expect(j.start_url).toBe("/hoard/");
    expect(j.display).toBe("standalone");
    expect(j.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(j.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it("has 192 and 512 PNG icons whose files exist at that size, and a maskable 512", () => {
    const icons: { src: string; sizes: string; type?: string; purpose?: string }[] = m().icons;
    for (const n of [192, 512]) {
      const icon = icons.find((i) => i.sizes === `${n}x${n}`);
      expect(icon, `no ${n}x${n} icon`).toBeTruthy();
      // src is relative to the manifest (served at /hoard/manifest.webmanifest) or absolute under /hoard/.
      const rel = icon!.src.replace(/^\/hoard\//, "").replace(/^\.\//, "");
      const file = appFile("public", rel);
      expect(existsSync(file), `${file} missing`).toBe(true);
      const s = pngSize(readFileSync(file));
      expect(s).toEqual({ sig: "89504e470d0a1a0a", w: n, h: n });
    }
    expect(icons.some((i) => i.sizes === "512x512" && /maskable/.test(i.purpose ?? ""))).toBe(true);
  });
});

describe("H1 fonts (public/fonts/)", () => {
  for (const f of ["overpass.woff2", "overpass-mono.woff2"]) {
    it(`${f} is a byte copy of products/netting/desktop/apps/hoard/assets/${f}`, () => {
      const mine = appFile("public", "fonts", f);
      expect(existsSync(mine), `${mine} missing`).toBe(true);
      expect(readFileSync(mine).equals(readFileSync(netFontFile(f)))).toBe(true);
    });
  }
});
