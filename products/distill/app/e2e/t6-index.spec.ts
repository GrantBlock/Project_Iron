// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { parseLinks, parseNote } from "../src/model";
import type { T4Seed } from "../test/t4-fake-bridge";
import { allTexts, expectedTagCounts, expectedTagTree, noteCount, t6Seed, tagsOfText, type ExpectedTagNode } from "../test/t6-fixtures";
import { LOCAL, PUMP, SHARED, SHOP, activeTab, body, boot, editor, indexOf, noteRow, openNote, renameInSidebar, state, textsOf, typeAtEnd } from "../test/t6-ui";

// T6 acceptance (Lydia, before the code): the left sidebar's Tags tree, `__distill.state().index`, and the index rebuilt from the
// files equal to the one kept up to date after a scripted series of edits ([T6-4] and [T6-6] of the ticket). Every number below
// is computed from the fixture files, not typed (except the unresolved count, which the comments derive). Contract: test/T6-CONTRACT.md.

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

const enc = (s: string) => new TextEncoder().encode(s);
const linksIn = (texts: string[]) => texts.reduce((n, t) => n + parseLinks(parseNote(enc(t))).length, 0);
const ready = (page: Page, n = noteCount()) => expect.poll(async () => (await indexOf(page)).notes, { timeout: 10_000 }).toBe(n);
const tree = (page: Page) => page.getByTestId("tag-tree");
const rows = (page: Page) => tree(page).getByTestId("tag-row");

interface Row { tag: string; depth: number; count: number }
const flatten = (nodes: ExpectedTagNode[]): Row[] => nodes.flatMap((n) => [{ tag: n.tag, depth: n.depth, count: n.count }, ...flatten(n.children)]);
async function expandAll(page: Page) {
  for (let i = 0; i < 20; i++) {
    const closed = tree(page).locator('[data-testid="tag-row"] [data-testid="tag-toggle"][aria-expanded="false"]');
    if ((await closed.count()) === 0) return;
    await closed.first().click();
  }
}
const visibleRows = async (page: Page): Promise<Row[]> =>
  rows(page).evaluateAll((els) =>
    els.map((e) => ({ tag: e.getAttribute("data-tag")!, depth: Number(e.getAttribute("data-depth")), count: Number((e.querySelector('[data-testid="tag-count"]')?.textContent ?? "").trim()) })),
  );

test.describe("[T6-4] the Tags tree in the left sidebar", () => {
  test("every tag with the number of notes that carry it (front matter and inline, once per note); nested tags as a tree; a parent counts its children's notes", async ({ page }) => {
    await boot(page);
    await ready(page);
    await expect(page.getByRole("heading", { name: "Tags", exact: true })).toBeVisible();
    const expected = expectedTagTree(allTexts());
    // Top level first: collapsed parents (A).
    const top = await visibleRows(page);
    expect(top).toEqual(expected.map((n) => ({ tag: n.tag, depth: 0, count: n.count })));
    // A parent has a toggle; a leaf has none.
    await expect(tree(page).locator('[data-tag="plant"] [data-testid="tag-toggle"]')).toHaveAttribute("aria-expanded", "false");
    await expect(tree(page).locator('[data-tag="hub"] [data-testid="tag-toggle"]')).toHaveCount(0);
    await expandAll(page);
    expect(await visibleRows(page)).toEqual(flatten(expected));
    // The tag counted by hand for one case the test is about: inline and front matter on one note count once, other case too.
    const triumph = allTexts().filter((t) => tagsOfText(t).includes("triumph"));
    expect(triumph).toHaveLength(1);
    await expect(tree(page).locator('[data-tag="triumph"] [data-testid="tag-count"]')).toHaveText("1");
    // Tags in code, in a URL fragment and inside links are not tags.
    for (const bad of ["fencedtag", "fakeinline", "frag", "Spacing rules", "spacing rules"]) await expect(tree(page).locator(`[data-tag="${bad}"]`)).toHaveCount(0);
    // A tag counted in two libraries adds up.
    const plantNotes = allTexts().filter((t) => tagsOfText(t).some((x) => x === "plant" || x.startsWith("plant/")));
    await expect(tree(page).locator('[data-tag="plant"] [data-testid="tag-count"]')).toHaveText(String(plantNotes.length));
  });

  test("a click on a tag opens the Search panel filtered to it: the notes that carry it or a tag below it, from every library; a click on a note opens it; Reset filters clears the tag and the full tree is back", async ({ page }) => {
    await boot(page);
    await ready(page);
    await tree(page).locator('[data-tag="plant"] [data-testid="tag-label"]').click();
    const results = page.getByTestId("search-panel");
    await expect(results).toBeVisible();
    await expect(results.getByTestId("filter-tag")).toHaveValue("plant");
    const seed = t6Seed();
    const want = seed.libraries
      .flatMap((l) => Object.entries(l.files).filter(([, v]) => typeof v === "string").map(([p, v]) => ({ lib: l.id, p, tags: tagsOfText(v as string) })))
      .filter((n) => n.tags.some((t) => t === "plant" || t.startsWith("plant/")))
      .map((n) => `${n.lib}:${n.p}`)
      .sort();
    await expect.poll(() => results.getByTestId("result-group").count()).toBe(want.length);
    const got = await results.getByTestId("result-group").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-library")}:${e.getAttribute("data-path")}`).sort());
    expect(got).toEqual(want);
    await results.getByTestId("result-group").filter({ hasText: "Last" }).getByTestId("result-title").click();
    await expect.poll(async () => (await activeTab(page))?.path).toBe("zeta/Last.md");
    // The T7 way to clear the tag filter: Reset filters; then closing the panel brings the whole tag tree back.
    await results.getByTestId("filters-reset").click();
    await expect(results.getByTestId("filter-tag")).toHaveValue("");
    await expect(results.getByTestId("result-group")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(results).toBeHidden();
    await expect(tree(page)).toBeVisible();
    expect(await visibleRows(page)).toEqual(expectedTagTree(allTexts()).map((n) => ({ tag: n.tag, depth: 0, count: n.count })));
  });

  test("a nested tag filters by itself, and the note's own tag chip does the same", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    await ready(page);
    await body(page, "tags-properties").locator('[data-testid="note-tag"][data-tag="plant/line-2"]').click();
    const panel = page.getByTestId("search-panel");
    await expect(panel.getByTestId("filter-tag")).toHaveValue("plant/line-2");
    await expect.poll(() => panel.getByTestId("result-group").count()).toBe(2);
    const chipGot = await panel.getByTestId("result-group").evaluateAll((els) => els.map((e) => e.getAttribute("data-path")!).sort());
    expect(chipGot).toEqual(["Projects/Conveyor retrofit.md", PUMP]);
    // The same through the left Tags tree: close the panel, open the tag's parent, click the nested tag.
    await panel.getByTestId("filters-reset").click();
    await page.keyboard.press("Escape");
    await tree(page).locator('[data-tag="plant"] [data-testid="tag-toggle"]').click();
    await tree(page).locator('[data-tag="plant/line-2"] [data-testid="tag-label"]').click();
    await expect(panel.getByTestId("filter-tag")).toHaveValue("plant/line-2");
    await expect.poll(() => panel.getByTestId("result-group").count()).toBe(2);
    const treeGot = await panel.getByTestId("result-group").evaluateAll((els) => els.map((e) => e.getAttribute("data-path")!).sort());
    expect(treeGot).toEqual(["Projects/Conveyor retrofit.md", PUMP]);
  });

  test("counts follow edits: a tag typed in a note appears, a note another program deletes takes its tags with it", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, "Daily/2026-12-11.md");
    await ready(page);
    await typeAtEnd(page, "\nA new tag #fresh-one here.");
    await expect(tree(page).locator('[data-tag="fresh-one"] [data-testid="tag-count"]')).toHaveText("1", { timeout: 5000 });
    await f.externalDelete(LOCAL, "zeta/Last.md");
    await expect(tree(page).locator('[data-tag="last"]')).toHaveCount(0, { timeout: 5000 });
    await expect(tree(page).locator('[data-tag="plant"] [data-testid="tag-count"]')).toHaveText(String(allTexts().filter((t) => tagsOfText(t).some((x) => x === "plant" || x.startsWith("plant/"))).length - 1));
  });
});

test.describe("[T6-7] __distill.state().index", () => {
  test("{ notes, links, unresolved, tags } and nothing else, counts only, a fresh plain object each call", async ({ page }) => {
    await boot(page);
    await ready(page);
    const idx = await indexOf(page);
    expect(Object.keys(idx).sort()).toEqual(["links", "notes", "tags", "unresolved"]);
    const texts = allTexts();
    expect(idx.notes).toBe(noteCount());
    expect(idx.links).toBe(linksIn(texts));
    // Unresolved: [[Ghost note]] in Index and [[Nowhere]] in Drive spec. [[Drive spec]], [[Index]], [[Pump skid notes]] from other libraries
    // and [[Line 3 guides]] in the shop note are found in another library, so they do not count.
    expect(idx.unresolved).toBe(2);
    expect(idx.tags).toEqual(expectedTagCounts(texts));
    for (const v of Object.values(idx.tags)) expect(Number.isInteger(v)).toBe(true);
    const fresh = await page.evaluate(() => {
      type H = { __distill: { state: () => { index: { notes: number; tags: Record<string, number> } } } };
      const hook = (window as unknown as H).__distill;
      const a = hook.state();
      const b = hook.state();
      a.index.notes = -1;
      a.index.tags.nonsense = 99;
      const c = hook.state();
      return { distinct: a.index !== b.index && a.index.tags !== b.index.tags, unchanged: c.index.notes !== -1 && !("nonsense" in c.index.tags), plain: JSON.stringify(b.index) === JSON.stringify(JSON.parse(JSON.stringify(b.index))) };
    });
    expect(fresh).toEqual({ distinct: true, unchanged: true, plain: true });
  });

  test("an empty device: zeros", async ({ page }) => {
    await boot(page, { host: "online", libraries: [{ id: "lib-local", name: "Plant Notes", scope: "local", files: {} }] }, false);
    expect(await indexOf(page)).toEqual({ notes: 0, links: 0, unresolved: 0, tags: {} });
  });
});

test.describe("[T6-6] the index rebuilt from scratch equals the one kept up to date", () => {
  test("after a scripted series of edits: typing, other programs, a rename, a new note, a deletion", async ({ page, context }) => {
    const f = await boot(page);
    await ready(page);
    // 1. a link to nothing and a tag, typed into a note
    await openNote(page, LOCAL, "Daily/2026-12-11.md");
    await typeAtEnd(page, "\nSee [[Nowhere again]] #fresh");
    await page.keyboard.press("ArrowUp"); // the caret leaves the line, so its link is drawn rendered
    // 2. another program creates the note a link was waiting for
    await f.external(LOCAL, "Ghost note.md", "---\naliases: [Spook]\n---\n# Ghost note\n\nWaiting since the start. #ghost\n");
    // 3. another program edits a Shared note
    await f.external(SHARED, "Handbook.md", "# Handbook\n\nSee [[Drive spec]] and [[Index]] and [[Spook]]. #handbook #fresh\n");
    // 4. another program deletes a note
    await f.externalDelete(LOCAL, "zeta/Last.md");
    // 5. a rename in the sidebar (rewrites Index's link)
    await renameInSidebar(page, LOCAL, "Archive/Old plan.md", "Plan B");
    // 6. a new note with a link to nothing
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("# Brand new\n\n[[Brand new two]] #fresh");
    await page.keyboard.press("ArrowUp"); // the caret leaves the line, so its link is drawn rendered
    await expect.poll(async () => (await f.notes(LOCAL)).concat(await f.notes(SHOP), await f.notes(SHARED)).some((p) => p.endsWith("Brand new.md")), { timeout: 5000 }).toBe(true);
    await expect.poll(async () => (await activeTab(page))?.dirty, { timeout: 5000 }).toBe(false);

    // What the files now say.
    const final: T4Seed["libraries"] = [];
    const seed = t6Seed();
    for (const l of seed.libraries) final.push({ ...l, files: await textsOf(f, l.id) });
    const texts = final.flatMap((l) => Object.values(l.files).filter((v): v is string => typeof v === "string"));
    const want = { notes: texts.length, links: linksIn(texts), tags: expectedTagCounts(texts) };
    expect(want.notes).toBe(noteCount() - 1 + 1 + 1); // -Last, +Ghost note, +Brand new
    // Unresolved: Nowhere (Drive spec), Nowhere again, Brand new two. Ghost note and Spook are found now.
    await expect.poll(() => indexOf(page), { timeout: 10_000 }).toEqual({ ...want, unresolved: 3 });
    expect(Object.keys((await indexOf(page)).tags)).toEqual(expect.arrayContaining(["fresh", "ghost"]));
    expect((await indexOf(page)).tags).not.toHaveProperty("last");

    // A device that starts from those files has built its index from scratch: it must say the same, tree and backlinks included.
    const other = await context.newPage();
    await boot(other, { host: "online", libraries: final });
    await ready(other, want.notes);
    expect(await indexOf(other)).toEqual(await indexOf(page));
    await expandAll(page);
    await expandAll(other);
    expect(await visibleRows(other)).toEqual(await visibleRows(page));
    for (const p of [page, other]) await openNote(p, LOCAL, PUMP);
    const backlinks = (p: Page) => body(p, "backlinks").getByTestId("backlink-line").allTextContents();
    expect((await backlinks(other)).slice().sort()).toEqual((await backlinks(page)).slice().sort());
    expect((await backlinks(other)).length).toBeGreaterThan(5);
    await expect(noteRow(other, LOCAL, "Archive/Plan B.md")).toBeVisible();
    expect((await state(other)).index).toEqual((await state(page)).index);
  });
});
