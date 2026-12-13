// T8a (Lydia, written before the code): Collide pins the Frag package it was built with (START.md D23: pinned versions, updated on
// purpose, so one app's change can't break another).
//
// Contract (Hrongar): src/frag/pinned.ts exports
//   export const FRAG_PINNED_VERSION = "<packages/frag version>";    // literal string, e.g. "0.1.0"
//   export const FRAG_PINNED_HOST_API = "1.0";                        // literal string: the Host API this adapter implements
// Bumping packages/frag's version (or HOST_API_VERSION) fails these tests until Collide's constants are changed on purpose, in the
// same commit, after Collide's own suites pass with the new package. Never import the version into pinned.ts (that would defeat the pin).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FRAG_PACKAGE_VERSION, HOST_API_VERSION } from "../../../../../packages/frag";
import { FRAG_PINNED_HOST_API, FRAG_PINNED_VERSION } from "./pinned";

describe("Collide's pinned Frag package (D23)", () => {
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

  it("Collide's own version is untouched: Collide 0.1.2 is not rebuilt in Run 1", () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, "../../package.json"), "utf8")) as { version: string };
    expect(pkg.version).toBe("0.1.2");
  });
});
