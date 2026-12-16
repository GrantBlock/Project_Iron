// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// T1 acceptance (Lydia, written before the app): package, icons, the mark component, strings, SPDX (`pnpm test`).
//
// What the app must provide:
//   - package.json: name "jolt", productName "Jolt", version "0.2.0" (Grant 2026-12-16), build.appId "com.blockconcepts.jolt",
//     build.productName "Jolt", build.win.icon "electron/icons/icon.ico" (ISSUES 35, 40), no build.publish (nor win.publish),
//     installer artifactName "Jolt-Setup-${version}.exe", nothing named Collide;
//   - electron/icons/icon.png, favicon.svg: byte-identical to design/app-icons/Jolt/white-on-flame/
//     favicon-512.png, favicon.svg (repo root); icon.ico keeps every image of favicon.ico byte for byte and
//     adds a 256 px image (the Windows build needs one; PR #29, ISSUES 40);
//   - src/ds/JoltMark.tsx: the inline mark, fill="currentColor", data-testid="jolt-mark", the path data of
//     design/app-icons/Jolt/black-on-transparent/jolt-icon-512.svg verbatim, no <img>;
//   - index.html: one favicon link to favicon.svg, <title>Jolt</title>;
//   - no "Collide" in user-visible strings of src/ except "Open in Collide to edit";
//   - an SPDX line with AGPL-3.0-only as the first line of every .ts/.tsx/.cjs/.js file in src/ and electron/.

const appDir = fileURLToPath(new URL("..", import.meta.url));
const at = (...p: string[]) => join(appDir, ...p);
const designDir = fileURLToPath(new URL("../../../../design/app-icons/Jolt/", import.meta.url));
const flame = (name: string) => join(designDir, "white-on-flame", name);
const markSvg = join(designDir, "black-on-transparent", "jolt-icon-512.svg");

type Pkg = {
  name?: string;
  productName?: string;
  version?: string;
  build?: {
    appId?: string;
    productName?: string;
    publish?: unknown;
    win?: { icon?: string; publish?: unknown };
    nsis?: Record<string, unknown>;
    nsisWeb?: Record<string, unknown>;
  };
};
const pkgText = () => readFileSync(at("package.json"), "utf8");
const pkg = (): Pkg => JSON.parse(pkgText()) as Pkg;

/** Every .ts/.tsx/.cjs/.js file under dir (skipping node_modules). */
function sources(dir: string, exts: RegExp): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    if (n === "node_modules") return [];
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sources(p, exts);
    return exts.test(n) ? [p] : [];
  });
}

describe("T1 package.json", () => {
  it("is named Jolt, version 0.2.0", () => {
    const p = pkg();
    expect(p.name).toBe("jolt");
    expect(p.productName).toBe("Jolt");
    expect(p.version).toBe("0.2.0");
    expect(p.build?.appId).toBe("com.blockconcepts.jolt");
    expect(p.build?.productName).toBe("Jolt");
  });

  it("uses the Jolt icon for Windows and has no update feed", () => {
    const p = pkg();
    expect(p.build?.win?.icon).toBe("electron/icons/icon.ico");
    expect(p.build).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(p.build, "publish")).toBe(false);
    expect(p.build?.win && Object.prototype.hasOwnProperty.call(p.build.win, "publish")).toBe(false);
    expect(pkgText()).not.toMatch(/r2\.dev|electron-updater/);
  });

  it("names the installer, shortcuts and uninstaller Jolt, and nothing Collide", () => {
    const p = pkg();
    const installers = [p.build?.nsis, p.build?.nsisWeb].filter((x): x is Record<string, unknown> => x !== undefined);
    expect(installers.length).toBeGreaterThanOrEqual(1);
    expect(installers.map((i) => i.artifactName)).toContain("Jolt-Setup-${version}.exe");
    for (const i of installers) {
      if ("shortcutName" in i) expect(i.shortcutName).toBe("Jolt");
      if ("uninstallDisplayName" in i) expect(i.uninstallDisplayName).toBe("Jolt");
      if ("installerIcon" in i) expect(i.installerIcon).toBe("electron/icons/icon.ico");
    }
    expect(pkgText()).not.toMatch(/collide/i);
  });
});

describe("T1 icons", () => {
  const pairs: [string, string][] = [
    ["icon.png", "favicon-512.png"],
    ["favicon.svg", "favicon.svg"],
  ];
  for (const [ours, theirs] of pairs) {
    it(`electron/icons/${ours} is design/app-icons/Jolt/white-on-flame/${theirs}, byte for byte`, () => {
      const file = at("electron", "icons", ours);
      expect(existsSync(file)).toBe(true);
      const bytes = readFileSync(file);
      expect(bytes.length).toBeGreaterThan(0);
      expect(Buffer.compare(bytes, readFileSync(flame(theirs)))).toBe(0);
    });
  }

  // An .ico is a list of images: width byte at 6+16*i (0 means 256), then size and offset of the image data.
  const icoImages = (bytes: Buffer) =>
    Array.from({ length: bytes.readUInt16LE(4) }, (_, i) => {
      const e = 6 + 16 * i;
      const size = bytes.readUInt32LE(e + 8);
      const offset = bytes.readUInt32LE(e + 12);
      return { width: bytes[e] || 256, height: bytes[e + 1] || 256, data: bytes.subarray(offset, offset + size) };
    });

  it("electron/icons/icon.ico keeps every image of design/app-icons/Jolt/white-on-flame/favicon.ico, byte for byte", () => {
    const ours = icoImages(readFileSync(at("electron", "icons", "icon.ico")));
    const design = icoImages(readFileSync(flame("favicon.ico")));
    expect(design.length).toBeGreaterThan(0);
    for (const d of design) {
      const match = ours.find((o) => o.width === d.width && o.height === d.height);
      expect(match, `${d.width} px image`).toBeDefined();
      expect(Buffer.compare(match!.data, d.data), `${d.width} px image`).toBe(0);
    }
  });

  it("electron/icons/icon.ico has a 256 x 256 image (the Windows exe and portable build need one)", () => {
    const ours = icoImages(readFileSync(at("electron", "icons", "icon.ico")));
    expect(ours.some((o) => o.width === 256 && o.height === 256)).toBe(true);
  });

  it("index.html links favicon.svg and is titled Jolt", () => {
    const html = readFileSync(at("index.html"), "utf8");
    const links = [...html.matchAll(/<link\b[^>]*\brel="[^"]*\bicon\b[^"]*"[^>]*>/g)].map((m) => m[0]);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatch(/href="[^"]*favicon\.svg"/);
    expect(html).toMatch(/<title>Jolt<\/title>/);
  });
});

describe("T1 JoltMark", () => {
  const source = () => readFileSync(at("src", "ds", "JoltMark.tsx"), "utf8");
  const designPaths = () => {
    const ds = [...readFileSync(markSvg, "utf8").matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((m) => m[1]);
    if (ds.length === 0) throw new Error("jolt-icon-512.svg has no path data");
    return ds;
  };

  it("is an inline svg painted with currentColor and tagged for tests", () => {
    const src = source();
    expect(src).toMatch(/<svg\b/);
    expect(src).toMatch(/fill=["{]+\s*["']?currentColor["']?/);
    expect(src).toContain('data-testid="jolt-mark"');
    expect(src).not.toMatch(/<img\b/);
    // The design file's own black fill must not survive: it would not follow the theme.
    expect(src).not.toMatch(/#000000|#000\b/i);
  });

  it("has every path of black-on-transparent/jolt-icon-512.svg, unchanged", () => {
    const src = source();
    for (const d of designPaths()) expect(src).toContain(d);
  });
});

describe("T1 no Collide in the UI strings", () => {
  // UPDATED T3 (review r1, Planner-approved): the source-app label "Collide" is allowed only in src/explorer/appLabels.ts, by exact path and exact text.
  // UPDATED T2 (ISSUES 8, Planner-approved): src/contract/ is skipped; the SourceApp id "collide" is fixed by the SPEC and never shown.
  const files = () =>
    sources(at("src"), /\.(ts|tsx)$/).filter((f) => !/\.test\.(ts|tsx)$/.test(f) && !/[\\/]src[\\/]contract[\\/]/.test(f));

  it("src/ has no 'Collide' outside comments and the string 'Open in Collide to edit'", () => {
    const found: string[] = [];
    for (const f of files()) {
      const isLabels = f.slice(appDir.length).replaceAll("\\", "/") === "src/explorer/appLabels.ts"; // UPDATED T3 (review r1, Planner-approved)
      const code = readFileSync(f, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
        .split("\n")
        .map((l) => l.replace(/(^|[^:"'`\\])\/\/.*$/, "$1").replaceAll("Open in Collide to edit", ""))
        .map((l) => (isLabels ? l.replaceAll('"Collide"', "") : l)); // UPDATED T3 (review r1, Planner-approved): exact text "Collide" in appLabels.ts only
      code.forEach((line, i) => {
        if (/collide/i.test(line)) found.push(`${f.slice(appDir.length)}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(found).toEqual([]);
  });
});

describe("T1 SPDX headers", () => {
  it("src/ and electron/ exist and have source files", () => {
    expect(sources(at("src"), /\.(ts|tsx|cjs|js)$/).length).toBeGreaterThan(0);
    expect(sources(at("electron"), /\.(ts|tsx|cjs|js)$/).length).toBeGreaterThan(0);
  });

  it("every .ts/.tsx/.cjs/.js file starts with an SPDX line containing AGPL-3.0-only", () => {
    const bad: string[] = [];
    for (const dir of ["src", "electron"]) {
      for (const f of sources(at(dir), /\.(ts|tsx|cjs|js)$/)) {
        const first = readFileSync(f, "utf8").split(/\r?\n/, 1)[0];
        if (!/SPDX-License-Identifier:.*\bAGPL-3\.0-only\b/.test(first)) bad.push(`${f.slice(appDir.length)}: ${first.slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
