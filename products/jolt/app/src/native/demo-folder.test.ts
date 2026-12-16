// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { DEMO_FLAG, demoEnabled } from "./demo";
import * as demoModule from "./demo";
import * as native from "./index";

// R2-4 / T12 (ISSUES 26, Grant 2026-12-14): the demo installer flavour has its own appId and user-data folder
// "Jolt Demo" (%APPDATA%\Jolt Demo), so it never reads or writes the real app's settings, cache or tokens. The real app
// stays "Jolt". Contract: test/R2-4-CONTRACT.md. These tests fail until Hrongar builds R2-4.

const requireHere = createRequire(import.meta.url);
type Build = { appId?: string; productName?: string; nsis: Record<string, unknown>; extraMetadata?: Record<string, unknown> } & Record<string, unknown>;
const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { build: Build };
const demoConfig = requireHere("../../electron-builder.demo.cjs") as Build;
const main = readFileSync(new URL("../../electron/main.cjs", import.meta.url), "utf8");

type UserDataName = (o: { packaged: boolean; joltDemo: unknown; argv: readonly string[]; env: Record<string, string | undefined> }) => string;
const userDataName = (demoModule as unknown as { userDataName?: UserDataName }).userDataName as UserDataName;

describe("demo config and real config (appId, productName)", () => {
  it("the real build keeps appId com.blockconcepts.jolt and productName Jolt", () => {
    expect(pkg.build.appId).toBe("com.blockconcepts.jolt");
    expect(pkg.build.productName).toBe("Jolt");
  });

  it("the demo config has productName 'Jolt Demo' and its own appId", () => {
    expect(demoConfig.productName).toBe("Jolt Demo");
    expect(typeof demoConfig.appId).toBe("string");
    expect(demoConfig.appId).not.toBe(pkg.build.appId);
    expect(demoConfig.appId).toMatch(/^[A-Za-z0-9.-]+$/);
    expect((demoConfig.appId ?? "").toLowerCase()).toContain("demo");
  });

  it("the demo config keeps the T10 flavour: demo marker, fakes kept, own installer name", () => {
    expect(demoConfig.extraMetadata).toEqual({ joltDemo: true });
    expect(demoConfig.files).not.toContain("!dist-electron/fakes.cjs");
    expect(String(demoConfig.nsis.artifactName)).toContain("-offline-demo.exe");
  });
});

describe("userDataName", () => {
  it("is exported from demo.ts and from the native index", () => {
    expect(typeof userDataName).toBe("function");
    expect(typeof (native as unknown as { userDataName?: unknown }).userDataName).toBe("function");
  });

  it("is 'Jolt Demo' only when the demo flavour is packaged", () => {
    expect(userDataName({ packaged: true, joltDemo: true, argv: ["jolt"], env: {} })).toBe("Jolt Demo");
  });

  it("does not depend on the --jolt-demo switch or JOLT_DEMO: the demo flavour never touches the real folder", () => {
    expect(userDataName({ packaged: true, joltDemo: true, argv: ["jolt", DEMO_FLAG], env: { JOLT_DEMO: "1" } })).toBe("Jolt Demo");
    expect(userDataName({ packaged: true, joltDemo: true, argv: [], env: { JOLT_DEMO: "yes" } })).toBe("Jolt Demo");
  });

  it("is 'Jolt' for a normal packaged build, whatever the switch or env", () => {
    expect(userDataName({ packaged: true, joltDemo: undefined, argv: ["jolt", DEMO_FLAG], env: { JOLT_DEMO: "1" } })).toBe("Jolt");
    expect(userDataName({ packaged: true, joltDemo: false, argv: ["jolt"], env: {} })).toBe("Jolt");
  });

  it("is 'Jolt' for near misses of the demo marker (only exactly true counts, as demoEnabled)", () => {
    for (const joltDemo of ["true", 1, "1", null, {}, []]) {
      expect(userDataName({ packaged: true, joltDemo, argv: ["jolt", DEMO_FLAG], env: { JOLT_DEMO: "1" } })).toBe("Jolt");
    }
  });

  it("is 'Jolt' unpackaged, even with the demo marker and switch", () => {
    expect(userDataName({ packaged: false, joltDemo: true, argv: ["electron", ".", DEMO_FLAG], env: { JOLT_DEMO: "1", JOLT_FAKES: "1" } })).toBe("Jolt");
  });

  it("is a plain folder name: no path separators, never empty", () => {
    for (const joltDemo of [true, undefined]) {
      const n = userDataName({ packaged: true, joltDemo, argv: [], env: {} });
      expect(n.length).toBeGreaterThan(0);
      expect(n).not.toMatch(/[\\/]/);
    }
  });
});

describe("T10 truth table stays", () => {
  it("demoEnabled is unchanged by the folder rule", () => {
    expect(demoEnabled(true, true, ["jolt", DEMO_FLAG], {})).toBe(true);
    expect(demoEnabled(true, true, ["jolt"], {})).toBe(false);
    expect(demoEnabled(true, undefined, ["jolt", DEMO_FLAG], { JOLT_DEMO: "1" })).toBe(false);
    expect(demoEnabled(false, true, ["electron", DEMO_FLAG], { JOLT_DEMO: "1" })).toBe(false);
  });
});

describe("electron/main.cjs wiring", () => {
  const at = (re: RegExp): number => main.search(re);

  it("calls native.userDataName with the packaged state, the package.json marker, argv and env", () => {
    expect(main).toMatch(/native\.userDataName\(\s*\{[^}]*packaged:\s*app\.isPackaged[^}]*\}\s*\)/s);
    const call = main.match(/native\.userDataName\(\s*\{([^}]*)\}\s*\)/s)?.[1] ?? "";
    expect(call).toContain("readJoltDemo()");
    expect(call).toContain("process.argv");
    expect(call).toContain("process.env");
  });

  it("sets the userData path from that name with app.setPath", () => {
    expect(main).toMatch(/app\.setPath\(\s*["']userData["']\s*,/);
    const setLine = main.slice(at(/app\.setPath\(\s*["']userData["']/)).split("\n")[0];
    expect(setLine).toMatch(/appData/);
  });

  it("sets the path before any settings or explorer read, and before whenReady", () => {
    const set = at(/app\.setPath\(\s*["']userData["']/);
    expect(set).toBeGreaterThan(-1);
    for (const re of [/app\.whenReady\(/, /native\.createSettings\(/, /native\.createExplorerStore\(/, /app\.getPath\(\s*["']userData["']\s*\)/]) {
      const use = at(re);
      expect(use, String(re)).toBeGreaterThan(-1);
      expect(set, `setPath before ${re}`).toBeLessThan(use);
    }
  });

  it("sets the path before the first use of the single-instance lock or session data, if the file has one", () => {
    const set = at(/app\.setPath\(\s*["']userData["']/);
    for (const re of [/requestSingleInstanceLock\(/, /session\.defaultSession/, /app\.setPath\(\s*["']sessionData["']/]) {
      const use = at(re);
      if (use > -1) expect(set, String(re)).toBeLessThan(use);
    }
  });
});
