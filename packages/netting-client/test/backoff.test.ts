// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { backoffDelay, BACKOFF_BASE_MS, BACKOFF_CAP_MS } from "../src/index";

// (A) "Equal jitter", as in Hoard's draft: ceil = min(60 s, 1 s * 2^attempt); delay = ceil * (0.5 + 0.5 * random()).
describe("NT02 netting-client: backoff", () => {
  it("base 1 s, cap 60 s", () => {
    expect(BACKOFF_BASE_MS).toBe(1000);
    expect(BACKOFF_CAP_MS).toBe(60_000);
  });
  it("with the top of the jitter range the delays are 1, 2, 4, 8, 16, 32, 60, 60 s", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 20].map((a) => backoffDelay(a, () => 1))).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
  });
  it("jitter keeps each delay between half the ceiling and the ceiling, and differs between draws", () => {
    for (let a = 0; a < 10; a++) {
      const ceil = backoffDelay(a, () => 1);
      expect(backoffDelay(a, () => 0)).toBe(ceil / 2);
      for (const r of [0.1, 0.5, 0.9]) {
        const d = backoffDelay(a, () => r);
        expect(d).toBeGreaterThanOrEqual(ceil / 2);
        expect(d).toBeLessThanOrEqual(ceil);
      }
    }
    expect(backoffDelay(3, () => 0.2)).not.toBe(backoffDelay(3, () => 0.8));
  });
  it("never exceeds 60 s, never goes below 0.5 s, and survives odd input", () => {
    for (const a of [-1, 0, 1.5, 99, 1e9, NaN, Infinity]) {
      const d = backoffDelay(a, Math.random);
      expect(d).toBeGreaterThanOrEqual(500);
      expect(d).toBeLessThanOrEqual(60_000);
    }
    expect(backoffDelay(0, () => NaN)).toBeGreaterThanOrEqual(500);
  });
});
