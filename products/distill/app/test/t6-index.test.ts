// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { backlinksAcross, countsAcross, createLinkIndex, type LinkIndex } from "../src/index/links";
import { buildTagTree } from "../src/index/tags";
import { parseNote, titleOf } from "../src/model";
import { fixtureBytes, fixturePaths } from "./t2-helpers";
import { E2E_INDEX, LIB_A, LIB_B, PUMP_TEXT, VAULT, expectedTagCounts, expectedTagTree, localFiles6, tagsOfText } from "./t6-fixtures";

// T6 acceptance (Lydia, before the code): what the per-library link index holds (notes, aliases, links with their lines, tags
// with counts, backlinks, edges for the node map), and that the index rebuilt from the files equals the one kept up to date
// by single updates after a scripted series of edits. Pure, no disk. Contract: test/T6-CONTRACT.md "src/index/links.ts".

const enc = (s: string) => new TextEncoder().encode(s);

// A small vault whose every number is counted by hand (see the comments).
const MINI: Record<string, string> = {
  "A.md": "# A\n\n[[B]] and [[B#Sec|sec]] and [[Nope]] and ![[pic.png]] and [x](B.md) and [web](https://example.com/a.md) and `[[B]]`\n#t1 #T1/sub\n",
  "B.md": "---\naliases: [Bee]\ntags: [t1, T2]\n---\n# B\n\n## Sec\n\n[[Bee]] [[A]] [[B]]\n\n```\n[[Nope]]\n```\n#t2 #t3\n",
  "C.md": "[[Bee#Missing]] [[a]] [[Nope]]\n",
};

describe("what the index holds per note", () => {
  const idx = createLinkIndex(VAULT);
  const pump = idx.note("Projects/Pump skid notes.md")!;
  it("notes() lists every note once, sorted by path", () => {
    const paths = idx.notes().map((n) => n.path);
    expect(paths).toEqual(Object.keys(VAULT).sort());
    expect(idx.note("Nope.md")).toBeUndefined();
  });
  it("id, title, aliases, headings with their lines", () => {
    expect(pump.id).toBe("01JF3Z8K6Q2W9X7V4T0RMB5N1D");
    expect(pump.title).toBe("Pump skid notes");
    expect(pump.aliases).toEqual(["Pump skid", "PSK"]);
    expect(pump.headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Pump skid notes"],
      [2, "Spacing rules"],
      [2, "Wiring plan"],
      [3, "Sub wiring"],
    ]);
    expect(pump.headings[1].line).toBe(PUMP_TEXT.split("\n").findIndex((l) => l === "## Spacing rules") + 1);
  });
  it("the title is the one of T2 (front matter title, else the first H1, else the file name)", () => {
    for (const n of idx.notes()) expect(n.title, n.path).toBe(titleOf(parseNote(enc(VAULT[n.path])), n.path.split("/").pop()!));
    expect(createLinkIndex({ "T.md": "---\ntitle: From front matter\n---\n# Heading\n" }).note("T.md")!.title).toBe("From front matter");
    expect(createLinkIndex({ "Plain name.md": "no heading\n" }).note("Plain name.md")!.title).toBe("Plain name");
  });
  it("tags are front matter and inline together, one per note, case-insensitive (T2 collectTags), lower case", () => {
    expect(pump.tags.slice().sort()).toEqual(["plant/line-2", "pump", "pump-inline"]);
    expect(idx.note("Projects/Conveyor retrofit.md")!.tags.slice().sort()).toEqual(["conveyor", "triumph"]);
    for (const n of idx.notes()) expect(n.tags.slice().sort(), n.path).toEqual([...new Set(tagsOfText(VAULT[n.path]))].sort());
  });
  it("a link has type, embed, target, heading, block, label, its line and the text of that line", () => {
    const self = pump.links[0];
    expect(self).toMatchObject({ type: "wiki", embed: false, target: "Pump skid notes", heading: "Wiring plan", block: null, label: "self", line: 8 });
    expect(self.lineText).toBe("Intro with #pump-inline and a link back: [[Pump skid notes#Wiring plan|self]].");
    expect(self.raw).toBe("[[Pump skid notes#Wiring plan|self]]");
  });
  it("accepts the bytes of a file as well as its text, with a BOM and CRLF", () => {
    const text = "﻿---\r\naliases: [Bee]\r\n---\r\n# B\r\n\r\n[[A]] #t\r\n";
    const a = createLinkIndex({ "B.md": text, "A.md": "# A\n" });
    const b = createLinkIndex({ "B.md": enc(text), "A.md": enc("# A\n") });
    expect(b.snapshot()).toEqual(a.snapshot());
    expect(a.note("B.md")!.aliases).toEqual(["Bee"]);
    expect(a.note("B.md")!.links[0]).toMatchObject({ target: "A", line: 6, lineText: "[[A]] #t" });
    expect(a.note("B.md")!.tags).toEqual(["t"]);
  });
});

describe("what counts as a link", () => {
  const idx = createLinkIndex(MINI);
  it("note links only: not code, not a web link, not an attachment, note embeds yes", () => {
    expect(idx.note("A.md")!.links.map((l) => l.raw)).toEqual(["[[B]]", "[[B#Sec|sec]]", "[[Nope]]", "[x](B.md)"]);
    expect(createLinkIndex({ "E.md": "![[Other note]] ![[pic.png]] ![[doc.pdf]] [[Rev 1.2]] [[song.m4a]] [d](sheet.xlsx) [n](Other%20note.md)\n" }).note("E.md")!.links.map((l) => l.raw)).toEqual(["![[Other note]]", "[[Rev 1.2]]", "[n](Other%20note.md)"]);
  });
  it("counts() = notes, links, unresolved (a missing heading is still resolved), and the tags", () => {
    // links: A 4 (B, B#Sec, Nope, B.md), B 3 (Bee, A, B), C 3 (Bee#Missing, a, Nope) = 10; unresolved: A's Nope and C's Nope = 2.
    expect(idx.counts()).toEqual({ notes: 3, links: 10, unresolved: 2, tags: { t1: 2, "t1/sub": 1, t2: 1, t3: 1 } });
  });
  it("tagCounts() = the number of notes with each tag as written; a nested tag does not count for its parent here", () => {
    expect(idx.tagCounts()).toEqual({ t1: 2, "t1/sub": 1, t2: 1, t3: 1 });
  });
});

describe("backlinks and edges", () => {
  const idx = createLinkIndex(MINI);
  it("one item per linking line, with the text of that line, sorted by note path then line; a note's links to itself are left out", () => {
    expect(idx.backlinks("B.md")).toEqual([
      { from: "A.md", line: 3, lineText: "[[B]] and [[B#Sec|sec]] and [[Nope]] and ![[pic.png]] and [x](B.md) and [web](https://example.com/a.md) and `[[B]]`" },
      { from: "C.md", line: 1, lineText: "[[Bee#Missing]] [[a]] [[Nope]]" },
    ]);
    expect(idx.backlinks("A.md")).toEqual([
      { from: "B.md", line: 9, lineText: "[[Bee]] [[A]] [[B]]" },
      { from: "C.md", line: 1, lineText: "[[Bee#Missing]] [[a]] [[Nope]]" },
    ]);
    expect(idx.backlinks("C.md")).toEqual([]);
    expect(idx.backlinks("Missing.md")).toEqual([]);
  });
  it("a link by alias is a backlink of the aliased note; so is a heading link", () => {
    expect(idx.backlinks("B.md").map((b) => b.from)).toContain("C.md"); // [[Bee#Missing]]
    expect(idx.backlinks("B.md").map((b) => b.from)).toContain("A.md"); // [[B#Sec|sec]]
  });
  it("edges() holds every note link once, in file order, with its target (null when unresolved): what the node map needs", () => {
    const e = idx.edges();
    expect(e).toHaveLength(10);
    expect(e.filter((x) => x.to === null).map((x) => [x.from, x.line])).toEqual([["A.md", 3], ["C.md", 1]]);
    expect(e.filter((x) => x.from === "B.md").map((x) => x.to)).toEqual(["B.md", "A.md", "B.md"]);
    expect(e.filter((x) => x.from === "A.md").map((x) => x.to)).toEqual(["B.md", "B.md", null, "B.md"]);
  });
});

describe("tag counts equal a count computed from the files", () => {
  it("on the invented vault and on the e2e library", () => {
    for (const files of [VAULT, localFiles6()]) {
      const idx = createLinkIndex(files);
      expect(idx.tagCounts()).toEqual(expectedTagCounts(Object.values(files)));
    }
  });
  it("on the T2 fixture vault: every note, odd ones included, indexes without a throw", () => {
    const files: Record<string, Uint8Array> = {};
    for (const p of fixturePaths()) files[p] = fixtureBytes(p);
    const idx = createLinkIndex(files);
    expect(idx.notes()).toHaveLength(fixturePaths().length);
    const texts = Object.values(files).map((b) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(b));
    expect(idx.tagCounts()).toEqual(expectedTagCounts(texts));
    const c = idx.counts();
    expect(c.unresolved).toBeLessThanOrEqual(c.links);
    expect(c.links).toBeGreaterThan(20);
  });
});

describe("the tag tree (left sidebar)", () => {
  it("a parent row counts the notes that carry it or any tag below it, each note once; children sorted by name", () => {
    const files = localFiles6();
    const noteTags = Object.values(files).map((t) => tagsOfText(t));
    const strip = (n: { tag: string; name: string; count: number; children: unknown[] }): unknown => ({ tag: n.tag, name: n.name, count: n.count, children: (n.children as typeof n[]).map(strip) });
    const expected = expectedTagTree(Object.values(files)).map(function s(n): unknown {
      return { tag: n.tag, name: n.name, count: n.count, children: n.children.map(s) };
    });
    expect(buildTagTree(noteTags).map(strip)).toEqual(expected);
    // The nested ones the e2e relies on: plant has line-2 and line-3 below it.
    const plant = buildTagTree(noteTags).find((n) => n.tag === "plant")!;
    expect(plant.children.map((c) => c.name)).toEqual(["line-2", "line-3"]);
    expect(plant.count).toBeGreaterThanOrEqual(plant.children[0].count);
  });
  it("a note with a tag and its child counts once for the parent", () => {
    const tree = buildTagTree([["a", "a/b"], ["a/b/c"], []]);
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ tag: "a", count: 2, children: [{ tag: "a/b", name: "b", count: 2, children: [{ tag: "a/b/c", name: "c", count: 1, children: [] }] }] });
  });
});

describe("across libraries", () => {
  const libs = [
    { id: "lib-a", index: createLinkIndex(LIB_A) },
    { id: "lib-b", index: createLinkIndex(LIB_B) },
  ];
  it("countsAcross: a link that resolves in another library is not unresolved", () => {
    // notes 2 + 3; links: Home has 3 (Only in B -> lib-b, Both -> lib-a, Nowhere -> nowhere); unresolved 1.
    expect(countsAcross(libs)).toEqual({ notes: 5, links: 3, unresolved: 1, tags: {} });
    expect(countsAcross([libs[0]])).toEqual({ notes: 2, links: 3, unresolved: 2, tags: {} });
  });
  it("countsAcross adds the tag counts of the libraries", () => {
    const a = createLinkIndex({ "X.md": "#p #q\n", "Y.md": "#p\n" });
    const b = createLinkIndex({ "X.md": "#p\n" });
    expect(countsAcross([{ id: "a", index: a }, { id: "b", index: b }]).tags).toEqual({ p: 3, q: 1 });
  });
  it("backlinksAcross: a note is linked from the other library when its link falls back to it", () => {
    expect(backlinksAcross(libs, { library: "lib-b", path: "Only in B.md" })).toEqual([{ library: "lib-a", from: "Home.md", line: 3, lineText: "[[Only in B]] [[Both]] [[Nowhere]]" }]);
    expect(backlinksAcross(libs, { library: "lib-b", path: "Both.md" })).toEqual([]);
    expect(backlinksAcross(libs, { library: "lib-a", path: "Both.md" })).toEqual([{ library: "lib-a", from: "Home.md", line: 3, lineText: "[[Only in B]] [[Both]] [[Nowhere]]" }]);
  });
});

describe("rebuilt from scratch = kept up to date, after a scripted series of edits", () => {
  // Every step changes `files` and tells the incremental index what changed, the way the app does from store events.
  type Files = Record<string, string>;
  interface Step { name: string; run: (files: Files, inc: LinkIndex) => void }
  const set = (p: string, text: string): Step["run"] => (f, i) => {
    f[p] = text;
    i.update(p, text);
  };
  const del = (p: string): Step["run"] => (f, i) => {
    delete f[p];
    i.update(p, null);
  };
  const move = (a: string, b: string): Step["run"] => (f, i) => {
    f[b] = f[a];
    delete f[a];
    i.move(a, b);
  };
  const steps: Step[] = [
    { name: "a new note", run: set("Projects/New.md", "# New\n\nLinks: [[Pump skid notes]] and [[Ghost note]]. #fresh\n") },
    { name: "the missing note appears: the unresolved link resolves", run: set("Ghost note.md", "---\naliases: [Spook]\n---\n# Ghost note\n") },
    { name: "a link by alias to it", run: set("Notes/Linker.md", "# Linker\n\n[[Spook]] [[Meeting]] [[Ghost note#Nope]]\n") },
    { name: "a second note with a name another note links to: resolution changes for the nearest link", run: set("Notes/Meeting.md", "# Meeting\n") },
    { name: "…and goes away again", run: del("Notes/Meeting.md") },
    { name: "an alias is removed: links by it become unresolved", run: set("Ghost note.md", "# Ghost note\n") },
    { name: "tags change: front matter and inline", run: set("Index.md", "---\ntags: [hub, Extra]\n---\n# Index\n\nStart with [[Pump skid notes]]. #extra #Hub/Sub\n") },
    { name: "a note is renamed", run: move("Projects/Meeting.md", "Projects/Meeting 2.md") },
    { name: "a link text is edited to the new name", run: set("Projects/Standup.md", "# Standup\n\nSee [[Meeting 2]] and [[Meeting]].\n") },
    { name: "a note is moved to another folder (same name)", run: move("Archive/Old plan.md", "Projects/Old plan.md") },
    { name: "an empty file", run: set("Empty.md", "") },
    { name: "a CRLF note with a BOM and a code fence", run: set("Win.md", "﻿# Win\r\n\r\n[[Index]] #win\r\n```\r\n[[Index]] #notag\r\n```\r\n") },
    { name: "a note is edited twice in a row", run: (f, i) => { set("Win.md", "# Win\n\n[[Alpha]]\n")(f, i); set("Win.md", "# Win\n\n[[Alpha]] [[Beta/Beta]] #win2\n")(f, i); } },
    { name: "a link to a note that is then deleted", run: del("Alpha.md") },
    { name: "a deleted note comes back with other content", run: set("Alpha.md", "---\naliases: [Dup, Alef]\n---\n# Alpha\n\n[[Win]]\n") },
    { name: "an unknown path is removed: nothing happens", run: del("Nothing here.md") },
    { name: "the same text written again: no change", run: (f, i) => i.update("Index.md", f["Index.md"]) },
  ];
  const same = (inc: LinkIndex, files: Files, label: string, backlinkPaths: string[] = Object.keys(files)) => {
    const fresh = createLinkIndex(files);
    expect(inc.snapshot(), `${label}: snapshot`).toEqual(fresh.snapshot());
    expect(inc.notes(), `${label}: notes`).toEqual(fresh.notes());
    expect(inc.counts(), `${label}: counts`).toEqual(fresh.counts());
    expect(inc.edges(), `${label}: edges`).toEqual(fresh.edges());
    expect(inc.tagCounts(), `${label}: tags`).toEqual(fresh.tagCounts());
    for (const p of backlinkPaths) expect(inc.backlinks(p), `${label}: backlinks of ${p}`).toEqual(fresh.backlinks(p));
    expect(JSON.parse(JSON.stringify(inc.snapshot()))).toEqual(inc.snapshot());
  };
  it("equal after every single step", () => {
    const files: Files = { ...VAULT };
    const inc = createLinkIndex(files);
    same(inc, files, "start");
    for (const s of steps) {
      s.run(files, inc);
      same(inc, files, s.name);
    }
  });
  it("the series changes things (the test is not vacuous): links, unresolved and tags differ between start and end", () => {
    const files: Files = { ...VAULT };
    const inc = createLinkIndex(files);
    const start = JSON.stringify(inc.counts());
    for (const s of steps) s.run(files, inc);
    expect(JSON.stringify(inc.counts())).not.toBe(start);
    expect(inc.counts().unresolved).toBeGreaterThan(0);
    expect(Object.keys(inc.tagCounts())).toEqual(expect.arrayContaining(["extra", "hub/sub", "win2"]));
    expect(inc.backlinks("Ghost note.md").map((b) => b.from)).toContain("Notes/Linker.md");
  });
  it("update with a note's own bytes after a path change: move(a, b) = remove a, add b with the same content", () => {
    const files: Files = { ...VAULT };
    const inc = createLinkIndex(files);
    const f2: Files = { ...files };
    f2["Zeta/Pump skid notes.md"] = f2["Projects/Pump skid notes.md"];
    delete f2["Projects/Pump skid notes.md"];
    inc.move("Projects/Pump skid notes.md", "Zeta/Pump skid notes.md");
    same(inc, f2, "moved");
  });
  it("a large library: 400 notes index in well under a second and rebuild equals update", () => {
    const files: Files = {};
    for (let i = 0; i < 400; i++) files[`Folder ${i % 12}/Note ${i}.md`] = `---\naliases: [Alias ${i}]\ntags: [t${i % 7}]\n---\n# Note ${i}\n\n[[Note ${(i + 1) % 400}]] [[Alias ${(i + 5) % 400}]] [[Missing ${i % 3}]] #inline${i % 5}\n`;
    const t0 = performance.now();
    const idx = createLinkIndex(files);
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(idx.counts()).toMatchObject({ notes: 400, links: 1200, unresolved: 400 });
    idx.update("Folder 0/Note 0.md", "# Note 0\n\nnothing\n");
    files["Folder 0/Note 0.md"] = "# Note 0\n\nnothing\n";
    same(idx, files, "after one edit of 400", Object.keys(files).slice(0, 25));
  }, 60_000);
});

describe("the e2e library, as the Index note sees it", () => {
  it("E2E_INDEX has the link forms the e2e relies on (a guard against editing the fixture)", () => {
    const idx = createLinkIndex({ ...localFiles6() });
    const index = idx.note("Index.md")!;
    expect(index.links.map((l) => l.raw)).toEqual([
      "[[Pump skid notes]]",
      "[[pump skid notes|lowercase label]]",
      "[[Pump skid notes|the pump]]",
      "[[Pump skid notes#Spacing rules|spacing]]",
      "[[Pump skid notes#^b12|block twelve]]",
      "[[CR retrofit]]",
      "[[PSK|pump alias]]",
      "[[Projects/Pump skid notes]]",
      "[pump](Projects/Pump%20skid%20notes.md)",
      "[pump spacing](<Projects/Pump skid notes.md#Spacing rules>)",
      "[[Ghost note]]",
      "[[Line 3 guides]]",
      "[[Old plan]]",
      "[[Drive spec]]",
      "![[Pump skid notes]]",
    ]);
    expect(E2E_INDEX).toContain("```");
  });
});
