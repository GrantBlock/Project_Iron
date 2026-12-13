// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { canMerge, merge3 } from "./merge";

// T3 acceptance (Lydia, written before the code): the conflict window's Merge for text and Markdown files = a three-way line merge
// with git-style conflict markers kept for the user to fix in Collide (ISSUES 4, A). Standard diff3 semantics on lines.
// Contract: test/T3-CONTRACT.md "src/explorer/merge.ts". Markers: `<<<<<<< mine`, `=======`, `>>>>>>> theirs` (labels can be changed).

const lines = (...l: string[]) => l.map((x) => `${x}\n`).join("");

describe("merge3: no conflict", () => {
  it("nothing changed", () => {
    const t = lines("a", "b", "c");
    expect(merge3(t, t, t)).toEqual({ text: t, conflicts: 0, clean: true });
  });

  it("only mine changed: mine", () => {
    expect(merge3(lines("a", "b"), lines("a", "B"), lines("a", "b"))).toEqual({ text: lines("a", "B"), conflicts: 0, clean: true });
  });

  it("only theirs changed: theirs", () => {
    expect(merge3(lines("a", "b"), lines("a", "b"), lines("a", "B")).text).toBe(lines("a", "B"));
  });

  it("both changed different lines: both changes are kept", () => {
    const r = merge3(lines("a", "b", "c", "d", "e"), lines("a", "B", "c", "d", "e"), lines("a", "b", "c", "D", "e"));
    expect(r).toEqual({ text: lines("a", "B", "c", "D", "e"), conflicts: 0, clean: true });
  });

  it("both made the same change: it is kept once, no conflict", () => {
    const r = merge3(lines("a", "b", "c"), lines("a", "B", "c"), lines("a", "B", "c"));
    expect(r).toEqual({ text: lines("a", "B", "c"), conflicts: 0, clean: true });
  });

  it("both deleted the same line", () => {
    expect(merge3(lines("a", "b", "c"), lines("a", "c"), lines("a", "c")).text).toBe(lines("a", "c"));
  });

  it("insertions in different places are both kept", () => {
    const r = merge3(lines("a", "b", "c"), lines("a", "X", "b", "c"), lines("a", "b", "c", "Y"));
    expect(r.text).toBe(lines("a", "X", "b", "c", "Y"));
    expect(r.clean).toBe(true);
  });

  it("the same insertion on both sides is kept once", () => {
    expect(merge3(lines("a", "b"), lines("a", "X", "b"), lines("a", "X", "b")).text).toBe(lines("a", "X", "b"));
  });

  it("empty everything gives an empty text", () => {
    expect(merge3("", "", "")).toEqual({ text: "", conflicts: 0, clean: true });
  });

  it("with no base, identical sides merge cleanly", () => {
    expect(merge3("", lines("x"), lines("x")).text).toBe(lines("x"));
  });
});

describe("merge3: conflicts keep markers", () => {
  it("both changed the same line differently", () => {
    const r = merge3(lines("a", "b", "c", "d"), lines("a", "B", "c", "d"), lines("a", "BB", "c", "d"));
    expect(r.text).toBe(lines("a", "<<<<<<< mine", "B", "=======", "BB", ">>>>>>> theirs", "c", "d"));
    expect(r.conflicts).toBe(1);
    expect(r.clean).toBe(false);
  });

  it("a conflict does not stop the clean changes around it from merging", () => {
    const r = merge3(lines("a", "b", "c", "d", "e"), lines("a", "b", "C", "d", "E"), lines("A", "b", "CC", "d", "e"));
    expect(r.text).toBe(lines("A", "b", "<<<<<<< mine", "C", "=======", "CC", ">>>>>>> theirs", "d", "E"));
    expect(r.conflicts).toBe(1);
  });

  it("two separate conflicts are counted twice", () => {
    const r = merge3(lines("a", "b", "c", "d", "e"), lines("a", "B", "c", "D", "e"), lines("a", "b2", "c", "d2", "e"));
    expect(r.conflicts).toBe(2);
    expect(r.text.match(/^<<<<<<< mine$/gm)).toHaveLength(2);
    expect(r.text.match(/^=======$/gm)).toHaveLength(2);
    expect(r.text.match(/^>>>>>>> theirs$/gm)).toHaveLength(2);
    expect(r.text.startsWith("a\n")).toBe(true);
    expect(r.text.endsWith("e\n")).toBe(true);
  });

  it("one side deleted a line the other changed", () => {
    const r = merge3(lines("a", "b", "c"), lines("a", "c"), lines("a", "B", "c"));
    expect(r.text).toBe(lines("a", "<<<<<<< mine", "=======", "B", ">>>>>>> theirs", "c"));
    expect(r.conflicts).toBe(1);
  });

  it("different insertions at the same place", () => {
    const r = merge3(lines("a", "b"), lines("a", "X", "b"), lines("a", "Y", "b"));
    expect(r.text).toBe(lines("a", "<<<<<<< mine", "X", "=======", "Y", ">>>>>>> theirs", "b"));
  });

  it("overlapping changes form one conflict over the whole overlapping region (diff3)", () => {
    const r = merge3(lines("a", "b", "c", "d", "e"), lines("a", "B", "C", "d", "e"), lines("a", "b", "CC", "D", "e"));
    expect(r.text).toBe(lines("a", "<<<<<<< mine", "B", "C", "d", "=======", "b", "CC", "D", ">>>>>>> theirs", "e"));
    expect(r.conflicts).toBe(1);
  });

  it("with no base and different sides the whole text is one conflict", () => {
    const r = merge3("", lines("x"), lines("y"));
    expect(r.text).toBe(lines("<<<<<<< mine", "x", "=======", "y", ">>>>>>> theirs"));
    expect(r.conflicts).toBe(1);
  });

  it("the marker labels can be given (the conflict window uses the device names)", () => {
    const r = merge3(lines("a"), lines("b"), lines("c"), { mine: "pc-1 (mine)", theirs: "pc-2" });
    expect(r.text).toBe(lines("<<<<<<< pc-1 (mine)", "b", "=======", "c", ">>>>>>> pc-2"));
  });
});

describe("merge3: line endings and the last line", () => {
  it("a text with no final newline stays without one", () => {
    expect(merge3("a\nb", "a\nB", "a\nb").text).toBe("a\nB");
  });

  it("a text with a final newline keeps it", () => {
    expect(merge3("a\nb\n", "a\nB\n", "a\nb\n").text.endsWith("B\n")).toBe(true);
  });

  it("CRLF files merge and keep CRLF", () => {
    const r = merge3("a\r\nb\r\nc\r\nd\r\n", "a\r\nB\r\nc\r\nd\r\n", "a\r\nb\r\nc\r\nD\r\n");
    expect(r.text).toBe("a\r\nB\r\nc\r\nD\r\n");
    expect(r.clean).toBe(true);
  });
});

describe("canMerge (Merge is disabled with a reason for a binary file)", () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

  it.each(["notes.md", "readme.txt", "data.json", "NOTES.MD", "script.ts"])("%s with text content can be merged", (name) => {
    expect(canMerge(name, enc("# Title\nsome text\n"))).toEqual({ ok: true });
  });

  it.each(["pic.png", "photo.jpg", "doc.pdf", "archive.zip", "session.jolt"])("%s cannot be merged and the reason says binary", (name) => {
    const r = canMerge(name, PNG);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/binary/i);
  });

  it("a .md file with a NUL byte is binary", () => {
    const r = canMerge("notes.md", new Uint8Array([0x61, 0x00, 0x62]));
    expect(r.ok).toBe(false);
  });

  it("text that is not valid UTF-8 is binary", () => {
    const r = canMerge("notes.txt", new Uint8Array([0xff, 0xfe, 0xfd, 0x41]));
    expect(r.ok).toBe(false);
  });

  it("an empty text file can be merged", () => {
    expect(canMerge("empty.md", new Uint8Array())).toEqual({ ok: true });
  });
});
