// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { merge3 } from "../src/sync/merge";

// T8 round 2 (Lydia, before the code): review r1 nit 4 / question 2, Planner (A) choice (b): hunks that touch (edits on neighbouring lines, or an
// insert or delete at the edge of the other side's change) are an overlap and are asked, not merged silently. One base line between two
// changes keeps them apart. Contract: test/T8-CONTRACT.md "Round 2". The existing t8-merge.test.ts is untouched.
const L = (...lines: string[]) => lines.join("\n") + "\n";
const BASE = L("# Plan", "", "Pull nameplate data.", "Order UHMW wear strip.", "Book the install window.", "", "Target speed 38 ft/min.", "Guide gap 11-1/4 in.");
const ORDER = "Order UHMW wear strip.";
const BOOK = "Book the install window.";

describe("merge3: adjacent changes are asked (A)", () => {
  it("edits on neighbouring lines are one overlap holding both lines of each version", () => {
    const mine = BASE.replace(ORDER, "Order UHMW wear strip, 30 ft.");
    const theirs = BASE.replace(BOOK, "Book the install window Dec 28.");
    const r = merge3(BASE, mine, theirs);
    expect(r.overlaps).toBe(1);
    expect(r.nonOverlapping).toBe(0);
    expect(r.segments.filter((s) => s.kind === "overlap")).toEqual([
      { kind: "overlap", index: 0, base: `${ORDER}\n${BOOK}\n`, mine: `Order UHMW wear strip, 30 ft.\n${BOOK}\n`, theirs: `${ORDER}\nBook the install window Dec 28.\n` },
    ]);
    expect(r.text(["mine"])).toBe(mine);
    expect(r.text(["theirs"])).toBe(theirs);
    expect(r.text()).toBe(theirs);
  });

  it("the other way round (theirs edits the earlier line) is the same", () => {
    const mine = BASE.replace(BOOK, "Book the install window Dec 28.");
    const theirs = BASE.replace(ORDER, "Order UHMW wear strip, 30 ft.");
    const r = merge3(BASE, mine, theirs);
    expect(r.overlaps).toBe(1);
    expect(r.text(["mine"])).toBe(mine);
    expect(r.text(["theirs"])).toBe(theirs);
  });

  it("an insert right after the other side's edited line, and one right before it, are overlaps", () => {
    const edit = BASE.replace(ORDER, "Order UHMW wear strip, 30 ft.");
    const after = BASE.replace(`${ORDER}\n`, `${ORDER}\nConfirm the frame size.\n`);
    const before = BASE.replace(`${ORDER}\n`, `Confirm the frame size.\n${ORDER}\n`);
    for (const theirs of [after, before]) {
      const r = merge3(BASE, edit, theirs);
      expect(r.overlaps).toBe(1);
      expect(r.nonOverlapping).toBe(0);
      expect(r.text(["mine"])).toBe(edit);
      expect(r.text(["theirs"])).toBe(theirs);
      const flipped = merge3(BASE, theirs, edit);
      expect(flipped.overlaps).toBe(1);
      expect(flipped.text(["theirs"])).toBe(edit);
    }
  });

  it("a deleted line next to an edited line is an overlap", () => {
    const mine = BASE.replace(`${BOOK}\n`, "");
    const theirs = BASE.replace(ORDER, "Order UHMW wear strip, 30 ft.");
    const r = merge3(BASE, mine, theirs);
    expect(r.overlaps).toBe(1);
    expect(r.text(["mine"])).toBe(mine);
    expect(r.text(["theirs"])).toBe(theirs);
  });

  it("an adjacent pair is one overlap and a distant change stays pre-filled in every pick", () => {
    const mine = BASE.replace(ORDER, "Order UHMW wear strip, 30 ft.").replace("Guide gap 11-1/4 in.", "Guide gap 11-1/2 in.");
    const theirs = BASE.replace(BOOK, "Book the install window Dec 28.");
    const r = merge3(BASE, mine, theirs);
    expect([r.overlaps, r.nonOverlapping]).toEqual([1, 1]);
    for (const p of ["mine", "theirs", "both"] as const) expect(r.text([p])).toContain("Guide gap 11-1/2 in.\n");
  });

  it("one unchanged line between the two changes keeps them apart (still merged without asking)", () => {
    const mine = BASE.replace("Pull nameplate data.", "Pull nameplate data, Line 3.");
    const theirs = BASE.replace(BOOK, "Book the install window Dec 28.");
    const r = merge3(BASE, mine, theirs);
    expect([r.overlaps, r.nonOverlapping]).toEqual([0, 2]);
    expect(r.text()).toBe(BASE.replace("Pull nameplate data.", "Pull nameplate data, Line 3.").replace(BOOK, "Book the install window Dec 28."));
  });

  it("the same change on both sides next to each other is still applied once, no question", () => {
    const both = BASE.replace(ORDER, "Order UHMW wear strip, 30 ft.");
    expect(merge3(BASE, both, both).overlaps).toBe(0);
  });
});
