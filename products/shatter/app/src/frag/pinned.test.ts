// T8b (Lydia, written before the code): Shatter pins the Frag package it was built with (START.md D23: pinned versions, updated on
// purpose, so one app's change can't break another). Same rule as Collide's src/frag/pinned.test.ts.
//
// Contract (Hrongar): src/frag/pinned.ts exports
//   export const FRAG_PINNED_VERSION = "<packages/frag version>";    // literal string, e.g. "0.1.0"
//   export const FRAG_PINNED_HOST_API = "1.0";                        // literal string: the Host API this adapter implements
// Never import the version into pinned.ts (that would defeat the pin). Bumping packages/frag's version (or HOST_API_VERSION) fails
// these tests until Shatter's constants are changed on purpose, in the same commit, after Shatter's own suites pass with it.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FRAG_PACKAGE_VERSION, HOST_API_VERSION } from "../../../../../packages/frag";
import { FRAG_PINNED_HOST_API, FRAG_PINNED_VERSION } from "./pinned";

describe("Shatter's pinned Frag package (D23)", () => {
  it("is the version of packages/frag in this checkout, and the same Host API", () => {
    expect(FRAG_PINNED_VERSION).toBe(FRAG_PACKAGE_VERSION);
    expect(FRAG_PINNED_HOST_API).toBe(HOST_API_VERSION);
  });

  it("is a literal in pinned.ts, not computed from the package", () => {
    const source = readFileSync(resolve(__dirname, "pinned.ts"), "utf8");
    expect(source).toMatch(/FRAG_PINNED_VERSION\s*=\s*"\d+\.\d+\.\d+"/);
    expect(source).toMatch(/FRAG_PINNED_HOST_API\s*=\s*"1\.0"/);
    expect(source).not.toMatch(/from\s+["'][^"']*packages\/frag/);
  });

  it("Shatter's own version and dependencies are untouched: packages/frag is bundled from the repo, not installed", () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, "../../package.json"), "utf8")) as { version: string; dependencies: Record<string, string>; devDependencies: Record<string, string> };
    expect(pkg.version).toBe("0.1.0");
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(names.filter((n) => /frag/i.test(n))).toEqual([]);
  });
});
