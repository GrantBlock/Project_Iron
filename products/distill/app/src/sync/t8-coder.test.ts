// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// Coder tests (Hrongar) for T8: the merge on the conflict window's fixture, larger notes, and the diff itself.
import { describe, expect, it } from "vitest";
import { diffLines, merge3, splitLines } from "./merge";
import * as F from "../../test/t8-fixtures";

describe("merge3 on the window's fixture (design screen 7)", () => {
  it("two changes do not overlap, the target speed does; each pick gives the fixture's merged text", () => {
    const r = merge3(F.WIN_BASE, F.WIN_MINE, F.WIN_THEIRS);
    expect([r.overlaps, r.nonOverlapping]).toEqual([1, 2]);
    expect(r.text(["mine"])).toBe(F.WIN_MERGED_MINE);
    expect(r.text()).toBe(F.WIN_MERGED_THEIRS);
    expect(r.text(["both"])).toBe(F.WIN_MERGED_BOTH);
  });
});

describe("diffLines", () => {
  it("applying the hunks to the base gives the other side, on random edits of a long note", () => {
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
    for (let round = 0; round < 50; round++) {
      const a = Array.from({ length: 200 }, (_, i) => `line ${i % 37}\n`);
      const b = [...a];
      for (let e = 0; e < 10; e++) {
        const at = rnd(b.length + 1);
        const kind = rnd(3);
        if (kind === 0) b.splice(at, 0, `new ${round}-${e}\n`);
        else if (kind === 1 && b.length) b.splice(at, 1);
        else if (b.length) b[Math.min(at, b.length - 1)] = `changed ${e}\n`;
      }
      const hunks = diffLines(a, b);
      const out: string[] = [];
      let p = 0;
      for (const h of hunks) {
        out.push(...a.slice(p, h.b0), ...b.slice(h.s0, h.s1));
        p = h.b1;
      }
      out.push(...a.slice(p));
      expect(out.join("")).toBe(b.join(""));
    }
  });
  it("splitLines keeps every line end", () => {
    expect(splitLines("a\r\nb\nc")).toEqual(["a\r\n", "b\n", "c"]);
    expect(splitLines("")).toEqual([]);
  });
});
