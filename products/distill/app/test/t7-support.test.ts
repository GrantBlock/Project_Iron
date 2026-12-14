// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T7 test support (Lydia). Green from the start, like the fake-netting tests: these check the helpers the T7 acceptance tests stand on, so a
// red acceptance test is the app's fault and never the fixture's: the generator (ticket Build 4) and the slow oracle against the hand-checked table.
import { describe, expect, it } from "vitest";
import { parseNote } from "../src/model";
import { gen5000 } from "./fixtures/gen-5000";
import { DOCS, HAND, N, TOTAL, t7Seed } from "./t7-fixtures";
import { expectedKeys, fieldsOf, matchingLines, rangesOf, tokensOf } from "./t7-oracle";

const enc = (s: string) => new TextEncoder().encode(s);

describe("the 5,000-note generator", () => {
  const g = gen5000();
  it("makes 5,000 notes, seeded: the same seed gives the same bytes, another seed other text", () => {
    expect(g.notes).toHaveLength(5000);
    expect(JSON.stringify(gen5000().notes)).toBe(JSON.stringify(g.notes));
    expect(gen5000({ seed: 8 }).notes[10]!.text).not.toBe(g.notes[10]!.text);
    expect(gen5000({ count: 12 }).notes).toHaveLength(12);
  });
  it("every path is unique, ends .md, is at most two folders deep and holds no illegal character", () => {
    const paths = g.notes.map((n) => n.path);
    expect(new Set(paths.map((p) => p.toLowerCase())).size).toBe(5000);
    for (const p of paths) {
      expect(p).toMatch(/^Area \d\d(\/Sub \d)?\/[A-Za-z]+ [a-z]+ \d{4}\.md$/);
    }
  });
  it("every note parses, has its title as the first heading and an `updated` date", () => {
    for (const n of g.notes.slice(0, 500)) {
      const note = parseNote(enc(n.text));
      expect(note.issues).toEqual([]);
      expect(note.body.startsWith("# ")).toBe(true);
      expect(fieldsOf(n.path, n.text).updated).toMatch(/^2026-\d\d-\d\dT/);
    }
  });
  it("the needles are where the counts say and nowhere else; the common word is everywhere", () => {
    const hasTitle = g.notes.filter((n) => tokensOf(fieldsOf(n.path, n.text).title).includes(g.titleNeedle));
    const hasBody = g.notes.filter((n) => tokensOf(n.text).includes(g.bodyNeedle));
    const bodyAnywhere = g.notes.filter((n) => tokensOf(n.text).includes(g.titleNeedle));
    expect(hasTitle).toHaveLength(g.titleNeedleCount);
    expect(g.titleNeedleCount).toBe(20);
    expect(hasBody).toHaveLength(g.bodyNeedleCount);
    expect(g.bodyNeedleCount).toBe(40);
    expect(bodyAnywhere).toHaveLength(20); // the title needle is only in titles (the heading repeats the title)
    expect(hasBody.some((n) => hasTitle.includes(n))).toBe(false);
    expect(g.notes.filter((n) => tokensOf(n.text).some((t) => t.startsWith(g.commonWord))).length).toBeGreaterThan(1500);
  });
  it("only invented words: every token is from the lists, a number, a date, a tag, or the needles", () => {
    const allowed = /^(lorem|ipsum|dolor|sit|amet|consectetur|adipiscing|elit|sed|eiusmod|tempor|incididunt|labore|dolore|magna|aliqua|enim|minim|veniam|nostrud|ullamco|laboris|nisi|aliquip|commodo|consequat|duis|aute|irure|reprehenderit|voluptate|velit|esse|cillum|fugiat|nulla|pariatur|excepteur|sint|occaecat|pump|skid|conveyor|retrofit|drive|motor|guide|rail|bracket|sensor|valve|gasket|torque|bearing|coupling|shaft|panel|wiring|relay|fuse|gauge|flange|hose|weld|fixture|jig|clamp|spindle|gearbox|encoder|vexillum|quibbleframe|tagged|with|for|the|audit|follow|up|plant|line|shop|spares|vendor|safety|tags|created|updated|\d+|\d+t\d+|\d+z|z)$/;
    const words = new Set<string>();
    for (const n of g.notes.slice(0, 300)) for (const t of tokensOf(n.text)) if (!/^\d+$/.test(t)) words.add(t);
    for (const w of words) expect(w).toMatch(allowed);
    expect(words.size).toBeLessThan(120);
  });
  it("no address, host or e-mail shaped text", () => {
    const blob = JSON.stringify(g.notes.slice(0, 200));
    expect(blob).not.toMatch(/\d+\.\d+\.\d+\.\d+|@|https?:\/\//);
  });
});

describe("the hand-checked set and the slow oracle", () => {
  it("has 14 notes in three libraries, with the keys the table uses", () => {
    expect(TOTAL).toBe(14);
    expect(Object.keys(N)).toHaveLength(14);
    const seed = t7Seed();
    expect(seed.libraries.map((l) => [l.id, Object.keys(l.files).length])).toEqual([["lib-local", 8], ["lib-shop", 3], ["lib-shared", 3]]);
    expect(seed.libraries.map((l) => l.scope)).toEqual(["local", "local", "shared"]);
  });
  it.each(Object.entries(HAND))("%s: the oracle gives the table's set", (_name, h) => {
    expect(expectedKeys(DOCS, h.query, h.filters ?? {})).toEqual(h.set.map((k) => N[k]).sort());
  });
  it("lines and ranges: the whole-file number counts the front matter, ranges start where the word starts", () => {
    const l2 = DOCS.find((d) => d.path === "Projects/Conveyor retrofit.md")!;
    const f = fieldsOf(l2.path, l2.text);
    const lines = matchingLines(f, ["guide"]);
    expect(lines).toEqual([{ line: 8, text: "The guide spacing follows the Line 3 guides note." }]);
    expect(l2.text.split("\n")[7]).toBe(lines[0]!.text);
    expect(rangesOf(lines[0]!.text, ["guide"])).toEqual([[4, 9], [37, 42]]);
    expect(rangesOf("Guide GUIDES guided", ["gui", "guide"])).toEqual([[0, 5], [6, 11], [13, 18]]);
  });
});
