// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// T1 acceptance (Lydia, written before the app): package, icons, the mark component, strings, SPDX (`pnpm test`).
//
// What the app must provide:
//   - package.json: name "distill", productName "Distill", version "0.1.0" (A), build.appId "com.blockconcepts.distill",
//     build.productName "Distill", build.win.icon "electron/icons/icon.ico", no build.publish (nor win.publish),
//     installer artifactNames "Distill-Setup-${version}.exe" and "Distill-Setup-${version}-offline.exe", nothing named Collide;
//   - electron/icons/icon.png, icon.ico, favicon.svg: byte-identical to design/app-icons/Distill/white-on-slate/
//     favicon-512.png, favicon.ico, favicon.svg (repo root);
//   - src/ds/DistillMark.tsx: the inline mark, fill="currentColor", data-testid="distill-mark", the path data of
//     design/app-icons/Distill/black-on-transparent/distill-icon-512.svg verbatim, no <img>;
//   - index.html: one favicon link to favicon.svg, <title>Distill</title>;
//   - no "Collide" in user-visible strings of src/ except "Send to Collide";
//   - an SPDX line with AGPL-3.0-only as the first line of every .ts/.tsx/.cjs/.js file in src/ and electron/.

const appDir = fileURLToPath(new URL("..", import.meta.url));
const at = (...p: string[]) => join(appDir, ...p);
const designDir = fileURLToPath(new URL("../../../../design/app-icons/Distill/", import.meta.url));
const slate = (name: string) => join(designDir, "white-on-slate", name);
const markSvg = join(designDir, "black-on-transparent", "distill-icon-512.svg");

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
  it("is named Distill, version 0.1.0", () => {
    const p = pkg();
    expect(p.name).toBe("distill");
    expect(p.productName).toBe("Distill");
    expect(p.version).toBe("0.1.0");
    expect(p.build?.appId).toBe("com.blockconcepts.distill");
    expect(p.build?.productName).toBe("Distill");
  });

  it("uses the Distill icon for Windows and has no update feed", () => {
    const p = pkg();
    expect(p.build?.win?.icon).toBe("electron/icons/icon.ico");
    expect(p.build).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(p.build, "publish")).toBe(false);
    expect(p.build?.win && Object.prototype.hasOwnProperty.call(p.build.win, "publish")).toBe(false);
    expect(pkgText()).not.toMatch(/r2\.dev|electron-updater/);
  });

  it("names the installer, shortcuts and uninstaller Distill, and nothing Collide", () => {
    const p = pkg();
    const installers = [p.build?.nsis, p.build?.nsisWeb].filter((x): x is Record<string, unknown> => x !== undefined);
    expect(installers.length).toBeGreaterThanOrEqual(1);
    const names = installers.map((i) => i.artifactName);
    expect(names).toContain("Distill-Setup-${version}.exe");
    expect(names).toContain("Distill-Setup-${version}-offline.exe");
    for (const i of installers) {
      if ("shortcutName" in i) expect(i.shortcutName).toBe("Distill");
      if ("uninstallDisplayName" in i) expect(i.uninstallDisplayName).toBe("Distill");
      if ("installerIcon" in i) expect(i.installerIcon).toBe("electron/icons/icon.ico");
    }
    expect(pkgText()).not.toMatch(/collide/i);
  });
});

describe("T1 icons", () => {
  const pairs: [string, string][] = [
    ["icon.png", "favicon-512.png"],
    ["icon.ico", "favicon.ico"],
    ["favicon.svg", "favicon.svg"],
  ];
  for (const [ours, theirs] of pairs) {
    it(`electron/icons/${ours} is design/app-icons/Distill/white-on-slate/${theirs}, byte for byte`, () => {
      const file = at("electron", "icons", ours);
      expect(existsSync(file)).toBe(true);
      const bytes = readFileSync(file);
      expect(bytes.length).toBeGreaterThan(0);
      expect(Buffer.compare(bytes, readFileSync(slate(theirs)))).toBe(0);
    });
  }

  it("index.html links favicon.svg and is titled Distill", () => {
    const html = readFileSync(at("index.html"), "utf8");
    const links = [...html.matchAll(/<link\b[^>]*\brel="[^"]*\bicon\b[^"]*"[^>]*>/g)].map((m) => m[0]);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatch(/href="[^"]*favicon\.svg"/);
    expect(html).toMatch(/<title>Distill<\/title>/);
  });
});

describe("T1 DistillMark", () => {
  const source = () => readFileSync(at("src", "ds", "DistillMark.tsx"), "utf8");
  const designPaths = () => {
    const ds = [...readFileSync(markSvg, "utf8").matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((m) => m[1]);
    if (ds.length === 0) throw new Error("distill-icon-512.svg has no path data");
    return ds;
  };

  it("is an inline svg painted with currentColor and tagged for tests", () => {
    const src = source();
    expect(src).toMatch(/<svg\b/);
    expect(src).toMatch(/fill=["{]+\s*["']?currentColor["']?/);
    expect(src).toContain('data-testid="distill-mark"');
    expect(src).not.toMatch(/<img\b/);
    // The design file's own black fill must not survive: it would not follow the theme.
    expect(src).not.toMatch(/#000000|#000\b/i);
  });

  it("has every path of black-on-transparent/distill-icon-512.svg, unchanged", () => {
    const src = source();
    for (const d of designPaths()) expect(src).toContain(d);
  });
});

describe("T1 no Collide in the UI strings", () => {
  // src/model/ holds data ids (front-matter source.app), not user-visible strings; skipped as src/contract/ was in Jolt (ISSUES row 8). Planner-approved (A).
  const files = () =>
    sources(at("src"), /\.(ts|tsx)$/).filter((f) => !/\.test\.(ts|tsx)$/.test(f) && !f.slice(appDir.length).split("\\").join("/").startsWith("src/model/"));

  it("src/ has no 'Collide' outside comments and the string 'Send to Collide'", () => {
    const found: string[] = [];
    for (const f of files()) {
      const code = readFileSync(f, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
        .split("\n")
        .map((l) => l.replace(/(^|[^:"'`\\])\/\/.*$/, "$1").replaceAll("Send to Collide", ""));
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
