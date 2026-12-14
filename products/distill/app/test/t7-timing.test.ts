// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T7 acceptance (Lydia, before the code), ticket bullet 1, unit half: 5,000 fixture notes (test/fixtures/gen-5000.ts), warm index, a title query and a body
// query each return in under 1 s (A: measured here on the cloud runner; the budget is not relaxed). SPEC success criterion 3. The e2e halves
// (keystroke to results shown, in the page and in Electron) are e2e/t7-timing.spec.ts and e2e-electron/t7-search.spec.ts.
import { beforeAll, describe, expect, it } from "vitest";
import { createSearchIndex, loadSearchIndex, type SearchIndex } from "../src/search/engine";
import { gen5000 } from "./fixtures/gen-5000";
import { expectedKeys, fieldsOf, tokensOf, type Doc } from "./t7-oracle";

const BUDGET_MS = 1000;
const g = gen5000();
const docs: Doc[] = g.notes.map((n, i) => ({ library: i % 2 === 0 ? "lib-a" : "lib-b", scope: i % 2 === 0 ? "local" : "shared", path: n.path, text: n.text }));
const key = (h: { library: string; path: string }) => `${h.library}:${h.path}`;
let ix: SearchIndex;
let buildMs = 0;

const timed = <T>(fn: () => T): { out: T; ms: number } => {
  const t0 = performance.now();
  const out = fn();
  return { out, ms: performance.now() - t0 };
};
/** Three runs, the worst one counts (a warm index, no GC luck). */
const worst = <T>(fn: () => T): { out: T; ms: number } => {
  let w = timed(fn);
  for (let i = 0; i < 2; i++) {
    const t = timed(fn);
    if (t.ms > w.ms) w = t;
  }
  return w;
};

beforeAll(() => {
  const t0 = performance.now();
  ix = createSearchIndex();
  for (const d of docs) ix.update({ library: d.library, scope: d.scope, path: d.path }, d.text);
  buildMs = performance.now() - t0;
  // Warm: one query of each kind before anything is timed.
  ix.search("warm up query");
  ix.quickOpen("warm");
}, 120_000);

describe("5,000 notes, warm index", () => {
  it("indexes all 5,000 notes (the build itself has no budget here, but a build over a minute is a failure of its own)", () => {
    expect(ix.size()).toBe(5000);
    expect(buildMs).toBeLessThan(60_000);
  });

  it("a TITLE query returns in under 1 s, with the right notes", () => {
    const { out, ms } = worst(() => ix.search(g.titleNeedle));
    expect(ms).toBeLessThan(BUDGET_MS);
    expect(out).toHaveLength(g.titleNeedleCount);
    expect(out.every((h) => tokensOf(h.title).includes(g.titleNeedle))).toBe(true);
    expect(out.map(key).sort()).toEqual(expectedKeys(docs.filter((d) => tokensOf(fieldsOf(d.path, d.text).title).includes(g.titleNeedle)), g.titleNeedle));
  });

  it("a BODY-text query returns in under 1 s, with the right notes and the line that holds the word", () => {
    const { out, ms } = worst(() => ix.search(g.bodyNeedle));
    expect(ms).toBeLessThan(BUDGET_MS);
    expect(out).toHaveLength(g.bodyNeedleCount);
    for (const h of out) {
      expect(h.matches).toHaveLength(1);
      expect(h.matches[0]!.text).toBe(`Tagged with ${g.bodyNeedle} for the audit.`);
      expect(h.matches[0]!.ranges).toEqual([[12, 12 + g.bodyNeedle.length]]);
    }
  });

  it("as-you-type prefixes of both needles are just as fast and give the same notes", () => {
    for (const needle of [g.titleNeedle, g.bodyNeedle]) {
      const full = ix.search(needle).map(key).sort();
      for (const len of [3, 4, needle.length - 1]) {
        const { out, ms } = worst(() => ix.search(needle.slice(0, len)));
        expect(ms, needle.slice(0, len)).toBeLessThan(BUDGET_MS);
        expect(out.map(key).sort()).toEqual(full); // no other word of the lists starts like these
      }
    }
  });

  it("a word that is in thousands of notes, and a two-word query, are under 1 s and equal the slow oracle's set", () => {
    for (const q of [g.commonWord, `${g.commonWord} guide`, "dolor sit amet"]) {
      const { out, ms } = worst(() => ix.search(q));
      expect(ms, q).toBeLessThan(BUDGET_MS);
      expect(out.map(key).sort(), q).toEqual(expectedKeys(docs, q));
    }
    expect(ix.search(g.commonWord).length).toBeGreaterThan(1500);
  });

  it("filters on 5,000 notes: scope, library, folder, tag and date, each under 1 s and each equal to the oracle", () => {
    const cases: [string, Parameters<SearchIndex["search"]>[1]][] = [
      ["pump", { scope: "shared" }],
      ["pump", { library: "lib-a" }],
      ["pump", { folder: "Area 03" }],
      ["pump", { tag: "plant" }],
      ["pump", { updatedFrom: "2026-03-01", updatedTo: "2026-04-30" }],
      ["", { tag: "plant/line-2" }],
    ];
    for (const [q, f] of cases) {
      const { out, ms } = worst(() => ix.search(q, f));
      expect(ms, `${q} ${JSON.stringify(f)}`).toBeLessThan(BUDGET_MS);
      expect(out.map(key).sort(), `${q} ${JSON.stringify(f)}`).toEqual(expectedKeys(docs, q, f));
    }
  });

  it("Quick open on 5,000 titles: under 1 s, the twenty needle titles first", () => {
    const { out, ms } = worst(() => ix.quickOpen(g.titleNeedle, { limit: 100 }));
    expect(ms).toBeLessThan(BUDGET_MS);
    const want = docs.filter((d) => tokensOf(fieldsOf(d.path, d.text).title).includes(g.titleNeedle)).map(key).sort();
    expect(out.hits.slice(0, g.titleNeedleCount).map(key).sort()).toEqual(want);
    expect(timed(() => ix.quickOpen("pmp skd")).ms).toBeLessThan(BUDGET_MS); // fuzzy, the worst case for a scan
    expect(timed(() => ix.quickOpen("")).ms).toBeLessThan(BUDGET_MS);
  });

  it("a change shows at once: one note rewritten, the new word found under 1 s later (incremental, no rebuild)", () => {
    const d = docs[1234]!;
    const { ms } = timed(() => ix.update({ library: d.library, scope: d.scope, path: d.path }, "# Changed\n\nnarwhalwhistle\n"));
    expect(ms).toBeLessThan(BUDGET_MS);
    const found = timed(() => ix.search("narwhalwhistle"));
    expect(found.out.map(key)).toEqual([key(d)]);
    expect(found.ms).toBeLessThan(BUDGET_MS);
    ix.update({ library: d.library, scope: d.scope, path: d.path }, d.text);
    expect(ix.search("narwhalwhistle")).toEqual([]);
    expect(ix.size()).toBe(5000);
  });

  it("the cache of 5,000 notes loads back to an index that answers the same, within a generous second budget of its own", () => {
    const text = ix.serialize();
    const { out: back, ms } = timed(() => loadSearchIndex(text));
    expect(back).not.toBeNull();
    expect(ms).toBeLessThan(10_000);
    expect(back!.size()).toBe(5000);
    for (const q of [g.titleNeedle, g.bodyNeedle, g.commonWord]) expect(back!.search(q).map(key), q).toEqual(ix.search(q).map(key));
    expect(worst(() => back!.search(g.bodyNeedle)).ms).toBeLessThan(BUDGET_MS);
  }, 60_000);
});
