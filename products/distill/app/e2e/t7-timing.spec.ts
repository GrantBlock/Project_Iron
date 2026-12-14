// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";
import { gen5000 } from "../test/fixtures/gen-5000";
import type { T4Seed } from "../test/t4-fake-bridge";
import { expectedKeys, fieldsOf, tokensOf, type Doc } from "../test/t7-oracle";
import { RENDER_LIMIT, boot7, groupsLoc, openPalette, openSearch, palette, quickKeys, searchState, timeQuery } from "../test/t7-ui";

// T7 acceptance (Lydia, before the code), ticket bullet 1, browser half: 5,000 generated notes in one Local library on the fake bridge, warm index. From the
// keystroke (the box's `input` event) to the results shown (the count and the rendered notes), a title query and a body-text query each take under 1 s;
// so does Quick open. SPEC success criterion 3. (A: measured in the cloud runner; the budget is not relaxed.) The Electron half is
// e2e-electron/t7-search.spec.ts. Contract: test/T7-CONTRACT.md "Timing".

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 }, actionTimeout: 30_000 });
test.describe.configure({ timeout: 300_000 });

const BUDGET_MS = 1000;
const g = gen5000();
const LIB = "lib-big";
const seed: T4Seed = { host: "online", libraries: [{ id: LIB, name: "Big library", scope: "local", files: Object.fromEntries(g.notes.map((n) => [n.path, n.text])) }] };
const docs: Doc[] = g.notes.map((n) => ({ library: LIB, scope: "local", path: n.path, text: n.text }));
const clear = async (page: import("@playwright/test").Page, box: "search-input" | "quick-input") => {
  await page.getByTestId(box).fill("");
  if (box === "search-input") await expect.poll(async () => (await searchState(page)).results).toBe(0);
  else await expect(page.getByTestId("quick-count")).toHaveText(/\d+ results?/);
};

test("5,000 notes: the index is built, then a title query and a body-text query show their results in under 1 s from the keystroke", async ({ page }) => {
  await boot7(page, seed, false);
  await expect.poll(async () => (await searchState(page)).indexedNotes, { timeout: 200_000, intervals: [500] }).toBe(5000);
  const st = await searchState(page);
  expect(typeof st.lastBuildMs).toBe("number");
  await openSearch(page);

  const titleWant = g.titleNeedleCount;
  const bodyWant = g.bodyNeedleCount;
  // The first run of each kind is the cold one for the DOM; the budget is for the warm index, so each query is run twice and BOTH must be under 1 s.
  const timings: Record<string, number[]> = {};
  const run = async (name: string, query: string, want: number) => {
    timings[name] = [];
    for (let i = 0; i < 2; i++) {
      await clear(page, "search-input");
      const ms = await timeQuery(page, { box: "search", query, expectedText: new RegExp(`^${want} results?\\b`), rows: Math.min(want, RENDER_LIMIT) });
      timings[name]!.push(ms);
    }
  };
  await run("title", g.titleNeedle, titleWant);
  await run("body", g.bodyNeedle, bodyWant);
  for (const [name, ms] of Object.entries(timings)) for (const t of ms) expect(t, `${name} ${ms.join(", ")} ms`).toBeLessThan(BUDGET_MS);

  // The notes shown are the right ones.
  await clear(page, "search-input");
  await page.getByTestId("search-input").fill(g.titleNeedle);
  await expect(groupsLoc(page)).toHaveCount(titleWant);
  const shown = (await groupsLoc(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-path")!))).sort();
  expect(shown).toEqual(g.notes.filter((n) => tokensOf(fieldsOf(n.path, n.text).title).includes(g.titleNeedle)).map((n) => n.path).sort());
});

test("5,000 notes: a word in thousands of notes counts them all, shows the first 100 and says so; Quick open answers under 1 s too", async ({ page }) => {
  await boot7(page, seed, false);
  await expect.poll(async () => (await searchState(page)).indexedNotes, { timeout: 200_000, intervals: [500] }).toBe(5000);
  await openSearch(page);
  const want = expectedKeys(docs, g.commonWord).length;
  expect(want).toBeGreaterThan(RENDER_LIMIT);
  const ms = await timeQuery(page, { box: "search", query: g.commonWord, expectedText: new RegExp(`^${want} results?\\b`), rows: RENDER_LIMIT });
  expect(ms).toBeLessThan(BUDGET_MS);
  await expect(groupsLoc(page)).toHaveCount(RENDER_LIMIT);
  const trunc = page.getByTestId("search-truncated");
  await expect(trunc).toBeVisible();
  await expect(trunc).toContainText(String(RENDER_LIMIT));
  await expect(trunc).toContainText(String(want));
  expect((await searchState(page)).results).toBe(want);
  // A longer query that narrows it down shows everything again, no truncation note.
  await page.getByTestId("search-input").fill(`${g.commonWord} ${g.bodyNeedle}`);
  await expect(trunc).toHaveCount(0);
  await page.keyboard.press("Escape");

  await openPalette(page);
  // The palette lists at most 20 rows (A, the default limit); the twenty notes with the needle in the title are the first twenty.
  const qms = await timeQuery(page, { box: "quick", query: g.titleNeedle, expectedText: /^20 results\b/, rows: 20 });
  expect(qms).toBeLessThan(BUDGET_MS);
  const keys = await quickKeys(page);
  const wantTitles = g.notes.filter((n) => tokensOf(fieldsOf(n.path, n.text).title).includes(g.titleNeedle)).map((n) => `${LIB}:${n.path}`).sort();
  expect(keys).toHaveLength(20);
  expect(keys.slice().sort()).toEqual(wantTitles);
  await expect(palette(page)).toBeVisible();
});
