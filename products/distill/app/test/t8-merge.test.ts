// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { merge3 } from "../src/sync/merge";
import { copyPathFor, trashPathFor } from "../src/sync/names";

// T8 acceptance (Lydia, before the code): the three-way merge library (PLAN.md: `diff-match-patch` or `node-diff3`, the Coder picks one) behind
// `src/sync/merge.ts`, and the file names the conflict choices produce (`src/sync/names.ts`). Contract: test/T8-CONTRACT.md. The tests only
// use these two modules, so either library passes. A change is a line-level hunk; a hunk of one side that touches no hunk of the other
// is "non overlapping" and is applied; hunks of both sides that touch the same base lines (or insert at the same point) are one overlap.
const L = (...lines: string[]) => lines.join("\n") + "\n";
const BASE = L("# Plan", "", "Pull nameplate data.", "Order UHMW wear strip.", "Book the install window.", "", "Target speed 38 ft/min.", "Guide gap 11-1/4 in.");

describe("merge3: non-overlapping changes are pre-filled", () => {
  it("nothing changed, or only one side changed: that side's text, no overlap", () => {
    expect(merge3(BASE, BASE, BASE)).toMatchObject({ overlaps: 0, nonOverlapping: 0 });
    expect(merge3(BASE, BASE, BASE).text()).toBe(BASE);
    const mine = BASE.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.");
    expect(merge3(BASE, mine, BASE).text()).toBe(mine);
    expect(merge3(BASE, BASE, mine).text()).toBe(mine);
    expect(merge3(BASE, mine, BASE)).toMatchObject({ overlaps: 0, nonOverlapping: 1 });
  });

  it("two edits on different lines: both are in the result, nothing is asked", () => {
    const mine = BASE.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.");
    const theirs = BASE.replace("Guide gap 11-1/4 in.", "Guide gap 11-1/2 in.");
    const r = merge3(BASE, mine, theirs);
    expect(r.overlaps).toBe(0);
    expect(r.nonOverlapping).toBe(2);
    expect(r.text()).toBe(BASE.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.").replace("Guide gap 11-1/4 in.", "Guide gap 11-1/2 in."));
    expect(r.segments.every((s) => s.kind === "text")).toBe(true);
    expect(r.segments.map((s) => (s.kind === "text" ? s.text : "")).join("")).toBe(r.text());
  });

  it("lines added in different places and a line deleted elsewhere all apply", () => {
    const mine = L("# Plan", "", "Pull nameplate data.", "Confirm the frame size.", "Order UHMW wear strip.", "Book the install window.", "", "Target speed 38 ft/min.", "Guide gap 11-1/4 in.");
    const theirs = L("# Plan", "", "Pull nameplate data.", "Order UHMW wear strip.", "Book the install window.", "", "Target speed 38 ft/min.");
    const r = merge3(BASE, mine, theirs);
    expect(r.overlaps).toBe(0);
    expect(r.nonOverlapping).toBe(2);
    expect(r.text()).toBe(L("# Plan", "", "Pull nameplate data.", "Confirm the frame size.", "Order UHMW wear strip.", "Book the install window.", "", "Target speed 38 ft/min."));
  });

  it("both sides made the identical change: applied once, no overlap", () => {
    const both = BASE.replace("Target speed 38 ft/min.", "Target speed 42 ft/min.");
    const r = merge3(BASE, both, both);
    expect(r.overlaps).toBe(0);
    expect(r.text()).toBe(both);
  });
});

describe("merge3: overlaps are asked, with all three versions", () => {
  const mine = BASE.replace("Target speed 38 ft/min.", "Target speed 42 ft/min at the infeed.");
  const theirs = BASE.replace("Target speed 38 ft/min.", "Target speed 36 ft/min.");

  it("the same line edited on both sides is one overlap holding base, mine and theirs", () => {
    const r = merge3(BASE, mine, theirs);
    expect(r.overlaps).toBe(1);
    expect(r.nonOverlapping).toBe(0);
    const o = r.segments.filter((s) => s.kind === "overlap");
    expect(o).toEqual([{ kind: "overlap", index: 0, base: "Target speed 38 ft/min.\n", mine: "Target speed 42 ft/min at the infeed.\n", theirs: "Target speed 36 ft/min.\n" }]);
  });

  it("the pick decides the text: mine, theirs, or both (mine's lines, then theirs'); no pick means theirs", () => {
    const r = merge3(BASE, mine, theirs);
    expect(r.text(["mine"])).toBe(mine);
    expect(r.text(["theirs"])).toBe(theirs);
    expect(r.text()).toBe(theirs);
    expect(r.text(["both"])).toBe(BASE.replace("Target speed 38 ft/min.\n", "Target speed 42 ft/min at the infeed.\nTarget speed 36 ft/min.\n"));
  });

  it("changes that do not overlap are in the result whichever way the overlap is picked", () => {
    const mine2 = mine.replace("Pull nameplate data.", "Pull nameplate data, Line 3.");
    const theirs2 = theirs.replace("Book the install window.", "Book the install window Dec 28.");
    const r = merge3(BASE, mine2, theirs2);
    expect(r.overlaps).toBe(1);
    expect(r.nonOverlapping).toBe(2);
    for (const pick of ["mine", "theirs", "both"] as const) {
      const text = r.text([pick]);
      expect(text).toContain("Pull nameplate data, Line 3.\n");
      expect(text).toContain("Book the install window Dec 28.\n");
    }
    expect(r.text(["mine"])).toContain("Target speed 42 ft/min at the infeed.\n");
    expect(r.text(["mine"])).not.toContain("36 ft/min");
    expect(r.text(["theirs"])).toContain("Target speed 36 ft/min.\n");
    expect(r.text(["theirs"])).not.toContain("42 ft/min");
  });

  it("two separate overlaps are numbered 0 and 1 in text order and picked independently", () => {
    const m = BASE.replace("Pull nameplate data.", "Pull nameplate data (mine).").replace("Guide gap 11-1/4 in.", "Guide gap 11 in (mine).");
    const t = BASE.replace("Pull nameplate data.", "Pull nameplate data (theirs).").replace("Guide gap 11-1/4 in.", "Guide gap 12 in (theirs).");
    const r = merge3(BASE, m, t);
    expect(r.overlaps).toBe(2);
    expect(r.segments.filter((s) => s.kind === "overlap").map((s) => (s.kind === "overlap" ? s.index : -1))).toEqual([0, 1]);
    expect(r.text(["mine", "theirs"])).toBe(BASE.replace("Pull nameplate data.", "Pull nameplate data (mine).").replace("Guide gap 11-1/4 in.", "Guide gap 12 in (theirs)."));
    expect(r.text(["theirs", "mine"])).toBe(BASE.replace("Pull nameplate data.", "Pull nameplate data (theirs).").replace("Guide gap 11-1/4 in.", "Guide gap 11 in (mine)."));
  });

  it("one side deleted a line the other edited: an overlap whose deleted side is empty", () => {
    const m = BASE.replace("Book the install window.\n", "");
    const t = BASE.replace("Book the install window.", "Book the install window Dec 28.");
    const r = merge3(BASE, m, t);
    expect(r.overlaps).toBe(1);
    const o = r.segments.find((s) => s.kind === "overlap");
    expect(o).toMatchObject({ mine: "", theirs: "Book the install window Dec 28.\n" });
    expect(r.text(["mine"])).toBe(m);
    expect(r.text(["theirs"])).toBe(t);
  });
});

describe("merge3: bytes", () => {
  it("CRLF text stays CRLF line for line (no bare LF appears), with and without overlaps", () => {
    const crlf = (s: string) => s.replace(/\n/g, "\r\n");
    const b = crlf(BASE);
    const m = crlf(BASE.replace("Pull nameplate data.", "Pull nameplate data, Line 3.").replace("Target speed 38 ft/min.", "Target speed 42 ft/min."));
    const t = crlf(BASE.replace("Book the install window.", "Book the install window Dec 28.").replace("Target speed 38 ft/min.", "Target speed 36 ft/min."));
    const r = merge3(b, m, t);
    expect(r.overlaps).toBe(1);
    for (const pick of ["mine", "theirs", "both"] as const) expect(r.text([pick]).replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(r.text(["mine"])).toBe(crlf(BASE.replace("Pull nameplate data.", "Pull nameplate data, Line 3.").replace("Book the install window.", "Book the install window Dec 28.").replace("Target speed 38 ft/min.", "Target speed 42 ft/min.")));
  });

  it("a missing final newline is kept as the winning side had it; unicode and empty lines are kept", () => {
    const b = "# Größe\n\nGap ½ in\n\nmiddle\n\nlast";
    const m = "# Größe\n\nGap ½ in (mine)\n\nmiddle\n\nlast";
    const t = "# Größe\n\nGap ½ in\n\nmiddle\n\nlast line, changed";
    const r = merge3(b, m, t);
    expect(r.overlaps).toBe(0);
    expect(r.text()).toBe("# Größe\n\nGap ½ in (mine)\n\nmiddle\n\nlast line, changed");
  });

  it("with no base (unknown) nothing is guessed: equal texts are clean, any difference is asked, and picking one side gives exactly that side", () => {
    expect(merge3(null, BASE, BASE)).toMatchObject({ overlaps: 0 });
    expect(merge3(null, BASE, BASE).text()).toBe(BASE);
    const mine = BASE.replace("Target speed 38 ft/min.", "Target speed 42 ft/min.");
    const theirs = BASE.replace("Guide gap 11-1/4 in.", "Guide gap 11-1/2 in.");
    const r = merge3(null, mine, theirs);
    expect(r.overlaps).toBeGreaterThanOrEqual(1);
    const all = (p: "mine" | "theirs") => Array.from({ length: r.overlaps }, () => p);
    expect(r.text(all("mine"))).toBe(mine);
    expect(r.text(all("theirs"))).toBe(theirs);
  });
});

describe("merge3: the front matter's `updated` is never asked about (A)", () => {
  const fm = (updated: string) => `---\nid: 01JF3Z8K6Q2W9X7V4T0RMB5N2A\ncreated: 2026-12-01T09:00:00.000Z\nupdated: ${updated}\n---\n`;
  const baseNote = fm("2026-12-10T09:00:00.000Z") + BASE;

  it("both sides saved, so both moved `updated`: no overlap, the later value wins, id and created stay", () => {
    const mine = fm("2026-12-14T10:00:00.000Z") + BASE.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.");
    const theirs = fm("2026-12-14T10:05:00.000Z") + BASE.replace("Guide gap 11-1/4 in.", "Guide gap 11-1/2 in.");
    const r = merge3(baseNote, mine, theirs);
    expect(r.overlaps).toBe(0);
    expect(r.nonOverlapping).toBe(2);
    expect(r.text()).toBe(fm("2026-12-14T10:05:00.000Z") + BASE.replace("Order UHMW wear strip.", "Order UHMW wear strip, 30 ft.").replace("Guide gap 11-1/4 in.", "Guide gap 11-1/2 in."));
    const other = merge3(baseNote, theirs, mine);
    expect(other.text()).toBe(r.text());
  });

  it("only mine moved `updated`: mine's value; an overlap in the body is still an overlap", () => {
    const mine = fm("2026-12-14T10:00:00.000Z") + BASE.replace("Target speed 38 ft/min.", "Target speed 42 ft/min.");
    const theirs = baseNote.replace("Target speed 38 ft/min.", "Target speed 36 ft/min.");
    const r = merge3(baseNote, mine, theirs);
    expect(r.overlaps).toBe(1);
    expect(r.text(["theirs"]).startsWith(fm("2026-12-14T10:00:00.000Z"))).toBe(true);
    expect(r.text(["theirs"])).toContain("Target speed 36 ft/min.");
  });
});

describe("names the conflict choices produce", () => {
  it("copyPathFor: `<name> (copy from <pc> <date>).md` beside the note, in its folder", () => {
    expect(copyPathFor("Conveyor retrofit.md", "pc-1", "2026-12-14", [])).toBe("Conveyor retrofit (copy from pc-1 2026-12-14).md");
    expect(copyPathFor("Projects/Pump skid notes.md", "pc-2", "2026-12-14", [])).toBe("Projects/Pump skid notes (copy from pc-2 2026-12-14).md");
    expect(copyPathFor("Conveyor retrofit.md", "pc-1", new Date("2026-12-14T23:30:00Z"), [])).toBe("Conveyor retrofit (copy from pc-1 2026-12-14).md");
  });

  it("copyPathFor: a taken name gets ` 2`, ` 3` inside the brackets part; the case of a taken name does not matter", () => {
    const first = "Conveyor retrofit (copy from pc-1 2026-12-14).md";
    expect(copyPathFor("Conveyor retrofit.md", "pc-1", "2026-12-14", [first])).toBe("Conveyor retrofit (copy from pc-1 2026-12-14 2).md");
    expect(copyPathFor("Conveyor retrofit.md", "pc-1", "2026-12-14", [first, "Conveyor retrofit (copy from pc-1 2026-12-14 2).md"])).toBe("Conveyor retrofit (copy from pc-1 2026-12-14 3).md");
    expect(copyPathFor("Conveyor retrofit.md", "pc-1", "2026-12-14", [first.toUpperCase()])).toBe("Conveyor retrofit (copy from pc-1 2026-12-14 2).md");
  });

  it("copyPathFor: a device name never adds a path separator or an illegal character to the file name", () => {
    const p = copyPathFor("Projects/N.md", "pc/1:x\\y", "2026-12-14", []);
    expect(p.startsWith("Projects/N (copy from ")).toBe(true);
    expect(p.slice("Projects/".length)).not.toMatch(/[\\/:*?"<>|]/);
    expect(p.endsWith(" 2026-12-14).md")).toBe(true);
  });

  it("trashPathFor: `.distill/trash/<date>/<path>` as a delete does; a taken one is numbered ` 2`", () => {
    expect(trashPathFor("Projects/Pump skid notes.md", "2026-12-14", [])).toBe(".distill/trash/2026-12-14/Projects/Pump skid notes.md");
    expect(trashPathFor("Conveyor retrofit.md", new Date("2026-12-14T08:00:00Z"), [".distill/trash/2026-12-14/Conveyor retrofit.md"])).toBe(".distill/trash/2026-12-14/Conveyor retrofit 2.md");
  });
});
