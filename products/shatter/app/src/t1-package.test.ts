// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// T1 acceptance (Lydia, written before the app): package, icons and the mark component (`pnpm test`).
//
// What the app must provide:
//   - package.json: name "shatter", productName "Shatter", version "0.2.0" (Grant 2026-12-16), build.appId "com.blockconcepts.shatter",
//     build.productName "Shatter", build.win.icon "electron/icons/icon.ico", no build.publish, installer
//     "Shatter-Setup-${version}.exe", shortcut and uninstall names "Shatter", nothing named Collide;
//   - electron/icons/icon.png, icon.ico, favicon.svg: byte-identical copies of ../design/icons/ ones;
//   - src/ds/ShatterMark.tsx: the inline mark component, fill="currentColor", the path data of
//     ../design/icons/shatter-mark.svg verbatim, no <img>;
//   - index.html: favicon link to favicon.svg, <title>Shatter</title>;
//   - no "Collide" in user-visible strings of src/ (outside comments and the "Collide folders" setting).

const appDir = fileURLToPath(new URL("..", import.meta.url));
const at = (...p: string[]) => join(appDir, ...p);
const designIcons = fileURLToPath(new URL("../../design/icons/", import.meta.url));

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

describe("T1 package.json", () => {
  it("is named Shatter", () => {
    const p = pkg();
    expect(p.name).toBe("shatter");
    expect(p.productName).toBe("Shatter");
    expect(p.version).toBe("0.2.0");
    expect(p.build?.appId).toBe("com.blockconcepts.shatter");
    expect(p.build?.productName).toBe("Shatter");
  });

  it("uses the Shatter icon for Windows and has no update feed", () => {
    const p = pkg();
    expect(p.build?.win?.icon).toBe("electron/icons/icon.ico");
    expect(p.build).toBeDefined();
    // T11 (Planner, ISSUES 11): `publish: []` is allowed — it says "no feed" outright; without it electron-builder
    // guesses a GitHub feed from the git remote and the build crashes. Any real publish target still fails.
    const publish = (p.build as Record<string, unknown> | undefined)?.publish;
    expect(publish === undefined || (Array.isArray(publish) && publish.length === 0)).toBe(true);
    expect(p.build?.win && Object.prototype.hasOwnProperty.call(p.build.win, "publish")).toBe(false);
    expect(pkgText()).not.toMatch(/r2\.dev|electron-updater/);
  });

  it("names the installer, shortcuts and uninstaller Shatter, and nothing Collide", () => {
    const p = pkg();
    const installers = [p.build?.nsis, p.build?.nsisWeb].filter((x): x is Record<string, unknown> => x !== undefined);
    expect(installers.length).toBeGreaterThanOrEqual(1);
    expect(installers.map((i) => i.artifactName)).toContain("Shatter-Setup-${version}.exe");
    for (const i of installers) {
      if ("shortcutName" in i) expect(i.shortcutName).toBe("Shatter");
      if ("uninstallDisplayName" in i) expect(i.uninstallDisplayName).toBe("Shatter");
      if ("installerIcon" in i) expect(i.installerIcon).toBe("electron/icons/icon.ico");
    }
    expect(pkgText()).not.toMatch(/collide/i);
  });
});

describe("T1 icons", () => {
  for (const name of ["icon.png", "icon.ico", "favicon.svg"]) {
    it(`electron/icons/${name} is the design file, byte for byte`, () => {
      const file = at("electron", "icons", name);
      expect(existsSync(file)).toBe(true);
      const ours = readFileSync(file);
      expect(ours.length).toBeGreaterThan(0);
      expect(Buffer.compare(ours, readFileSync(join(designIcons, name)))).toBe(0);
    });
  }

  it("index.html links favicon.svg and is titled Shatter", () => {
    const html = readFileSync(at("index.html"), "utf8");
    const links = [...html.matchAll(/<link\b[^>]*\brel="[^"]*\bicon\b[^"]*"[^>]*>/g)].map((m) => m[0]);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatch(/href="[^"]*favicon\.svg"/);
    expect(html).toMatch(/<title>Shatter<\/title>/);
  });
});

describe("T1 ShatterMark", () => {
  const source = () => readFileSync(at("src", "ds", "ShatterMark.tsx"), "utf8");
  const designD = () => {
    const d = /\sd="([^"]+)"/.exec(readFileSync(join(designIcons, "shatter-mark.svg"), "utf8"));
    if (!d) throw new Error("design/icons/shatter-mark.svg has no path data");
    return d[1];
  };

  it("is an inline svg painted with currentColor", () => {
    const src = source();
    expect(src).toMatch(/<svg\b/);
    expect(src).toMatch(/fill=["{]+\s*["']?currentColor["']?/);
    expect(src).toMatch(/viewBox=["{]+\s*["']?0 0 64 64["']?/);
    expect(src).toContain('data-testid="shatter-mark"');
    expect(src).not.toMatch(/<img\b/);
  });

  it("has the path data of design/icons/shatter-mark.svg, unchanged", () => {
    expect(source()).toContain(designD());
  });
});

describe("T1 no Collide in the UI strings", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) return files(p);
      return /\.(ts|tsx)$/.test(n) && !/\.test\.(ts|tsx)$/.test(n) ? [p] : [];
    });

  // T4 (Planner decision 2026-12-11): "Collide" is allowed only in
  //   (a) the clip origin label: exactly the entry `collide: "Collide"` of an origin -> label map;
  //   (b) the Collide folders setting: "Collide folder" / "Collide folders" in its label and help text;
  //   (c) files under src/native/collide/ (the watcher of Collide's folders).
  // S2 (Planner decision, ticket S2): widened by exactly two more strings, nothing else:
  //   (d) the string literal "Open in Collide" (the Clipboard row action, and nothing longer or different);
  //   (e) the string literal "Collide" alone (the name of the tab type).
  // Any other "Collide" in src/ still fails.
  const ALLOWED_DIRS = ["src/native/collide/"];
  const ALLOWED_STRINGS = ['collide: "Collide"', '"Open in Collide"', "'Open in Collide'", '"Collide"', "'Collide'"];

  /** The lines of `source` with a user-visible "Collide" left after comments and the allowed strings are removed. */
  const violations = (source: string): string[] =>
    source
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
      .split("\n")
      .map((l) => l.replace(/(^|[^:"'`\\])\/\/.*$/, "$1"))
      .map((l) => ALLOWED_STRINGS.reduce((acc, a) => acc.split(a).join(""), l))
      .filter((l) => /\bCollide\b(?! folders?\b)/.test(l))
      .map((l) => l.trim());

  it("src/ has no 'Collide' outside comments, the origin label, the Collide folders setting, \"Open in Collide\", the tab type name \"Collide\" and src/native/collide/", () => {
    const found: string[] = [];
    for (const f of files(at("src"))) {
      if (ALLOWED_DIRS.some((d) => f.slice(appDir.length).replace(/\\/g, "/").startsWith(d))) continue;
      const rel = f.slice(appDir.length);
      violations(readFileSync(f, "utf8")).forEach((l) => found.push(`${rel}: ${l}`));
    }
    expect(found).toEqual([]);
  });

  it("the rule stays strict: only exactly \"Open in Collide\" and the tab type name \"Collide\" pass (S2)", () => {
    // allowed
    expect(violations('<button aria-label="Open in Collide">')).toEqual([]);
    expect(violations('const label = "Open in Collide";')).toEqual([]);
    expect(violations('const TAB_TYPE = "Collide";')).toEqual([]);
    expect(violations("// Collide is only named in a comment")).toEqual([]);
    expect(violations('<p>Collide folders are set in Settings</p>')).toEqual([]);
    // still refused: any other user-visible Collide
    for (const bad of [
      '"Open in Collide now"',
      '"open in Collide"',
      '"Open in Collide tab"',
      '"Collide tab"',
      '"Save to Collide"',
      '"Collide opened"',
      "`Opened in Collide`",
      "<p>Collide could not open this file</p>",
      '<button title="Open it in Collide">',
    ]) {
      expect(violations(bad), bad).not.toEqual([]);
    }
  });
});
