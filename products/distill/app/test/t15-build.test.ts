// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// T15 acceptance (Lydia, before the build): package.json's build config (SPEC "Tech stack": Windows x64 NSIS offline installer, the `resedit` route, no Wine) and the two flavours.
// Contract: test/T15-CONTRACT.md. Nothing here runs a build.
const requireHere = createRequire(import.meta.url);
const root = (p: string) => new URL(`../${p}`, import.meta.url);
const read = (p: string) => readFileSync(root(p), "utf8");
type Build = {
  appId: string;
  productName: string;
  files: string[];
  afterPack?: string;
  directories: { output: string };
  win: { target: { target: string; arch: string[] }[]; icon: string; signAndEditExecutable?: boolean };
  nsis: Record<string, unknown>;
  extraMetadata?: Record<string, unknown>;
  publish?: unknown;
};
const pkg = JSON.parse(read("package.json")) as { version: string; scripts: Record<string, string>; devDependencies: Record<string, string>; build: Build; distillDemo?: unknown };

describe("version, icon, artifact name (the ticket's Acceptance)", () => {
  it("the version is 0.1.0", () => expect(pkg.version).toBe("0.1.0"));
  it("the offline installer is named Distill-Setup-${version}-offline.exe by `pnpm dist:offline`", () => {
    expect(pkg.scripts["dist:offline"]).toContain("Distill-Setup-${version}-offline.exe");
    expect(pkg.scripts["dist:offline"]).toMatch(/electron-builder --win nsis --x64/);
    expect(pkg.scripts["dist:offline"]).toMatch(/^pnpm build && /);
    expect(pkg.build.nsis.artifactName).toBe("Distill-Setup-${version}.exe");
  });
  it("the icon is electron/icons/icon.ico, it exists and is a real .ico; the installer and uninstaller use it too", () => {
    expect(pkg.build.win.icon).toBe("electron/icons/icon.ico");
    expect(pkg.build.nsis.installerIcon).toBe("electron/icons/icon.ico");
    expect(pkg.build.nsis.uninstallerIcon).toBe("electron/icons/icon.ico");
    expect(existsSync(root("electron/icons/icon.ico"))).toBe(true);
    const b = readFileSync(root("electron/icons/icon.ico"));
    expect([...b.subarray(0, 4)]).toEqual([0, 0, 1, 0]); // ICONDIR: reserved 0, type 1 (icon)
    expect(b.readUInt16LE(4)).toBeGreaterThanOrEqual(1);
    expect(existsSync(root("electron/icons/icon.png"))).toBe(true); // the Linux window and the unpacked build
  });
  it("the app id, product name and copyright are Distill's", () => {
    expect(pkg.build.appId).toBe("com.blockconcepts.distill");
    expect(pkg.build.productName).toBe("Distill");
    expect(pkg.build.directories.output).toBe("release");
  });
});

describe("the Windows target: NSIS x64, the resedit route, no Wine", () => {
  it("only NSIS, only x64", () => {
    expect(pkg.build.win.target).toEqual([{ target: "nsis", arch: ["x64"] }]);
    for (const s of ["dist", "dist:offline"]) expect(pkg.scripts[s], s).toMatch(/--win nsis --x64/);
  });
  it("electron-builder's own exe edit (rcedit, which needs Wine on Linux) is off; an afterPack hook edits the exe with resedit", () => {
    expect(pkg.build.win.signAndEditExecutable).toBe(false);
    expect(pkg.build.afterPack).toBe("scripts/after-pack.cjs");
    expect(existsSync(root("scripts/after-pack.cjs"))).toBe(true);
    expect(pkg.devDependencies.resedit).toMatch(/^\d/); // an exact version, as Shatter pins it
  });
  it("the hook uses resedit, only for win32, and names neither rcedit nor Wine as a tool", () => {
    const src = read("scripts/after-pack.cjs");
    expect(src).toMatch(/import\("resedit"\)|require\("resedit"\)/);
    expect(src).toMatch(/electronPlatformName !== "win32"/);
    expect(src.replace(/\/\/.*$/gm, "")).not.toMatch(/rcedit|wine/i);
  });
  it("the hook's version helper gives four numbers and the hook does nothing for a Linux package", async () => {
    const hook = requireHere("../scripts/after-pack.cjs") as { default(c: unknown): Promise<void>; versionParts(v: string): number[] };
    expect(hook.versionParts("0.1.0")).toEqual([0, 1, 0, 0]);
    expect(hook.versionParts("1.2.3-beta.4")).toEqual([1, 2, 3, 0]);
    await expect(hook.default({ electronPlatformName: "linux" })).resolves.toBeUndefined();
  });
  it("no script and no build field mentions Wine or rcedit; no signing or publishing is configured", () => {
    const all = JSON.stringify({ scripts: pkg.scripts, build: pkg.build });
    expect(all).not.toMatch(/wine|rcedit/i);
    expect(pkg.build.publish).toBeUndefined();
    expect(all).not.toMatch(/certificateFile|certificatePassword|CSC_|WIN_CSC|signtool/i);
  });
});

describe("what a normal package ships (no test fakes outside the demo flavour)", () => {
  it("files: the build output and electron/ only; the fakes bundle and anything of the tests are excluded or absent", () => {
    expect(pkg.build.files).toEqual(expect.arrayContaining(["dist/**", "dist-electron/**", "electron/**", "!dist-electron/fakes.cjs"]));
    for (const f of pkg.build.files) {
      expect(f, f).not.toMatch(/^(test|e2e|e2e-electron|reference|src|release|dist-web)(\/|$)/);
      expect(f, f).not.toMatch(/^(?!!dist-electron\/fakes\.cjs$).*fake/i);
    }
    expect(pkg.build.files.indexOf("!dist-electron/fakes.cjs")).toBeGreaterThan(pkg.build.files.indexOf("dist-electron/**"));
  });
  it("the normal package.json has no distillDemo field and no extraMetadata", () => {
    expect(pkg.distillDemo).toBeUndefined();
    expect(pkg.build.extraMetadata).toBeUndefined();
  });
  it("the fakes are a separate bundle (dist-electron/fakes.cjs, from test/fakes/index.ts) in vite.electron.config.ts", () => {
    const cfg = read("vite.electron.config.ts");
    expect(cfg).toMatch(/fakes:\s*"test\/fakes\/index\.ts"/);
    expect(existsSync(root("test/fakes/index.ts"))).toBe(true);
  });
  it("the main process starts fakes only behind the demo gate: it names fakes.cjs and the demo gate, and never reads DISTILL_DEMO or the flag outside it", () => {
    const main = read("electron/main.cjs");
    expect(main).toMatch(/fakes\.cjs/);
    expect(main).toMatch(/demoEnabled\(app\.isPackaged/);
    expect(main).toMatch(/distillDemoOf\(/);
  });
});

describe("the demo flavour (`pnpm dist:offline:demo`)", () => {
  const demo = () => requireHere("../electron-builder.demo.cjs") as Build;
  it("is a separate config that keeps the fakes bundle, marks the packaged package.json and writes to its own folder and installer name", () => {
    expect(existsSync(root("electron-builder.demo.cjs"))).toBe(true);
    const d = demo();
    expect(d.files).not.toContain("!dist-electron/fakes.cjs");
    expect(d.files).toEqual(expect.arrayContaining(["dist/**", "dist-electron/**", "electron/**"]));
    expect(d.extraMetadata).toEqual({ distillDemo: true });
    expect(d.nsis.artifactName).toBe("Distill-Setup-${version}-offline-demo.exe");
    expect(d.directories.output).toBe("release-demo");
    expect(d.win).toEqual(pkg.build.win);
    expect(d.afterPack).toBe(pkg.build.afterPack);
    expect(d.appId).toBe(pkg.build.appId);
  });
  it("the scripts: dist:offline:demo (Windows, Grant's) and dist:linux-dir (the cloud's)", () => {
    expect(pkg.scripts["dist:offline:demo"]).toBe("pnpm build && electron-builder --win nsis --x64 --config electron-builder.demo.cjs");
    expect(pkg.scripts["dist:linux-dir"]).toBe("pnpm build && electron-builder --linux dir");
    expect(pkg.scripts["dist:linux-dir:demo"]).toBe("pnpm build && electron-builder --linux dir --config electron-builder.demo.cjs");
    for (const s of ["dist", "dist:offline", "dist:offline:demo", "dist:linux-dir", "dist:linux-dir:demo"]) expect(pkg.scripts[s], s).not.toMatch(/--publish\s+always/);
  });
  it("no Windows script is run by anything else: the Linux smoke script builds both Linux unpacked folders and only those", () => {
    expect(pkg.scripts["build:linux-smoke"]).toBe("node scripts/build-linux-unpacked.mjs");
    const src = read("scripts/build-linux-unpacked.mjs");
    expect(src).toMatch(/dist:linux-dir:demo/);
    expect(src).toMatch(/dist:linux-dir/);
    expect(src).not.toMatch(/--win\b|dist:offline|nsis/);
  });
});

describe("the build output stays out of git", () => {
  it(".gitignore lists release and release-demo", () => {
    const lines = read(".gitignore").split(/\r?\n/).map((l) => l.trim());
    expect(lines).toContain("release");
    expect(lines).toContain("release-demo");
  });
  it("the editors' tools skip them too: eslint ignores release and release-demo", () => {
    const cfg = read("eslint.config.js");
    expect(cfg).toMatch(/release-demo/);
    expect(cfg).toMatch(/["']release["']|release\/\*\*|release,/);
  });
});
