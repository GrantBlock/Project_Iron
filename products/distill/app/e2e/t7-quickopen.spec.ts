// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";
import { N, SHARED as SHARED_ID, SHARED_NAME, TOTAL } from "../test/t7-fixtures";
import { LOCAL, SHARED, activeTab, boot7, editor, folderRow, fullState, openNote, openPalette, palette, quickCreate, quickInput, quickKeys, quickRows, searchState, stateOf } from "../test/t7-ui";

// T7 acceptance (Lydia, before the code): Quick open, Ctrl+K, replacing T4's stub. A palette in the design's frame (Search.dc.html): a box over the
// viewing area with one input, a list of notes by title, alias or path, recent first, Enter to open, Ctrl+Enter for a new tab, and a "Create note"
// row when the typed title is new. On the T4 fake bridge with the hand-checked set (test/t7-fixtures.ts). Contract: test/T7-CONTRACT.md "Quick open".

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

const L1 = "Projects/Pump skid notes.md";
const L2 = "Projects/Conveyor retrofit.md";
const L4 = "Daily/2026-12-11.md";
const tabsOf = async (page: import("@playwright/test").Page) => (await fullState(page)).tabs.map((t) => t.path);

test.describe("opening and closing", () => {
  test("Ctrl+K opens the palette over the page with the box focused; Escape closes it and gives the focus back; nothing is typed into the note", async ({ page }) => {
    const f = await boot7(page);
    await openNote(page, LOCAL, L1);
    await editor(page).click();
    const before = await editor(page).innerText();
    await page.keyboard.press("Control+k");
    await expect(palette(page)).toBeVisible();
    await expect(palette(page)).toHaveAttribute("role", "dialog");
    await expect(quickInput(page)).toBeFocused();
    await expect(quickInput(page)).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(palette(page)).toBeHidden();
    await expect(editor(page)).toBeFocused();
    expect(await editor(page).innerText()).toBe(before);
    expect((await fullState(page)).tabs[0]!.dirty).toBe(false);
    expect(await f.ops()).toEqual([]);
  });

  test("the Quick open button opens it too; a click outside (on the scrim) closes it; reopened, it is empty again", async ({ page }) => {
    await boot7(page);
    await openPalette(page, "button");
    await page.keyboard.type("psk");
    await page.getByTestId("quick-scrim").click({ position: { x: 600, y: 700 } });
    await expect(palette(page)).toBeHidden();
    await openPalette(page);
    await expect(quickInput(page)).toHaveValue("");
  });

  test("it shows a count, an Esc key and the key hints, as the design does", async ({ page }) => {
    await boot7(page);
    await openPalette(page);
    await expect(page.getByTestId("quick-count")).toHaveText(new RegExp(`^${TOTAL} results`));
    await expect(page.getByTestId("quick-esc")).toHaveText("Esc");
    const hints = await page.getByTestId("quick-footer").innerText();
    expect(hints).toMatch(/Enter open/);
    expect(hints).toMatch(/Ctrl\+Enter open/);
    expect(hints).toMatch(/move/);
    await quickInput(page).fill("psk");
    await expect(page.getByTestId("quick-count")).toHaveText(/^1 result(?!s)/);
  });

  test("the old stub is gone: no notice says Quick open arrives later, and opening it writes nothing", async ({ page }) => {
    const f = await boot7(page);
    await page.getByTestId("quick-open").click();
    await expect(palette(page)).toBeVisible();
    await expect(page.getByTestId("sidebar-notice")).toBeHidden();
    await page.keyboard.press("Escape");
    expect(await f.ops()).toEqual([]);
  });
});

test.describe("what it lists", () => {
  test("with nothing typed: the notes opened last come first, newest first, then every other note by title", async ({ page }) => {
    await boot7(page);
    await openNote(page, LOCAL, L4);
    await openNote(page, LOCAL, L1);
    await openPalette(page);
    const keys = await quickKeys(page);
    expect(keys).toHaveLength(TOTAL);
    expect(keys.slice(0, 2)).toEqual([N.L1, N.L4]);
    await expect(quickRows(page).nth(0)).toHaveAttribute("data-via", "recent");
    await expect(quickRows(page).nth(1)).toHaveAttribute("data-via", "recent");
    const titles = await quickRows(page).evaluateAll((els) => els.map((e) => (e.querySelector('[data-testid="result-title"]') as HTMLElement).innerText.trim().toLowerCase()));
    const rest = titles.slice(2);
    expect(rest).toEqual([...rest].sort());
    await expect(quickRows(page).first()).toHaveAttribute("aria-selected", "true");
  });

  test("each row: the note's title, a Local or Shared badge, and its place (library and path); a Shared note of an offline host is flagged", async ({ page }) => {
    await boot7(page);
    await openPalette(page);
    await quickInput(page).fill("drive spec");
    const row = quickRows(page).first();
    await expect(row).toHaveAttribute("data-library", SHARED_ID);
    await expect(row).toHaveAttribute("data-path", "Specs/Drive spec.md");
    await expect(row.getByTestId("result-title")).toHaveText("Drive spec");
    await expect(row.getByTestId("result-badge")).toHaveText(/^shared$/i);
    await expect(row.getByTestId("result-path")).toContainText(`${SHARED_NAME}/Specs/Drive spec.md`);
    await expect(row.getByTestId("offline-flag")).toHaveCount(0);
    await quickInput(page).fill("filament");
    await expect(quickRows(page).first().getByTestId("result-badge")).toHaveText(/^local$/i);
  });

  test("an alias finds its note: the row says it came by the alias and shows it", async ({ page }) => {
    await boot7(page);
    await openPalette(page);
    await quickInput(page).fill("psk");
    await expect(quickRows(page)).toHaveCount(1);
    const row = quickRows(page).first();
    await expect(row).toHaveAttribute("data-path", L1);
    await expect(row).toHaveAttribute("data-via", "alias");
    await expect(row.getByTestId("result-title")).toHaveText("Pump skid notes");
    await expect(row.getByTestId("quick-matched")).toContainText("PSK");
  });

  test("by title (any case, a part of it), by letters in order (fuzzy), and by path", async ({ page }) => {
    await boot7(page);
    await openPalette(page);
    for (const [typed, want, via] of [["CONVEYOR", N.L2, "title"], ["pmpskd", N.L1, "title"], ["projects/conv", N.L2, "path"], ["line 3 g", N.L5, "title"], ["spec", N.H1, "title"]] as const) {
      await quickInput(page).fill(typed);
      await expect.poll(async () => (await quickKeys(page))[0], { message: typed }).toBe(want);
      await expect(quickRows(page).first()).toHaveAttribute("data-via", via);
    }
    await quickInput(page).fill("qqqqq");
    await expect(quickRows(page)).toHaveCount(0);
  });

  test("a recent note comes before an equal match: 'line 3' lists the shorter title first, unless the other note was opened last", async ({ page }) => {
    await boot7(page);
    await openPalette(page);
    await quickInput(page).fill("line 3");
    expect((await quickKeys(page)).slice(0, 2)).toEqual([N.L5, N.L8]); // shorter title first when nothing is recent
    await expect(quickRows(page).nth(1)).toHaveAttribute("data-recent", "false");
    await page.keyboard.press("Escape");
    await openNote(page, LOCAL, "Reference/Line 3 jam review.md");
    await openPalette(page);
    await quickInput(page).fill("line 3");
    expect((await quickKeys(page)).slice(0, 2)).toEqual([N.L8, N.L5]);
    await expect(quickRows(page).nth(0)).toHaveAttribute("data-recent", "true");
    await expect(quickRows(page).nth(1)).toHaveAttribute("data-recent", "false");
  });
});

test.describe("opening a note", () => {
  test("Enter opens the first row in a tab and closes the palette; Enter on a note that is open focuses its tab", async ({ page }) => {
    await boot7(page);
    await openPalette(page);
    await quickInput(page).fill("psk");
    await page.keyboard.press("Enter");
    await expect(palette(page)).toBeHidden();
    await expect.poll(async () => (await activeTab(page))?.path).toBe(L1);
    await expect(editor(page)).toBeVisible();
    expect(await tabsOf(page)).toEqual([L1]);
    await openNote(page, LOCAL, L2);
    await openPalette(page);
    await quickInput(page).fill("pump skid notes");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await activeTab(page))?.path).toBe(L1);
    expect(await tabsOf(page)).toEqual([L1, L2]); // no second tab of the same note
  });

  test("Ctrl+Enter opens it in a NEW tab, even when the note is already open", async ({ page }) => {
    await boot7(page);
    await openNote(page, LOCAL, L1);
    await openPalette(page);
    await quickInput(page).fill("pump skid notes");
    await page.keyboard.press("Control+Enter");
    await expect(palette(page)).toBeHidden();
    await expect.poll(async () => (await tabsOf(page)).length).toBe(2);
    expect(await tabsOf(page)).toEqual([L1, L1]);
    expect((await activeTab(page))?.path).toBe(L1);
    const s = await stateOf(page);
    expect(s.activeTab).toBe(s.tabs[1]!.id); // the new one is active
  });

  test("the arrow keys move the choice, Enter opens that row; a click on a row opens it; Escape opens nothing", async ({ page }) => {
    await boot7(page);
    await openPalette(page);
    await quickInput(page).fill("line 3");
    await expect(quickRows(page)).toHaveCount(2);
    await expect(quickRows(page).nth(0)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(quickRows(page).nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(quickRows(page).nth(0)).toHaveAttribute("aria-selected", "false");
    await page.keyboard.press("ArrowUp");
    await expect(quickRows(page).nth(0)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await activeTab(page))?.path).toBe("Reference/Line 3 jam review.md");
    await openPalette(page);
    await quickInput(page).fill("handbook");
    await quickRows(page).first().click();
    await expect.poll(async () => (await activeTab(page))?.path).toBe("Handbook.md");
    expect(await tabsOf(page)).toHaveLength(2);
    await openPalette(page);
    await quickInput(page).fill("drive");
    await page.keyboard.press("Escape");
    expect(await tabsOf(page)).toHaveLength(2);
  });

  test("opening notes through it fills Recent in the sidebar, and the palette lists them next time", async ({ page }) => {
    await boot7(page);
    await openPalette(page);
    await quickInput(page).fill("handbook");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await stateOf(page)).sidebar.recent[0]).toBe(`${SHARED}:Handbook.md`);
    await openPalette(page);
    expect((await quickKeys(page))[0]).toBe(N.H2);
  });
});

test.describe("Create note", () => {
  test("a title nobody has offers 'Create note'; it is the only row when nothing else matches; Enter makes the note in the SELECTED FOLDER and opens it", async ({ page }) => {
    const f = await boot7(page);
    await folderRow(page, LOCAL, "Projects").click(); // selects the folder
    await expect.poll(async () => (await stateOf(page)).sidebar.selected).toBe(`${LOCAL}:Projects`);
    await f.clearOps();
    await openPalette(page);
    await quickInput(page).fill("Brand new idea");
    await expect(quickRows(page)).toHaveCount(0);
    await expect(quickCreate(page)).toBeVisible();
    await expect(quickCreate(page)).toContainText("Create note");
    await expect(quickCreate(page)).toContainText("Brand new idea");
    await expect(quickCreate(page)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(palette(page)).toBeHidden();
    await expect.poll(async () => (await activeTab(page))?.path, { timeout: 5000 }).toBe("Projects/Brand new idea.md");
    expect((await activeTab(page))?.title).toBe("Brand new idea");
    const creates = (await f.ops()).filter((o) => o.op === "create");
    expect(creates.map((o) => [o.library, o.path])).toEqual([[LOCAL, "Projects/Brand new idea.md"]]);
    const text = (await f.text(LOCAL, "Projects/Brand new idea.md"))!;
    expect(text).toMatch(/^---\n/);
    expect(text).toMatch(/\nid: \S+\n/);
    expect(text).toMatch(/\n---\n# Brand new idea\n?$/);
    // The editor is ready to type in, at the end of the note, and the note stays saved as it was named.
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("\nFirst thought.");
    await expect.poll(async () => (await f.text(LOCAL, "Projects/Brand new idea.md")) ?? "", { timeout: 5000 }).toContain("First thought.");
    expect((await activeTab(page))?.path).toBe("Projects/Brand new idea.md");
  });

  test("it is also offered next to matches, last in the list, and a click on it creates the note", async ({ page }) => {
    const f = await boot7(page);
    await folderRow(page, LOCAL, "Reference").click();
    await openPalette(page);
    await quickInput(page).fill("Pump");
    await expect(quickRows(page).first()).toHaveAttribute("data-path", L1);
    await expect(quickRows(page).first()).toHaveAttribute("aria-selected", "true");
    await expect(quickCreate(page)).toBeVisible();
    const order = await palette(page).locator('[data-testid="quick-row"], [data-testid="quick-create"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(order[order.length - 1]).toBe("quick-create");
    await quickCreate(page).click();
    await expect.poll(async () => (await activeTab(page))?.path, { timeout: 5000 }).toBe("Reference/Pump.md");
    expect((await f.ops()).filter((o) => o.op === "create").map((o) => o.path)).toEqual(["Reference/Pump.md"]);
  });

  test("a title that no file name can hold gets the file name the editor would give it (T2); the title stays as typed", async ({ page }) => {
    const f = await boot7(page);
    await folderRow(page, LOCAL, "Inbox").click();
    await openPalette(page);
    await quickInput(page).fill("Q4 plan: draft");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await activeTab(page))?.path, { timeout: 5000 }).toBe("Inbox/Q4 plan draft.md");
    expect(await f.text(LOCAL, "Inbox/Q4 plan draft.md")).toContain("# Q4 plan: draft");
  });

  test("with a note selected, the new note goes next to it (its folder); with nothing selected it goes where New note goes: the first Shared library's root", async ({ page, browser }) => {
    const f = await boot7(page);
    await openNote(page, LOCAL, L2); // selects the note
    await openPalette(page);
    await quickInput(page).fill("Next to conveyor");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await activeTab(page))?.path, { timeout: 5000 }).toBe("Projects/Next to conveyor.md");
    expect((await f.notes(LOCAL)).includes("Projects/Next to conveyor.md")).toBe(true);

    // A second device: a new browser context, so no localStorage (T4 rule 6, the selection persists per device) carries the selection over.
    const context2 = await browser.newContext();
    const page2 = await context2.newPage();
    const f2 = await boot7(page2);
    expect((await stateOf(page2)).sidebar.selected).toBeNull();
    await openPalette(page2);
    await quickInput(page2).fill("Shared by default");
    await page2.keyboard.press("Enter");
    await expect.poll(async () => (await activeTab(page2))?.path, { timeout: 5000 }).toBe("Shared by default.md");
    expect((await f2.notes(SHARED)).includes("Shared by default.md")).toBe(true);
    expect((await f2.ops()).filter((o) => o.op === "create").map((o) => o.library)).toEqual([SHARED]);
    await context2.close();
  });

  test("a title that is already a note's title, alias or file name (any case) is NOT offered; Escape creates nothing", async ({ page }) => {
    const f = await boot7(page);
    await openPalette(page);
    for (const t of ["Pump skid notes", "pump SKID notes", "PSK", "Guide spacing", "Line 3 guides", "2026-12-11"]) {
      await quickInput(page).fill(t);
      await expect(quickRows(page).first()).toBeVisible();
      await expect(quickCreate(page), t).toHaveCount(0);
    }
    await quickInput(page).fill("");
    await expect(quickCreate(page)).toHaveCount(0);
    await quickInput(page).fill("Something new");
    await expect(quickCreate(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toBeHidden();
    expect((await f.ops()).filter((o) => o.op === "create")).toEqual([]);
    expect((await searchState(page)).indexedNotes).toBe(TOTAL);
  });
});
