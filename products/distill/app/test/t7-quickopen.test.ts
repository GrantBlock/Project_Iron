// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T7 acceptance (Lydia, before the code): Quick open's matching, pure. `index.quickOpen(query, { recent, limit })` answers `{ hits, create }`.
// Contract: test/T7-CONTRACT.md "Quick open". The ranking rules are the contract's (A); each test names the rule it checks.
import { describe, expect, it } from "vitest";
import { createSearchIndex, type QuickHit, type SearchIndex } from "../src/search/engine";
import { DOCS, N } from "./t7-fixtures";

const build = (): SearchIndex => {
  const ix = createSearchIndex();
  for (const d of DOCS) ix.update({ library: d.library, scope: d.scope, path: d.path }, d.text);
  return ix;
};
const ix = build();
const key = (h: { library: string; path: string }) => `${h.library}:${h.path}`;
const ref = (k: string) => ({ library: k.slice(0, k.indexOf(":")), path: k.slice(k.indexOf(":") + 1) });
const q = (query: string, recent: string[] = [], limit?: number) => ix.quickOpen(query, { recent: recent.map(ref), limit });
const first = (hits: QuickHit[]) => key(hits[0]!);

describe("an empty query lists the recent notes first, then the rest by title", () => {
  it("recent in the order given (newest first), each via `recent`; then every other note by title (case-insensitive), then path", () => {
    const r = q("", [N.L4, N.L1]);
    expect(r.create).toBeNull();
    expect(r.hits.slice(0, 2).map(key)).toEqual([N.L4, N.L1]);
    expect(r.hits.slice(0, 2).map((h) => h.via)).toEqual(["recent", "recent"]);
    expect(r.hits.slice(0, 2).every((h) => h.recent)).toBe(true);
    const rest = r.hits.slice(2);
    expect(rest.map((h) => h.title.toLowerCase())).toEqual(rest.map((h) => h.title.toLowerCase()).sort());
    expect(rest.some((h) => h.recent)).toBe(false);
    expect(new Set(r.hits.map(key)).size).toBe(r.hits.length);
    expect(r.hits).toHaveLength(14);
  });
  it("a recent note that is not in the index (deleted, renamed, library gone) is left out", () => {
    const r = q("", ["lib-local:Gone.md", N.L2, "lib-nowhere:X.md"]);
    expect(r.hits.map(key)).not.toContain("lib-local:Gone.md");
    expect(first(r.hits)).toBe(N.L2);
  });
  it("`limit` cuts the list (default 20, so all 14 here)", () => {
    expect(q("", [], 5).hits).toHaveLength(5);
    expect(q("").hits).toHaveLength(14);
    expect(q("guide", [], 1).hits).toHaveLength(1);
  });
  it("each hit says library, path, scope and title", () => {
    const h = q("", [N.H1]).hits[0]!;
    expect(h).toMatchObject({ library: "lib-shared", path: "Specs/Drive spec.md", scope: "shared", title: "Drive spec" });
  });
});

describe("typing: title, alias and path, fuzzy", () => {
  it("an alias finds its note, `via` says so and `matched` is the alias as written, with the highlight ranges inside it", () => {
    const r = q("psk");
    expect(key(r.hits[0]!)).toBe(N.L1);
    expect(r.hits[0]).toMatchObject({ via: "alias", matched: "PSK", ranges: [[0, 3]] });
  });
  it("a title match says `title`, `matched` is the title and the ranges mark what was typed", () => {
    const h = q("conveyor").hits[0]!;
    expect(key(h)).toBe(N.L2);
    expect(h).toMatchObject({ via: "title", matched: "Conveyor retrofit", ranges: [[0, 8]] });
  });
  it("a path match (a folder name, a slash) says `path`", () => {
    const h = q("projects/conv").hits[0]!;
    expect(key(h)).toBe(N.L2);
    expect(h.via).toBe("path");
    expect(h.matched).toBe("Projects/Conveyor retrofit");
  });
  it("fuzzy: the typed letters in order, not next to each other (`pmpskd` finds Pump skid notes); spaces typed are not needed", () => {
    expect(first(q("pmpskd").hits)).toBe(N.L1);
    expect(q("pmpskd").hits[0]!.via).toBe("title");
    expect(first(q("pumpskid").hits)).toBe(N.L1);
  });
  it("case does not matter", () => {
    expect(first(q("DRIVE SPEC").hits)).toBe(N.H1);
    expect(q("hAnDbOoK").hits.map(key)).toEqual([N.H2]);
  });
  it("a typed word that is nowhere gives no hit", () => {
    expect(q("qqqq").hits).toEqual([]);
    expect(q("zzzzzzzzzzzzzzzzzzzzzzzz").hits).toEqual([]);
  });
  it("one hit per note even when title, alias and path all match; the best of them is the one reported", () => {
    const r = q("guide");
    const ks = r.hits.map(key);
    expect(new Set(ks).size).toBe(ks.length);
    expect(r.hits[0]).toMatchObject({ via: "alias", matched: "Guide spacing" }); // L5: the alias starts with it
    expect(key(r.hits[0]!)).toBe(N.L5);
    expect(key(r.hits[1]!)).toBe(N.L3); // "Old guide rails": the title contains it
    expect(r.hits[1]!.via).toBe("title");
  });
});

describe("ranking (A): strength first (exact, then starts with, then contains, then fuzzy), then field (title, alias, path), then recent, then shorter, then title and path", () => {
  it("exact beats everything: an exact alias before a title that only starts with it; an exact title before a recent fuzzy one", () => {
    expect(q("Pump skid").hits[0]).toMatchObject({ via: "alias", matched: "Pump skid" });
    expect(first(q("drive spec", [N.L1, N.L2]).hits)).toBe(N.H1);
  });
  it("starts with beats contains: `line 3` finds the two Line 3 titles before any title that only contains it", () => {
    const ks = q("line 3").hits.map(key);
    expect(ks.slice(0, 2).sort()).toEqual([N.L5, N.L8].sort());
  });
  it("the same strength and field: the recent note first, in recent order; else the shorter title; else title, path", () => {
    expect(q("line 3", [N.L8]).hits.map(key).slice(0, 2)).toEqual([N.L8, N.L5]);
    expect(q("line 3", [N.L5]).hits.map(key).slice(0, 2)).toEqual([N.L5, N.L8]);
    expect(q("line 3", [N.L8, N.L5]).hits.map(key).slice(0, 2)).toEqual([N.L8, N.L5]);
    expect(q("line 3", [N.L5, N.L8]).hits.map(key).slice(0, 2)).toEqual([N.L5, N.L8]);
    expect(q("line 3").hits.map(key).slice(0, 2)).toEqual([N.L5, N.L8]); // "Line 3 guides" is shorter than "Line 3 jam review"
  });
  it("a recent note is marked `recent` while typing too", () => {
    const hits = q("line 3", [N.L8]).hits;
    expect(hits.find((h) => key(h) === N.L8)!.recent).toBe(true);
    expect(hits.find((h) => key(h) === N.L5)!.recent).toBe(false);
  });
  it("the answer is the same whatever order the notes were added in", () => {
    const rev = createSearchIndex();
    for (const d of [...DOCS].reverse()) rev.update({ library: d.library, scope: d.scope, path: d.path }, d.text);
    for (const t of ["guide", "line 3", "p", "o", "re", "printer"]) expect(rev.quickOpen(t).hits.map(key), t).toEqual(ix.quickOpen(t).hits.map(key));
  });
});

describe("Create note", () => {
  it("a typed title that no note has is offered, trimmed, even when other notes match it as a fragment", () => {
    expect(q("Brand new idea").create).toBe("Brand new idea");
    expect(q("   Brand new idea  ").create).toBe("Brand new idea");
    expect(q("Pump").create).toBe("Pump"); // matches Pump skid notes as a fragment, but is no note's title or alias
  });
  it("not offered when a note already has that title, that alias or that file name (any case), or when nothing is typed", () => {
    for (const t of ["Pump skid notes", "pump skid notes", "PSK", "psk", "Guide spacing", "Line 3 guides", "Line 3 guides.md", "2026-12-11"]) expect(q(t).create, t).toBeNull();
    expect(q("").create).toBeNull();
    expect(q("   ").create).toBeNull();
  });
  it("is independent of the hits: a typed title with no hit at all still offers it, and the hits stay empty", () => {
    const r = q("Totally unheard of");
    expect(r.hits).toEqual([]);
    expect(r.create).toBe("Totally unheard of");
  });
});
