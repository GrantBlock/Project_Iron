// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T7 acceptance (Lydia, before the code): the full-text index, pure (no disk, no Electron, no worker). Contract: test/T7-CONTRACT.md
// "src/search/engine.ts" and "Matching". Everything is judged by the hand-checked table (test/t7-fixtures.ts HAND) and by the slow oracle
// (test/t7-oracle.ts), never by a number typed twice.
import { describe, expect, it } from "vitest";
import { MAX_MATCH_LINES, SEARCH_INDEX_VERSION, createSearchIndex, loadSearchIndex, type SearchHit, type SearchIndex } from "../src/search/engine";
import { DOCS, HAND, N, docOf, keys } from "./t7-fixtures";
import { expectedKeys, fieldsOf, matchingLines, rangesOf, tokensOf, type Doc } from "./t7-oracle";

const build = (docs: Doc[] = DOCS): SearchIndex => {
  const ix = createSearchIndex();
  for (const d of docs) ix.update({ library: d.library, scope: d.scope, path: d.path }, d.text);
  return ix;
};
const keyOf = (h: { library: string; path: string }) => `${h.library}:${h.path}`;
const keysOf = (hits: SearchHit[]) => hits.map(keyOf);
const sorted = (xs: string[]) => [...xs].sort();
const doc = (library: string, path: string, text: string, scope: "local" | "shared" = "local"): Doc => ({ library, scope, path, text });

describe("the hand-checked table: filters, words and #tags give exactly the notes a person found", () => {
  const ix = build();
  it.each(Object.entries(HAND))("%s", (_name, h) => {
    expect(sorted(keysOf(ix.search(h.query, h.filters)))).toEqual(sorted(h.set.map((k) => N[k])));
  });
  it("is the slow oracle's answer for 80 seeded queries with seeded filters (words, prefixes, #tags, dates, folders)", () => {
    const words = ["guide", "gui", "pump", "wear", "strip", "line", "3", "spacing", "plant", "retrofit", "inch", "11", "zebra", "safety", "tube", "rail", "gap", "infeed", "uhmw", "handbook", "nothing", "#plant", "#idea", "#pump", "#plant/line-3"];
    const filters: Record<string, unknown>[] = [{}, {}, { scope: "local" }, { scope: "shared" }, { library: "lib-shop" }, { library: "lib-local", folder: "Reference" }, { folder: "Projects" }, { tag: "plant" }, { tag: "plant/line-3" }, { updatedFrom: "2026-12-01" }, { updatedTo: "2026-12-10" }, { updatedFrom: "2026-12-09", updatedTo: "2026-12-12" }, { scope: "local", tag: "printing" }];
    let s = 12345;
    const rnd = (n: number) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0), s % n);
    for (let i = 0; i < 80; i++) {
      const q = Array.from({ length: 1 + rnd(3) }, () => words[rnd(words.length)]).join(" ");
      const f = filters[rnd(filters.length)] as Record<string, string>;
      expect(sorted(keysOf(ix.search(q, f))), `${q} ${JSON.stringify(f)}`).toEqual(expectedKeys(DOCS, q, f));
    }
  });
});

describe("what is indexed and how a query reads", () => {
  const ix = build();
  it("case does not matter, in the query or the note, ASCII or not", () => {
    expect(sorted(keysOf(ix.search("gUiDe")))).toEqual(keys("L1", "L2", "L3", "L4", "L5", "L6", "S1", "S3", "H1", "H2", "H3"));
    const two = build([doc("l", "Überlast.md", "# Überlast\n\nÄußerste Grenze.\n"), doc("l", "x.md", "# x\n\nnothing\n")]);
    expect(keysOf(two.search("überlast"))).toEqual(["l:Überlast.md"]);
    expect(keysOf(two.search("ÜBERLAST"))).toEqual(["l:Überlast.md"]);
  });
  it("every word of the query is a prefix of a word of the note (as you type); a word's middle is not a match", () => {
    expect(keysOf(ix.search("pum")).sort()).toEqual(keys("L1", "L5", "S3", "H1", "H3"));
    expect(ix.search("ump")).toEqual([]);
    expect(ix.search("zzzz")).toEqual([]);
  });
  it("all words must be in the note, in any field and any order", () => {
    expect(sorted(keysOf(ix.search("strip wear")))).toEqual(keys("L2", "L4", "H3"));
    expect(sorted(keysOf(ix.search("pump retrofit")))).toEqual([]); // no one note has both
    expect(sorted(keysOf(ix.search("filament hinge")))).toEqual(keys("S1")); // title + body
  });
  it("title, aliases, tags, headings and body are all searched; the front matter's other keys are not", () => {
    expect(keysOf(ix.search("psk"))).toEqual([N.L1]); // alias
    expect(sorted(keysOf(ix.search("pumping")))).toEqual(keys("H3")); // tag only
    expect(sorted(keysOf(ix.search("wiring")))).toEqual(keys("L1")); // heading
    const one = build([doc("l", "a.md", "---\nupdated: 2026-12-10T09:00:00.000Z\ncreated: 2026-01-01T00:00:00.000Z\nowner: zebrafish\n---\n# A\n\nbody\n")]);
    expect(one.search("zebrafish")).toEqual([]);
    expect(one.search("2026")).toEqual([]);
    expect(keysOf(one.search("body"))).toEqual(["l:a.md"]);
  });
  it("a title in the front matter is the note's title, then the first heading, then the file name", () => {
    const t = build([doc("l", "Plain name.md", "no heading here\n"), doc("l", "Fm.md", "---\ntitle: Custom name\n---\n# Heading\n"), doc("l", "H.md", "# Its heading\n")]);
    expect(t.search("plain").map((h) => h.title)).toEqual(["Plain name"]);
    expect(t.search("custom").map((h) => h.title)).toEqual(["Custom name"]);
    expect(t.search("its").map((h) => h.title)).toEqual(["Its heading"]);
    expect(t.search("custom")[0]!.matches).toEqual([]); // the title is in the front matter only
  });
  it("a hit carries library, path, scope and title", () => {
    const h = ix.search("drive")[0]!;
    expect(h).toMatchObject({ library: "lib-shared", path: "Specs/Drive spec.md", scope: "shared", title: "Drive spec" });
    expect(ix.search("filament")[0]).toMatchObject({ library: "lib-shop", scope: "local" });
  });
  it("an empty or word-less query with no filter finds nothing", () => {
    for (const q of ["", "   ", "?!", "-/ ", "#"]) expect(ix.search(q)).toEqual([]);
    expect(ix.search("", {})).toEqual([]);
  });
  it("note bytes (BOM, CRLF, a Uint8Array) are read like text; bytes that are not UTF-8 do not throw", () => {
    const enc = new TextEncoder();
    const t = createSearchIndex();
    t.update({ library: "l", scope: "local", path: "Crlf.md" }, enc.encode("﻿---\r\ntags: [alpha]\r\n---\r\n# Crlf note\r\n\r\nfirst zulu line\r\nsecond zulu line\r\n"));
    t.update({ library: "l", scope: "local", path: "Bad.md" }, new Uint8Array([0x23, 0x20, 0x42, 0x61, 0x64, 0xff, 0xfe, 0x0a, 0x7a, 0x75, 0x6c, 0x75, 0x0a]));
    const h = t.search("zulu");
    expect(sorted(keysOf(h))).toEqual(["l:Bad.md", "l:Crlf.md"]);
    const crlf = h.find((x) => x.path === "Crlf.md")!;
    expect(crlf.matches).toEqual([
      { line: 6, text: "first zulu line", ranges: [[6, 10]] },
      { line: 7, text: "second zulu line", ranges: [[7, 11]] },
    ]);
    expect(t.search("alpha").map(keyOf)).toEqual(["l:Crlf.md"]);
  });
});

describe("ranking: where the words are decides the order (A, the contract's rules)", () => {
  const body = "filler words here to make every body the same length for the test";
  const mk = (path: string, o: { title?: string; alias?: string; tag?: string; heading?: string; text?: string }) =>
    doc("l", path, `---\naliases: [${o.alias ?? "plain alias"}]\ntags: [${o.tag ?? "plain-tag"}]\n---\n# ${o.title ?? "Plain title"}\n\n${o.heading ? `## ${o.heading}` : "## Plain heading"}\n\n${o.text ?? body}\n`);
  const rank = (docs: Doc[], q: string) => keysOf(build(docs).search(q));
  const pair = (strong: Partial<Parameters<typeof mk>[1]>, weak: Partial<Parameters<typeof mk>[1]>) => rank([mk("weak.md", weak), mk("strong.md", strong)], "okapi");
  it.each([
    ["title over alias", { title: "Okapi study" }, { alias: "okapi" }],
    ["title over heading", { title: "Okapi study" }, { heading: "Okapi" }],
    ["title over tag", { title: "Okapi study" }, { tag: "okapi" }],
    ["title over body", { title: "Okapi study" }, { text: body.replace("filler", "okapi") }],
    ["title over a body that says it six times", { title: "Okapi study" }, { text: "okapi okapi okapi okapi okapi okapi " + body }],
    ["alias over tag", { alias: "okapi" }, { tag: "okapi" }],
    ["alias over heading", { alias: "okapi" }, { heading: "Okapi" }],
    ["tag over heading", { tag: "okapi" }, { heading: "Okapi" }],
    ["alias over body", { alias: "okapi" }, { text: body.replace("filler", "okapi") }],
    ["heading over body", { heading: "Okapi" }, { text: body.replace("filler", "okapi") }],
    ["tag over body", { tag: "okapi" }, { text: body.replace("filler", "okapi") }],
  ])("%s", (_n, strong, weak) => {
    expect(pair(strong, weak)).toEqual(["l:strong.md", "l:weak.md"]);
  });
  it("inserted in either order, the same order comes out", () => {
    const a = mk("a.md", { title: "Okapi study" });
    const b = mk("b.md", { text: body.replace("filler", "okapi") });
    expect(rank([a, b], "okapi")).toEqual(rank([b, a], "okapi"));
  });
  it("ties (the same score) are ordered by title, case-insensitively, then by path", () => {
    const mkT = (path: string, title: string) => doc("l", path, `# ${title}\n\nokapi sighting\n`);
    expect(rank([mkT("x/Bravo.md", "Bravo"), mkT("y/alpha.md", "alpha"), mkT("z/Charlie.md", "Charlie")], "okapi")).toEqual(["l:y/alpha.md", "l:x/Bravo.md", "l:z/Charlie.md"]);
    expect(rank([mkT("b/Same.md", "Same"), mkT("a/Same.md", "Same")], "okapi")).toEqual(["l:a/Same.md", "l:b/Same.md"]);
  });
  it("on the hand-checked set: a title word first, a note matching in several fields before one in a single field", () => {
    const ix = build();
    expect(sorted(keysOf(ix.search("guide")).slice(0, 2))).toEqual(keys("L3", "L5")); // "Old guide rails", "Line 3 guides" are titles
    expect(keysOf(ix.search("pump"))[0]).toBe(N.L1); // title, alias, tag
    expect(keysOf(ix.search("spacing"))).toEqual([N.L5, N.L2]); // alias + heading + body, then body
    expect(keysOf(ix.search("guide spacing"))).toEqual([N.L5, N.L2]);
    expect(keysOf(ix.search("retrofit"))).toEqual([N.L2, N.L7]); // title, then body
  });
  it("with no query the notes that pass the filters come by title (case-insensitive), then path", () => {
    const ix = build();
    expect(keysOf(ix.search("", { tag: "plant" }))).toEqual([N.L2, N.H1, N.L5, N.L8, N.L1]);
    expect(keysOf(ix.search("", { scope: "shared" }))).toEqual([N.H1, N.H2, N.H3]);
    expect(ix.search("", { tag: "plant" }).every((h) => h.matches.length === 0 && h.matchCount === 0)).toBe(true);
  });
});

describe("matching lines and highlights", () => {
  const ix = build();
  it("a hit lists the body lines that hold a matching word: whole-file line number (front matter counted), the line as written, the ranges to highlight", () => {
    const h = ix.search("guide").find((x) => keyOf(x) === N.L2)!;
    expect(h.matches).toEqual([{ line: 8, text: "The guide spacing follows the Line 3 guides note.", ranges: [[4, 9], [37, 42]] }]);
    expect(h.matchCount).toBe(1);
    expect(docOf("L2").text.split("\n")[7]).toBe(h.matches[0]!.text);
    expect(h.titleRanges).toEqual([]); // "Conveyor retrofit" has no guide
    expect(ix.search("guide").find((x) => keyOf(x) === N.L5)!.titleRanges).toEqual([[7, 12]]); // "Line 3 guides"
  });
  it("for every hit of every table query: the lines, their numbers and ranges are the oracle's (first five), and matchCount counts them all", () => {
    for (const h of Object.values(HAND)) {
      const q = h.query.replace(/(^|\s)#\S+/g, " ");
      const qt = tokensOf(q);
      if (qt.length === 0) continue;
      for (const hit of ix.search(h.query, h.filters)) {
        const d = DOCS.find((x) => keyOf(x) === keyOf(hit))!;
        const all = matchingLines(fieldsOf(d.path, d.text), qt);
        expect(hit.matchCount, `${h.query} ${keyOf(hit)}`).toBe(all.length);
        expect(hit.matches.map((m) => ({ line: m.line, text: m.text })), `${h.query} ${keyOf(hit)}`).toEqual(all.slice(0, MAX_MATCH_LINES));
        for (const m of hit.matches) expect(m.ranges).toEqual(rangesOf(m.text, qt));
      }
    }
  });
  it("at most five lines are listed, in file order, and matchCount says how many there are", () => {
    expect(MAX_MATCH_LINES).toBe(5);
    const h = ix.search("filler")[0]!;
    expect(keyOf(h)).toBe(N.L7);
    expect(h.matches).toHaveLength(5);
    expect(h.matchCount).toBe(70);
    expect(h.matches.map((m) => m.line)).toEqual([...h.matches.map((m) => m.line)].sort((a, b) => a - b));
    expect(h.matches[0]!.text).toBe("Line 1 of filler, only here to push the page down.");
  });
  it("a note found only by its alias, tag or front matter title has no lines; the matching heading line is a line", () => {
    expect(ix.search("psk")[0]).toMatchObject({ matches: [], matchCount: 0 });
    expect(ix.search("pumping")[0]).toMatchObject({ matches: [], matchCount: 0 });
    const h = ix.search("wiring")[0]!;
    expect(h.matches).toEqual([{ line: 10, text: "## Wiring plan", ranges: [[3, 9]] }]);
    expect(docOf("L1").text.split("\n")[9]).toBe("## Wiring plan");
  });
  it("front matter lines are never listed, even when a tag in them matches", () => {
    const h = ix.search("archive")[0]!; // tag of L3; the body has no such word
    expect(keyOf(h)).toBe(N.L3);
    expect(h.matches).toEqual([]);
  });
  it("highlights cover the typed prefix, not the whole word; several words, several ranges; overlapping words take the longest", () => {
    expect(rangesOf("Guide GUIDES guided", ["gui", "guide"])).toEqual([[0, 5], [6, 11], [13, 18]]);
    const t = build([doc("l", "a.md", "# a\n\nInfeed guide and infeed spacing\n")]);
    expect(t.search("infeed guide")[0]!.matches[0]).toEqual({ line: 3, text: "Infeed guide and infeed spacing", ranges: [[0, 6], [7, 12], [17, 23]] });
    expect(t.search("inf gu")[0]!.matches[0]!.ranges).toEqual([[0, 3], [7, 9], [17, 20]]);
  });
});

describe("filters", () => {
  const ix = build();
  it("a folder is a whole folder name and all below it; with a library it means that library's folder; a trailing slash is fine", () => {
    expect(sorted(keysOf(ix.search("guide", { folder: "Projects/" })))).toEqual(keys("L1", "L2", "L3"));
    expect(ix.search("guide", { folder: "Proj" })).toEqual([]);
    expect(ix.search("guide", { folder: "Projects/Arch" })).toEqual([]);
    expect(keysOf(ix.search("guide", { folder: "Printers", library: "lib-local" }))).toEqual([]);
  });
  it("a tag is exact or a parent of what a note carries, any case, with or without #; `pump` is not `pumping` or `pump-inline`", () => {
    for (const t of ["Plant", "#plant", "PLANT"]) expect(sorted(keysOf(ix.search("guide", { tag: t })))).toEqual(keys("L1", "L2", "L5", "H1"));
    expect(ix.search("", { tag: "plan" })).toEqual([]);
    expect(keysOf(ix.search("", { tag: "pump" }))).toEqual([N.L1]);
    expect(keysOf(ix.search("", { tag: "pump-inline" }))).toEqual([N.L1]);
    expect(keysOf(ix.search("", { tag: "pumping" }))).toEqual([N.H3]);
  });
  it("dates are whole days (UTC) of the front matter `updated`, both ends included; a note with no date never passes a date filter", () => {
    expect(keysOf(ix.search("guide", { updatedFrom: "2026-12-13", updatedTo: "2026-12-13" }))).toEqual([N.S3]); // 23:59:59 is still the 13th
    expect(keysOf(ix.search("guide", { updatedFrom: "2026-12-09", updatedTo: "2026-12-09" }))).toEqual([N.S1]); // 00:00:00 is already the 9th
    expect(ix.search("guide", { updatedFrom: "2000-01-01" }).map(keyOf)).not.toContain(N.L6);
    expect(ix.search("guide", { updatedTo: "2100-01-01" }).map(keyOf)).not.toContain(N.L6);
    expect(ix.search("guide", { updatedFrom: "2026-12-14" })).toEqual([]);
  });
  it("filters combine with AND, and with the words", () => {
    expect(keysOf(ix.search("guide", { scope: "shared", tag: "plant" }))).toEqual([N.H1]);
    expect(keysOf(ix.search("guide tube", { scope: "local", library: "lib-shop", updatedFrom: "2026-12-13" }))).toEqual([N.S3]);
  });
});

describe("kept up to date: update, replace, remove, move, a library gone", () => {
  it("update adds and replaces; null removes; an unknown path removed does nothing", () => {
    const ix = build();
    const size = ix.size();
    expect(size).toBe(DOCS.length);
    ix.update({ library: "lib-local", scope: "local", path: "New.md" }, "# New\n\nxylophone solo\n");
    expect(ix.size()).toBe(size + 1);
    expect(keysOf(ix.search("xylophone"))).toEqual(["lib-local:New.md"]);
    ix.update({ library: "lib-local", scope: "local", path: "New.md" }, "# New\n\nmarimba solo\n");
    expect(ix.size()).toBe(size + 1);
    expect(ix.search("xylophone")).toEqual([]);
    expect(keysOf(ix.search("marimba"))).toEqual(["lib-local:New.md"]);
    ix.update({ library: "lib-local", scope: "local", path: "New.md" }, null);
    expect(ix.size()).toBe(size);
    expect(ix.search("marimba")).toEqual([]);
    ix.update({ library: "lib-local", scope: "local", path: "Never there.md" }, null);
    expect(ix.size()).toBe(size);
    expect(ix.has({ library: "lib-local", path: "Never there.md" })).toBe(false);
    expect(ix.has({ library: "lib-local", path: "Projects/Pump skid notes.md" })).toBe(true);
  });
  it("the same path in two libraries is two notes", () => {
    const ix = createSearchIndex();
    ix.update({ library: "a", scope: "local", path: "Same.md" }, "# Same\n\nonly in a gryphon\n");
    ix.update({ library: "b", scope: "shared", path: "Same.md" }, "# Same\n\nonly in b gryphon\n");
    expect(ix.size()).toBe(2);
    expect(sorted(keysOf(ix.search("gryphon")))).toEqual(["a:Same.md", "b:Same.md"]);
    expect(ix.search("gryphon", { scope: "shared" }).map((h) => h.library)).toEqual(["b"]);
  });
  it("move keeps the text under a new path (folder and title follow the new path where they come from it); removeLibrary drops one library", () => {
    const ix = build();
    ix.move("lib-local", "Projects/Conveyor retrofit.md", "Archive/Conveyor retrofit.md");
    expect(ix.has({ library: "lib-local", path: "Projects/Conveyor retrofit.md" })).toBe(false);
    expect(keysOf(ix.search("retrofit"))[0]).toBe("lib-local:Archive/Conveyor retrofit.md");
    expect(keysOf(ix.search("", { folder: "Projects" }))).not.toContain("lib-local:Archive/Conveyor retrofit.md");
    expect(keysOf(ix.search("", { folder: "Archive" }))).toEqual(["lib-local:Archive/Conveyor retrofit.md"]);
    expect(ix.size()).toBe(DOCS.length);
    ix.removeLibrary("lib-shared");
    expect(ix.size()).toBe(DOCS.length - 3);
    expect(ix.search("", { scope: "shared" })).toEqual([]);
  });
  it("after 16 scripted edits the index equals one built from the final files: the same snapshot (whatever the insertion order) and the same answers", () => {
    const ix = build();
    const files = new Map(DOCS.map((d) => [keyOf(d), { ...d }]));
    const at = (library: string, path: string, scope: "local" | "shared" = "local") => ({ library, scope, path });
    const put = (library: string, path: string, text: string, scope: "local" | "shared" = "local") => {
      ix.update(at(library, path, scope), text);
      files.set(`${library}:${path}`, { library, scope, path, text });
    };
    const del = (library: string, path: string) => {
      ix.update(at(library, path), null);
      files.delete(`${library}:${path}`);
    };
    const mv = (library: string, from: string, to: string) => {
      const f = files.get(`${library}:${from}`)!;
      ix.move(library, from, to);
      files.delete(`${library}:${from}`);
      files.set(`${library}:${to}`, { ...f, path: to });
    };
    put("lib-local", "Projects/Pump skid notes.md", "---\naliases: [PSK2]\ntags: [pump]\nupdated: 2026-12-14T08:00:00.000Z\n---\n# Pump skid notes\n\nNow with a quokka.\n");
    put("lib-local", "Inbox/Idea.md", "# Idea\n\nA wombat #fresh\n");
    del("lib-shop", "Shop rules.md");
    mv("lib-local", "Inbox/Idea.md", "Projects/Idea.md");
    put("lib-shared", "Handbook.md", "# Handbook\n\nStart here, guide rules moved.\n", "shared");
    put("lib-shop", "Printers/Spool.md", "# Spool\n\nA quokka spool. #printing\n");
    del("lib-local", "Daily/2026-12-11.md");
    mv("lib-shop", "Printers/Spool.md", "Spool.md");
    put("lib-local", "Reference/Line 3 guides.md", "# Line 3 guides\n\nRewritten, no more spacing words.\n");
    put("lib-shared", "Meetings/Meeting 12-12.md", "# Meeting 12-12\n\nGuide gap again.\n", "shared");
    mv("lib-shared", "Meetings/Meeting 12-12.md", "Meeting 12-12.md");
    del("lib-shared", "Specs/Drive spec.md");
    put("lib-local", "Projects/Idea.md", "# Idea\n\nA wombat and a quokka. #fresh #plant/line-3\n");
    put("lib-shop", "Printers/Filament.md", "# Filament\n\nPETG now.\n");
    del("lib-local", "Inbox/Quick thought.md");
    put("lib-local", "Inbox/Quick thought.md", "# Quick thought\n\nBack again, with a guide.\n");
    const final = [...files.values()];
    const fresh = build(final);
    expect(ix.snapshot()).toEqual(fresh.snapshot());
    expect(build([...final].reverse()).snapshot()).toEqual(fresh.snapshot());
    expect(ix.size()).toBe(final.length);
    for (const q of ["quokka", "wombat", "guide", "spacing", "pump", "psk2", "#fresh", "petg", "back", "meeting"]) {
      expect(ix.search(q), q).toEqual(fresh.search(q));
    }
    expect(ix.search("", { tag: "plant" })).toEqual(fresh.search("", { tag: "plant" }));
    expect(ix.search("quokka").length).toBe(3);
  });
  it("the snapshot is plain JSON", () => {
    const s = build().snapshot();
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe("the cache text: serialize, load, and what is refused", () => {
  const ix = build();
  it("serialize() is JSON with a numeric `version` equal to SEARCH_INDEX_VERSION; loading it gives an index that answers the same", () => {
    const text = ix.serialize();
    const parsed = JSON.parse(text) as { version: unknown };
    expect(typeof SEARCH_INDEX_VERSION).toBe("number");
    expect(parsed.version).toBe(SEARCH_INDEX_VERSION);
    const back = loadSearchIndex(text)!;
    expect(back).not.toBeNull();
    expect(back.size()).toBe(ix.size());
    expect(back.snapshot()).toEqual(ix.snapshot());
    for (const h of Object.values(HAND)) expect(back.search(h.query, h.filters), h.query).toEqual(ix.search(h.query, h.filters));
    expect(back.quickOpen("psk").hits.map(keyOf)).toEqual(ix.quickOpen("psk").hits.map(keyOf));
  });
  it("a loaded index keeps working: update, remove and search", () => {
    const back = loadSearchIndex(ix.serialize())!;
    back.update({ library: "lib-local", scope: "local", path: "After.md" }, "# After\n\nlate lemur\n");
    expect(keysOf(back.search("lemur"))).toEqual(["lib-local:After.md"]);
    back.update({ library: "lib-local", scope: "local", path: "After.md" }, null);
    expect(back.search("lemur")).toEqual([]);
    expect(back.size()).toBe(ix.size());
  });
  it("is deterministic: the same notes in another order serialize to the same text", () => {
    expect(build([...DOCS].reverse()).serialize()).toBe(ix.serialize());
  });
  it.each([
    ["an empty string", ""],
    ["not JSON", "{ not json"],
    ["a truncated file", ix.serialize().slice(0, Math.floor(ix.serialize().length / 2))],
    ["null", "null"],
    ["an array", "[1,2,3]"],
    ["an empty object", "{}"],
    ["a version that is not a number", JSON.stringify({ version: "1" })],
    ["a number of another version", JSON.stringify({ ...(JSON.parse(ix.serialize()) as object), version: SEARCH_INDEX_VERSION + 1 })],
    ["version 0", JSON.stringify({ ...(JSON.parse(ix.serialize()) as object), version: 0 })],
  ])("%s is refused with null and never throws", (_n, text) => {
    expect(loadSearchIndex(text)).toBeNull();
  });
  it("garbage inside an otherwise right-looking file is refused with null, not an exception later", () => {
    const o = JSON.parse(ix.serialize()) as Record<string, unknown>;
    for (const k of Object.keys(o).filter((x) => x !== "version")) {
      const broken = JSON.stringify({ ...o, [k]: 12345 });
      const loaded = (() => {
        try {
          return loadSearchIndex(broken);
        } catch (e) {
          throw new Error(`loadSearchIndex threw for ${k}: ${String(e)}`, { cause: e });
        }
      })();
      if (loaded) expect(() => loaded.search("guide"), k).not.toThrow(); // either refused, or still usable
    }
  });
});
