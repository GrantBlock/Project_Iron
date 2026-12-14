// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { DOCS, HAND, N, SHARED_NAME, TOTAL, LOCAL_NAME, ZEBRA_LINE_TEXT, type Short } from "../test/t7-fixtures";
import { matchingLines, fieldsOf, rangesOf } from "../test/t7-oracle";
import {
  DEFAULT_FILTERS, LOCAL, activeTab, body, boot7, caretLine, editor, fullState, group, groupKeys, groupsLoc, inView, item, openNote, openSearch, panel, readGroups, resetFilters, search, searchInput, searchState, setFilters,
} from "../test/t7-ui";

// T7 acceptance (Lydia, before the code): the Search panel (Ctrl+Shift+F) in the left sidebar: full-text results grouped by note with the matching lines and the
// matches marked, filters for scope, library, folder, tag and date, a click that opens the note at the match, the tag click of T6 now ending here, and
// `__distill.state().search`. On the T4 fake bridge with the hand-checked set (test/t7-fixtures.ts, HAND). Contract: test/T7-CONTRACT.md "Search panel".

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

const keysOfShort = (ks: Short[]) => ks.map((k) => N[k]).sort();
const sortedKeys = async (page: Page) => (await groupKeys(page)).slice().sort();
const L7 = "Reference/Long log.md";

test.describe("opening, closing, where it is", () => {
  test("the Search button and Ctrl+Shift+F open the panel in the LEFT sidebar with the box focused; the library tree gives way; Escape in the box or the button again closes it", async ({ page }) => {
    await boot7(page);
    await expect(panel(page)).toBeHidden();
    await expect(page.getByTestId("library-list")).toBeVisible();
    await openSearch(page, "button");
    await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveAttribute("aria-pressed", "true");
    const left = (await page.locator('[data-col="left"]').boundingBox())!;
    const p = (await panel(page).boundingBox())!;
    expect(p.x).toBeGreaterThanOrEqual(left.x - 1);
    expect(p.x + p.width).toBeLessThanOrEqual(left.x + left.width + 1);
    expect(p.width).toBeLessThanOrEqual(282);
    await expect(page.getByTestId("library-list")).toBeHidden();
    await expect(page.getByTestId("new-note")).toBeVisible();
    await expect(page.getByTestId("quick-open")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    await expect(page.getByTestId("library-list")).toBeVisible();
    await expect(page.getByRole("button", { name: "Search", exact: true })).toHaveAttribute("aria-pressed", "false");
    await openSearch(page, "key");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(panel(page)).toBeHidden();
  });

  test("Ctrl+Shift+F works from the editor (and does not type), and when the left sidebar is collapsed it opens it", async ({ page }) => {
    await boot7(page);
    await openNote(page, LOCAL, "Projects/Pump skid notes.md");
    await editor(page).click();
    const before = await editor(page).innerText();
    await openSearch(page, "key");
    expect(await editor(page).innerText()).toBe(before);
    await page.keyboard.press("Escape");
    await page.getByTestId("collapse-left").click();
    await expect.poll(async () => (await fullState(page)).columns.left).toBe("collapsed");
    await page.keyboard.press("Control+Shift+F");
    await expect.poll(async () => (await fullState(page)).columns.left).toBe("expanded");
    await expect(panel(page)).toBeVisible();
    await expect(searchInput(page)).toBeFocused();
  });

  test("the panel fits the sidebar: no sideways scroll with every filter shown, the results scroll inside it, the footer button stays at the bottom", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "guide");
    await expect(groupsLoc(page)).toHaveCount(11);
    const m = await panel(page).evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, h: el.getBoundingClientRect().height }));
    expect(m.sw).toBeLessThanOrEqual(m.cw + 1);
    for (const id of ["search-input", "filter-library", "filter-folder", "filter-tag", "filter-updated-from", "filter-updated-to", "filters-reset"]) {
      const b = (await panel(page).getByTestId(id).boundingBox())!;
      const pb = (await panel(page).boundingBox())!;
      expect(b.x, id).toBeGreaterThanOrEqual(pb.x - 1);
      expect(b.x + b.width, id).toBeLessThanOrEqual(pb.x + pb.width + 1);
    }
    const foot = (await page.locator('[data-col="left"]').getByRole("button", { name: "Appearance" }).boundingBox())!;
    expect(foot.y).toBeGreaterThan(700);
    const last = (await groupsLoc(page).last().boundingBox())!;
    expect(last.y + last.height).toBeGreaterThan(foot.y); // 11 notes do not fit: the list scrolls
    expect(m.h).toBeLessThan(900);
  });

  test("the query and filters are kept while the panel is closed and opened again (A); the tree comes back as it was", async ({ page }) => {
    await boot7(page);
    await item(page, LOCAL, "Projects").getByTestId("folder-row").click();
    const expandedBefore = (await fullState(page)).sidebar;
    await openSearch(page);
    await search(page, "wear strip");
    await setFilters(page, { scope: "local" });
    await expect(groupsLoc(page)).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toBeHidden();
    expect((await fullState(page)).sidebar).toEqual(expandedBefore);
    await openSearch(page);
    await expect(searchInput(page)).toHaveValue("wear strip");
    await expect(groupsLoc(page)).toHaveCount(2);
    expect((await searchState(page)).filters.scope).toBe("local");
  });
});

test.describe("results: grouped by note, matching lines, matches marked", () => {
  test("'guide': 11 notes (the count says so), a title match first, each with its title, badge, place and the lines the oracle finds", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "guide");
    await expect(page.getByTestId("search-count")).toHaveText(/^11 results/);
    await expect(groupsLoc(page)).toHaveCount(11);
    const gs = await readGroups(page);
    expect(gs.slice(0, 2).map((g) => g.key).sort()).toEqual(keysOfShort(["L3", "L5"]));
    expect(gs.map((g) => g.key).sort()).toEqual(keysOfShort(HAND.guide!.set));
    for (const g of gs) {
      const d = DOCS.find((x) => `${x.library}:${x.path}` === g.key)!;
      const f = fieldsOf(d.path, d.text);
      expect(g.title, g.key).toBe(f.title);
      expect(g.badge, g.key).toBe(d.scope === "shared" ? "SHARED" : "LOCAL");
      expect(g.path, g.key).toContain(d.path);
      expect(g.path, g.key).toContain(d.library === "lib-shared" ? SHARED_NAME : d.library === "lib-local" ? LOCAL_NAME : "Shop notes");
      const want = matchingLines(f, ["guide"]).slice(0, 5);
      expect(g.lines.map((l) => ({ line: l.line, text: l.text })), g.key).toEqual(want.map((l) => ({ line: l.line, text: l.text.replace(/\s+/g, " ").trim() })));
      // Every mark is the typed word as written, and the marks of a line are the oracle's ranges.
      for (const [i, l] of g.lines.entries()) {
        const expectedMarks = rangesOf(want[i]!.text, ["guide"]).map(([a, b]) => want[i]!.text.slice(a, b));
        expect(l.marks, `${g.key}:${l.line}`).toEqual(expectedMarks);
        for (const m of l.marks) expect(m.toLowerCase()).toBe("guide");
      }
    }
  });

  test("a note with more lines than five shows five and says how many more (Long log: 70 lines say 'filler')", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "filler");
    await expect(groupsLoc(page)).toHaveCount(1);
    const g = (await readGroups(page))[0]!;
    expect(g.key).toBe(N.L7);
    expect(g.lines).toHaveLength(5);
    expect(g.more).toMatch(/65 more/);
    expect(g.lines.map((l) => l.line)).toEqual([...g.lines.map((l) => l.line)].sort((a, b) => a - b));
  });

  test("a note found by its alias or a tag only shows no lines, only its title and place; the title word is marked in the title", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "psk");
    const g = (await readGroups(page))[0]!;
    expect(g.key).toBe(N.L1);
    expect(g.lines).toEqual([]);
    await search(page, "guides");
    await expect(group(page, N.L5).getByTestId("result-title").getByTestId("result-mark")).toHaveText("guides");
  });

  test("several words: all must be in the note; every word is marked", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "guide spacing");
    expect(await sortedKeys(page)).toEqual(keysOfShort(["L2", "L5"]));
    const l2 = (await readGroups(page)).find((g) => g.key === N.L2)!;
    expect(l2.lines).toHaveLength(1);
    expect(l2.lines[0]!.marks.map((m) => m.toLowerCase())).toEqual(["guide", "spacing", "guide"]);
    await search(page, "guide retrofit zebra");
    await expect(groupsLoc(page)).toHaveCount(0);
  });

  test("nothing found: the design's words, a count of 0; nothing typed: no results, no message", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await expect(groupsLoc(page)).toHaveCount(0);
    await expect(page.getByTestId("search-empty")).toHaveCount(0);
    expect((await searchState(page)).results).toBe(0);
    await search(page, "zzzz");
    await expect(page.getByTestId("search-empty")).toHaveText("No notes match. Try a #tag or fewer words.");
    await expect(page.getByTestId("search-count")).toHaveText(/^0 results/);
    await search(page, "ump");
    await expect(page.getByTestId("search-empty")).toBeVisible();
    await search(page, "");
    await expect(page.getByTestId("search-empty")).toHaveCount(0);
  });

  test("it is a search, not a write: the library files are untouched and nothing is created", async ({ page }) => {
    const f = await boot7(page);
    await openSearch(page);
    for (const q of ["guide", "pump", "#plant", "zzzz"]) await search(page, q);
    expect(await f.ops()).toEqual([]);
  });
});

test.describe("filters: the hand-checked table, through the panel", () => {
  const FILTER_CASES = Object.entries(HAND).filter(([, h]) => h.filters && Object.keys(h.filters).length > 0);
  test("scope, library, folder, tag and date, alone and together, each give exactly the notes found by hand; Reset filters clears them", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    for (const [name, h] of FILTER_CASES) {
      await resetFilters(page);
      await search(page, h.query);
      await setFilters(page, h.filters!);
      await expect.poll(async () => sortedKeys(page), { message: name, timeout: 5000 }).toEqual(keysOfShort(h.set));
      const st = await searchState(page);
      expect(st.query, name).toBe(h.query);
      expect(st.results, name).toBe(h.set.length);
      expect(st.filters, name).toEqual({ ...DEFAULT_FILTERS, ...h.filters });
    }
    await resetFilters(page);
    expect((await searchState(page)).filters).toEqual(DEFAULT_FILTERS);
    await search(page, "guide");
    await expect(groupsLoc(page)).toHaveCount(11);
  });

  test("the scope chips: All, Local, Shared (the active one is pressed); Local and Shared narrow the list and the badges agree", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "guide");
    const chips = panel(page).getByTestId("scope-chip");
    await expect(chips).toHaveCount(3);
    expect(await chips.evaluateAll((els) => els.map((e) => [e.getAttribute("data-scope"), (e.textContent ?? "").trim().split(/\s/)[0]]))).toEqual([["all", "All"], ["shared", "Shared"], ["local", "Local"]]);
    await expect(chips.nth(0)).toHaveAttribute("aria-pressed", "true");
    await chips.nth(2).click();
    await expect(chips.nth(2)).toHaveAttribute("aria-pressed", "true");
    await expect(chips.nth(0)).toHaveAttribute("aria-pressed", "false");
    await expect(groupsLoc(page)).toHaveCount(8);
    expect((await readGroups(page)).every((g) => g.badge === "LOCAL")).toBe(true);
    await chips.nth(1).click();
    await expect(groupsLoc(page)).toHaveCount(3);
    expect((await readGroups(page)).every((g) => g.badge === "SHARED")).toBe(true);
    await chips.nth(0).click();
    await expect(groupsLoc(page)).toHaveCount(11);
  });

  test("the library filter lists 'Any' and the three libraries by name; the folder filter takes a folder path; the tag filter takes a tag with or without #, any case", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    const opts = await panel(page).getByTestId("filter-library").locator("option").evaluateAll((os) => os.map((o) => [(o as HTMLOptionElement).value, o.textContent?.trim()]));
    expect(opts).toEqual([["", "Any"], ["lib-local", LOCAL_NAME], ["lib-shop", "Shop notes"], ["lib-shared", SHARED_NAME]]);
    await search(page, "guide");
    await panel(page).getByTestId("filter-folder").fill("Projects/");
    await expect.poll(async () => (await groupKeys(page)).length).toBe(3);
    await panel(page).getByTestId("filter-folder").fill("Proj");
    await expect(groupsLoc(page)).toHaveCount(0);
    await panel(page).getByTestId("filter-folder").fill("");
    for (const t of ["plant", "#Plant", "PLANT"]) {
      await panel(page).getByTestId("filter-tag").fill(t);
      await expect.poll(async () => (await groupKeys(page)).length, { message: t }).toBe(4);
    }
    expect((await searchState(page)).filters.tag).toBe("plant"); // normalised: no #, lower case
    await panel(page).getByTestId("filter-folder").fill("Projects/");
    expect((await searchState(page)).filters.folder).toBe("Projects"); // no trailing slash
  });

  test("a #tag in the query is a tag filter (A): '#plant guide' = the tag plant and the word guide; '#idea' alone lists that tag's notes", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "#plant guide");
    expect(await sortedKeys(page)).toEqual(keysOfShort(HAND.hashTagAndWord!.set));
    await search(page, "#idea");
    expect(await sortedKeys(page)).toEqual([N.L6]);
  });

  test("with no words, the filters alone list notes by title; with neither, nothing", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await setFilters(page, { tag: "plant" });
    await expect.poll(async () => (await readGroups(page)).map((g) => g.title)).toEqual(["Conveyor retrofit", "Drive spec", "Line 3 guides", "Line 3 jam review", "Pump skid notes"]);
    expect((await readGroups(page)).every((g) => g.lines.length === 0)).toBe(true);
    await resetFilters(page);
    await expect(groupsLoc(page)).toHaveCount(0);
  });
});

test.describe("a click opens the note at the match", () => {
  test("a line far below the fold: the note opens, the caret is on that line and the line is in view", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "zebra");
    await expect(groupsLoc(page)).toHaveCount(1);
    const line = group(page, N.L7).getByTestId("result-line").first();
    const lineNo = Number(await line.getAttribute("data-line"));
    expect(lineNo).toBeGreaterThan(70);
    await line.click();
    await expect.poll(async () => (await activeTab(page))?.path).toBe(L7);
    await expect(editor(page)).toBeVisible();
    await expect.poll(() => caretLine(page), { timeout: 5000 }).toContain(ZEBRA_LINE_TEXT);
    const row = editor(page).locator(".cm-line", { hasText: ZEBRA_LINE_TEXT }).first();
    await expect.poll(() => inView(page, row), { timeout: 5000 }).toBe(true);
    // The panel is still there for the next click.
    await expect(panel(page)).toBeVisible();
    await expect(groupsLoc(page)).toHaveCount(1);
  });

  test("a heading line, the title of a note, and a second click on another line of an open note", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "wrap");
    await group(page, N.L7).getByTestId("result-line").first().click();
    await expect.poll(() => caretLine(page), { timeout: 5000 }).toContain("Wrap up");
    await search(page, "retrofit");
    expect(await groupKeys(page)).toEqual([N.L2, N.L7]);
    await group(page, N.L7).getByTestId("result-line").first().click();
    await expect.poll(() => caretLine(page), { timeout: 5000 }).toContain(ZEBRA_LINE_TEXT);
    expect((await fullState(page)).tabs.map((t) => t.path)).toEqual([L7]); // the same tab again, not a second one
    await group(page, N.L2).getByTestId("result-title").click();
    await expect.poll(async () => (await activeTab(page))?.path).toBe("Projects/Conveyor retrofit.md");
    expect((await fullState(page)).tabs).toHaveLength(2);
  });

  test("the keyboard: the first note is active; Down and Up move it; Enter opens the active note at its first match; Ctrl+Enter opens it in a new tab", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "wear strip");
    await expect(groupsLoc(page)).toHaveCount(3);
    let gs = await readGroups(page);
    expect(gs.map((g) => g.active)).toEqual([true, false, false]);
    await page.keyboard.press("ArrowDown");
    gs = await readGroups(page);
    expect(gs.map((g) => g.active)).toEqual([false, true, false]);
    await page.keyboard.press("ArrowUp");
    gs = await readGroups(page);
    expect(gs[0]!.active).toBe(true);
    await page.keyboard.press("ArrowDown");
    const second = gs[1]!;
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await activeTab(page))?.path).toBe(second.key.slice(second.key.indexOf(":") + 1));
    await expect.poll(() => caretLine(page), { timeout: 5000 }).toContain(second.lines[0]!.text);
    // Ctrl+Enter: the same note in another tab.
    await searchInput(page).focus();
    await page.keyboard.press("Control+Enter");
    await expect.poll(async () => (await fullState(page)).tabs.length).toBe(2);
    expect((await fullState(page)).tabs.map((t) => t.path)).toEqual(Array(2).fill(second.key.slice(second.key.indexOf(":") + 1)));
  });
});

test.describe("the tag click of T6 now ends here", () => {
  test("a click on a tag in the left Tags tree opens the Search panel with that tag as the filter and no words: the notes that carry it or a tag below it", async ({ page }) => {
    await boot7(page);
    await page.getByTestId("tag-tree").locator('[data-tag="plant"] [data-testid="tag-label"]').click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByTestId("filter-tag")).toHaveValue("plant");
    await expect(searchInput(page)).toHaveValue("");
    await expect.poll(async () => (await readGroups(page)).map((g) => g.title)).toEqual(["Conveyor retrofit", "Drive spec", "Line 3 guides", "Line 3 jam review", "Pump skid notes"]);
    expect((await searchState(page)).filters.tag).toBe("plant");
    await expect(page.getByTestId("tag-results")).toHaveCount(0); // T6's own list is gone
    await group(page, N.H1).getByTestId("result-title").click();
    await expect.poll(async () => (await activeTab(page))?.path).toBe("Specs/Drive spec.md");
  });

  test("a nested tag, and the note's own tag chip in the right panel, do the same", async ({ page }) => {
    await boot7(page);
    await openNote(page, LOCAL, "Projects/Pump skid notes.md");
    await body(page, "tags-properties").locator('[data-testid="note-tag"][data-tag="plant/line-2"]').click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByTestId("filter-tag")).toHaveValue("plant/line-2");
    await expect.poll(async () => groupKeys(page)).toEqual([N.L1]);
    await resetFilters(page);
    await page.keyboard.press("Escape");
    await page.getByTestId("tag-tree").locator('[data-tag="plant"] [data-testid="tag-toggle"]').click();
    await page.getByTestId("tag-tree").locator('[data-tag="plant/line-3"] [data-testid="tag-label"]').click();
    await expect.poll(async () => (await groupKeys(page)).slice().sort()).toEqual(keysOfShort(HAND.tagLine3!.set));
  });
});

test.describe("__distill.state().search", () => {
  test("{ query, filters, results, indexedNotes, lastBuildMs, source } and nothing else; counts and the typed text, no results themselves", async ({ page }) => {
    await boot7(page);
    const s0 = await searchState(page);
    expect(Object.keys(s0).sort()).toEqual(["filters", "indexedNotes", "lastBuildMs", "query", "results", "source"]);
    expect(s0).toMatchObject({ query: "", filters: DEFAULT_FILTERS, results: 0, indexedNotes: TOTAL, source: "files" });
    expect(typeof s0.lastBuildMs).toBe("number");
    expect(s0.lastBuildMs).toBeGreaterThanOrEqual(0);
    expect(Object.keys(s0.filters).sort()).toEqual(["folder", "library", "scope", "tag", "updatedFrom", "updatedTo"]);
    await openSearch(page);
    await search(page, "guide");
    await setFilters(page, { scope: "shared", updatedFrom: "2026-12-01" });
    await expect.poll(async () => (await searchState(page)).results).toBe(3);
    expect(await searchState(page)).toMatchObject({ query: "guide", results: 3, indexedNotes: TOTAL, filters: { ...DEFAULT_FILTERS, scope: "shared", updatedFrom: "2026-12-01" } });
    const fresh = await page.evaluate(() => {
      type H = { __distill: { state: () => { search: { query: string; filters: { scope: string }; results: number } } } };
      const hook = (window as unknown as H).__distill;
      const a = hook.state().search;
      const b = hook.state().search;
      a.query = "changed";
      a.filters.scope = "all";
      return { distinct: a !== b && a.filters !== b.filters, intact: hook.state().search.query === "guide" && hook.state().search.filters.scope === "shared" };
    });
    expect(fresh).toEqual({ distinct: true, intact: true });
  });

  test("an empty device: zero notes indexed, nothing found, no error", async ({ page }) => {
    await boot7(page, { host: "online", libraries: [{ id: "lib-local", name: "Plant Notes", scope: "local", files: {} }] }, false);
    await expect.poll(async () => (await searchState(page)).lastBuildMs, { timeout: 10_000 }).not.toBeNull();
    expect(await searchState(page)).toMatchObject({ query: "", results: 0, indexedNotes: 0 });
    await openSearch(page);
    await search(page, "anything");
    await expect(page.getByTestId("search-empty")).toBeVisible();
  });
});
