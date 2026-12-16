// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COLLIDE_PIN, pinMismatch } from "./pinned";

// S2 acceptance (Lydia, written before the code): the pinned Collide version (R14, Frag D23). Contract: ../../../tickets/S2-CONTRACT.md section 1.
// A Collide update reaches Shatter only through a deliberate bump of src/collide/pinned.ts with its own test run: this file is the gate.

const collideVersion = (JSON.parse(readFileSync(new URL("../../../../collide/app/package.json", import.meta.url), "utf8")) as { version: string }).version;

describe("S2 pinned Collide version", () => {
  it("the pin is Collide's package.json version today (a mismatch fails here)", () => {
    expect(COLLIDE_PIN.version, "Collide changed: bump src/collide/pinned.ts on purpose, with its own test run").toBe(collideVersion);
    expect(pinMismatch(COLLIDE_PIN.version, collideVersion)).toBeNull();
  });

  it("the pin is a plain x.y.z version string", () => {
    expect(COLLIDE_PIN.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("pinMismatch: equal versions give null", () => {
    expect(pinMismatch("0.1.2", "0.1.2")).toBeNull();
  });

  it("pinMismatch with a fake: a different Collide version gives a message naming both and the fix", () => {
    for (const actual of ["0.1.3", "0.2.0", "1.0.0", "0.1.1"]) {
      const m = pinMismatch("0.1.2", actual);
      expect(m, actual).not.toBeNull();
      expect(m).toContain("0.1.2");
      expect(m).toContain(actual);
      expect(m).toMatch(/pinned/i);
    }
  });

  it("pinMismatch: no leniency for a missing, empty or prefixed version", () => {
    for (const actual of ["", "0.1", "0.1.2-beta", "v0.1.2", " 0.1.2"]) expect(pinMismatch("0.1.2", actual), JSON.stringify(actual)).not.toBeNull();
  });
});
