// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { DEMO_FLAG, demoEnabled, demoStartUrl, joltDemoOf } from "./demo";
import { fakesEnabled } from "./shell";
import { showDemoBadge } from "../shell/demo";

// T10 (ISSUES 26): the demo flavour's gating. Fakes run in a packaged app only when it is the demo build AND launched
// with --jolt-demo or JOLT_DEMO=1; a normal build never carries them.

const requireHere = createRequire(import.meta.url);
type Build = { files: string[]; nsis: Record<string, unknown>; publish?: unknown; extraMetadata?: Record<string, unknown> } & Record<string, unknown>;
const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string>; build: Build; joltDemo?: unknown };
const demoConfig = requireHere("../../electron-builder.demo.cjs") as Build;
const main = readFileSync(new URL("../../electron/main.cjs", import.meta.url), "utf8");

describe("demoEnabled", () => {
  it("is true only packaged, in the demo build, with --jolt-demo or JOLT_DEMO=1", () => {
    expect(demoEnabled(true, true, ["jolt", DEMO_FLAG], {})).toBe(true);
    expect(demoEnabled(true, true, ["jolt"], { JOLT_DEMO: "1" })).toBe(true);
  });

  it("is false in a normal packaged build, whatever the switch or env", () => {
    expect(demoEnabled(true, undefined, ["jolt", DEMO_FLAG], { JOLT_DEMO: "1" })).toBe(false);
    expect(demoEnabled(true, false, ["jolt", DEMO_FLAG], {})).toBe(false);
    expect(demoEnabled(true, "true", ["jolt", DEMO_FLAG], {})).toBe(false);
    expect(demoEnabled(true, 1, ["jolt"], { JOLT_DEMO: "1" })).toBe(false);
  });

  it("is false in the demo build without the switch, or with a near miss", () => {
    expect(demoEnabled(true, true, ["jolt"], {})).toBe(false);
    expect(demoEnabled(true, true, ["jolt", "--jolt-demo=1", "--Jolt-Demo", "jolt-demo"], {})).toBe(false);
    expect(demoEnabled(true, true, ["jolt"], { JOLT_DEMO: "yes" })).toBe(false);
    expect(demoEnabled(true, true, ["jolt"], { JOLT_DEMO: "true" })).toBe(false);
    expect(demoEnabled(true, true, ["jolt"], { JOLT_FAKES: "1" })).toBe(false);
  });

  it("is false unpackaged (JOLT_FAKES=1 is the way there), and JOLT_DEMO never turns on fakesEnabled", () => {
    expect(demoEnabled(false, true, ["electron", ".", DEMO_FLAG], { JOLT_DEMO: "1" })).toBe(false);
    expect(fakesEnabled(true, { JOLT_DEMO: "1", JOLT_FAKES: "1" })).toBe(false);
    expect(fakesEnabled(false, { JOLT_DEMO: "1" })).toBe(false);
  });
});

describe("demo start URL and badge", () => {
  it("adds only ?demo=1 to the start URL", () => {
    expect(demoStartUrl("jolt://app/")).toBe("jolt://app/?demo=1");
    expect(demoStartUrl("jolt://app/?picker=x#y")).toBe("jolt://app/?demo=1");
  });

  it("reads joltDemo from a package.json and never throws", () => {
    expect(joltDemoOf({ joltDemo: true })).toBe(true);
    expect(joltDemoOf({ name: "jolt" })).toBeUndefined();
    expect(joltDemoOf(null)).toBeUndefined();
    expect(joltDemoOf("joltDemo")).toBeUndefined();
  });

  it("shows the badge only in the desktop app with demo=1", () => {
    expect(showDemoBadge("?demo=1", true)).toBe(true);
    expect(showDemoBadge("?demo=1", false)).toBe(false);
    expect(showDemoBadge("", true)).toBe(false);
    expect(showDemoBadge("?demo=0", true)).toBe(false);
    expect(showDemoBadge("?picker=abc", true)).toBe(false);
  });
});

describe("build flavours", () => {
  it("dist and dist:offline use the fake-free package.json build", () => {
    expect(pkg.scripts.dist).toBe("pnpm build && electron-builder --win nsis portable --x64");
    expect(pkg.scripts["dist:offline"]).toContain("-c.nsis.artifactName=Jolt-Setup-${version}-offline.exe");
    expect(pkg.scripts["dist:offline"]).not.toContain("--config");
    expect(pkg.build.files).toContain("!dist-electron/fakes.cjs");
    expect(pkg.build.extraMetadata).toBeUndefined();
    expect(pkg.joltDemo).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(pkg.build, "publish")).toBe(false);
  });

  it("dist:offline:demo keeps the fakes, marks the package as the demo build and names its installer -offline-demo", () => {
    expect(pkg.scripts["dist:offline:demo"]).toBe("pnpm build && electron-builder --win nsis portable --x64 --config electron-builder.demo.cjs");
    expect(demoConfig.files).not.toContain("!dist-electron/fakes.cjs");
    expect(demoConfig.files).toEqual(pkg.build.files.filter((f) => f !== "!dist-electron/fakes.cjs"));
    expect(demoConfig.extraMetadata).toEqual({ joltDemo: true });
    expect(demoConfig.nsis.artifactName).toBe("Jolt-Setup-${version}-offline-demo.exe");
    expect(Object.prototype.hasOwnProperty.call(demoConfig, "publish")).toBe(false);
    const without = (b: Record<string, unknown>) => Object.fromEntries(Object.entries(b).filter(([k]) => !["appId", "productName", "files", "nsis", "portable", "extraFiles", "afterAllArtifactBuild", "extraMetadata"].includes(k)));
    expect(without(demoConfig)).toEqual(without(pkg.build));
    expect({ ...demoConfig.nsis, artifactName: pkg.build.nsis.artifactName }).toEqual(pkg.build.nsis);
  });

  it("build fix (Grant 2026-12-16): the demo also builds a portable Jolt-Demo-<version>-portable.exe", () => {
    expect((demoConfig.portable as Record<string, unknown>).artifactName).toBe("Jolt-Demo-${version}-portable.exe");
    expect((pkg.build.portable as Record<string, unknown>).artifactName).toBe("Jolt-${version}-portable.exe");
  });

  it("build fix (Grant 2026-12-16): 'Jolt Demo.cmd' starts the demo with --jolt-demo, installed and beside the portable exe", () => {
    const cmd = readFileSync(new URL("../../build/Jolt Demo.cmd", import.meta.url), "utf8");
    expect(cmd).toContain(`"%~dp0Jolt Demo.exe" ${DEMO_FLAG}`);
    expect(cmd).toContain(`"%~dp0Jolt-Demo-*-portable.exe"`);
    expect(cmd).toContain(`"%%~ff" ${DEMO_FLAG}`);
    expect(cmd).toMatch(/\r\n/); // Windows line endings
    expect(demoConfig.extraFiles).toEqual([{ from: "build", to: ".", filter: ["Jolt Demo.cmd"] }]);
    expect(typeof demoConfig.afterAllArtifactBuild).toBe("function");
    expect(pkg.build.extraFiles).toBeUndefined();
  });

  it("main.cjs reads joltDemo only packaged and gates the fakes on demoEnabled", () => {
    expect(main).toMatch(/native\.demoEnabled\(app\.isPackaged, readJoltDemo\(\), process\.argv, process\.env\)/);
    expect(main).toMatch(/function readJoltDemo\(\) \{\n\s+if \(!app\.isPackaged\) return undefined;/);
    expect(main).toMatch(/const useFakes = useFakesDev \|\| demo;/);
  });
});
