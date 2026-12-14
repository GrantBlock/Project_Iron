// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "@playwright/test";
import { N, TOTAL } from "../test/t7-fixtures";
import { LOCAL, SHARED, SHOP, activeTab, boot7, editor, fullState, groupKeys, groupsLoc, item, noteRow, openNote, openPalette, openSearch, panel, quickKeys, quickRows, readGroups, renameInSidebar, search, searchInput, searchState, typeAtEnd, quickInput } from "../test/t7-ui";

// T7 acceptance (Lydia, before the code): the results are kept current. The index follows the app's own saves, other programs' changes (the T3 watcher,
// here the fake bridge's events), renames and deletes, a new note, and an unreachable Shared host (the index keeps what it had, flagged offline; the
// Electron e2e covers the T8 cache after a restart). An open panel or palette refreshes by itself, without retyping. Contract: test/T7-CONTRACT.md "Kept current".

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

const FIVE_S = { timeout: 5000 };
const L2 = "Projects/Conveyor retrofit.md";

test.describe("own saves", () => {
  test("a word typed into a note is found within seconds, in the panel that is already open, without retyping the query", async ({ page }) => {
    await boot7(page);
    await openNote(page, LOCAL, L2);
    await openSearch(page);
    await search(page, "zebrafish");
    await expect(groupsLoc(page)).toHaveCount(0);
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("\nA zebrafish swam by.");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([N.L2]);
    const g = (await readGroups(page))[0]!;
    expect(g.lines.map((l) => l.text)).toEqual(["A zebrafish swam by."]);
    expect((await searchState(page)).results).toBe(1);
    expect((await searchState(page)).indexedNotes).toBe(TOTAL);
  });

  test("a word taken out of a note stops finding it", async ({ page }) => {
    await boot7(page);
    await openNote(page, LOCAL, L2);
    await openSearch(page);
    await search(page, "uhmw");
    expect((await groupKeys(page)).sort()).toEqual([N.L2, N.L3].sort());
    await editor(page).getByText("Order UHMW wear strip.").click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+End");
    await page.keyboard.press("Delete");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([N.L3]);
  });

  test("a new note (Ctrl+N), once typed in, is found; the title is its first heading", async ({ page }) => {
    await boot7(page);
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await page.keyboard.insertText("# Marmoset census\n\nCounted twelve marmosets.");
    await openSearch(page);
    await search(page, "marmoset");
    await expect.poll(async () => (await readGroups(page)).map((g) => g.title), { timeout: 8000 }).toEqual(["Marmoset census"]);
    expect((await searchState(page)).indexedNotes).toBe(TOTAL + 1);
  });

  test("Quick open follows too: a note typed and saved under a new title is a hit", async ({ page }) => {
    await boot7(page);
    await page.keyboard.press("Control+n");
    await page.keyboard.insertText("# Okapi sightings\n\nnone yet");
    await expect.poll(async () => (await activeTab(page))?.dirty, { timeout: 8000 }).toBe(false);
    await openPalette(page);
    await quickInput(page).fill("okapi");
    await expect(quickRows(page)).toHaveCount(1);
    await expect(quickRows(page).first().getByTestId("result-title")).toHaveText("Okapi sightings");
  });
});

test.describe("other programs (the watcher) and the files themselves", () => {
  test("a note rewritten by another program: the new words are found and the old ones are not", async ({ page }) => {
    const f = await boot7(page);
    await openSearch(page);
    await search(page, "rollers");
    expect(await groupKeys(page)).toEqual([N.L4]);
    await f.external(LOCAL, "Daily/2026-12-11.md", "# 2026-12-11\n\nWalked the plant. Saw a pangolin.\n");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([]);
    await search(page, "pangolin");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([N.L4]);
  });

  test("a note another program creates is found; one it deletes is gone; the count of indexed notes follows", async ({ page }) => {
    const f = await boot7(page);
    await openSearch(page);
    await search(page, "narwhal");
    await f.external(LOCAL, "Inbox/Whale.md", "---\naliases: [Sea unicorn]\n---\n# Whale\n\nThe narwhal tusk.\n");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([`${LOCAL}:Inbox/Whale.md`]);
    await expect.poll(async () => (await searchState(page)).indexedNotes, FIVE_S).toBe(TOTAL + 1);
    await search(page, "sea unicorn");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([`${LOCAL}:Inbox/Whale.md`]); // by alias
    await f.externalDelete(LOCAL, "Inbox/Whale.md");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([]);
    await expect.poll(async () => (await searchState(page)).indexedNotes, FIVE_S).toBe(TOTAL);
    await search(page, "narwhal");
    await expect(groupsLoc(page)).toHaveCount(0);
  });

  test("a Shared note changed by another PC is found; so are its tags, and the filters see its new tag", async ({ page }) => {
    const f = await boot7(page);
    await openSearch(page);
    await search(page, "gantry");
    await f.external(SHARED, "Handbook.md", "---\ntags: [crane]\n---\n# Handbook\n\nThe gantry is next to the dock.\n");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([N.H2]);
    await search(page, "#crane");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([N.H2]);
  });

  test("the palette follows the files as well: a created note is offered by title, a deleted one is gone", async ({ page }) => {
    const f = await boot7(page);
    await openPalette(page);
    await quickInput(page).fill("whale");
    await f.external(LOCAL, "Inbox/Whale.md", "# Whale\n");
    await expect.poll(async () => quickKeys(page), FIVE_S).toEqual([`${LOCAL}:Inbox/Whale.md`]);
    await f.externalDelete(LOCAL, "Inbox/Whale.md");
    await expect.poll(async () => quickKeys(page), FIVE_S).toEqual([]);
  });
});

test.describe("renames, deletes, moves in the sidebar", () => {
  test("a rename in the sidebar: the results show the new path and the old one is gone", async ({ page }) => {
    await boot7(page);
    await openSearch(page);
    await search(page, "conveyor");
    expect(await groupKeys(page)).toEqual([N.L2]);
    await page.keyboard.press("Escape");
    await renameInSidebar(page, LOCAL, L2, "Conveyor upgrade");
    await expect(noteRow(page, LOCAL, "Projects/Conveyor upgrade.md")).toBeVisible();
    await openSearch(page);
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([`${LOCAL}:Projects/Conveyor upgrade.md`]);
  });

  test("deleting a note (to the trash) removes it from the results; the trash copy is never indexed", async ({ page }) => {
    const f = await boot7(page);
    // T4 opens every top-level folder on a device's first view: click the row only when it is closed (as t6-ui openNote).
    if ((await item(page, LOCAL, "Projects").getAttribute("aria-expanded")) === "false") await item(page, LOCAL, "Projects").getByTestId("folder-row").click();
    await noteRow(page, LOCAL, L2).click();
    await item(page, LOCAL, L2).focus();
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await f.trash(LOCAL)).length, FIVE_S).toBe(1);
    await openSearch(page);
    await search(page, "conveyor");
    await expect.poll(async () => groupKeys(page), FIVE_S).toEqual([]);
    await search(page, "guide");
    expect((await groupKeys(page)).sort()).toEqual(HAND_GUIDE_WITHOUT_L2());
    expect((await searchState(page)).indexedNotes).toBe(TOTAL - 1);
  });
});
const HAND_GUIDE_WITHOUT_L2 = () => [N.L1, N.L3, N.L4, N.L5, N.L6, N.S1, N.S3, N.H1, N.H2, N.H3].sort();

test.describe("a Shared host that cannot be reached", () => {
  test("the results keep the Shared notes, flagged offline (they come from what the index and the cache hold); back online the flags go", async ({ page }) => {
    const f = await boot7(page);
    await openSearch(page);
    await search(page, "guide");
    expect((await readGroups(page)).some((g) => g.offline)).toBe(false);
    await f.setHost("offline");
    await expect.poll(async () => (await fullState(page)).syncState, { timeout: 15_000 }).toBe("offline");
    await expect.poll(async () => (await readGroups(page)).filter((g) => g.offline).map((g) => g.key).sort(), { timeout: 10_000 }).toEqual([N.H1, N.H2, N.H3].sort());
    expect(await groupKeys(page)).toHaveLength(11); // none dropped
    expect((await readGroups(page)).filter((g) => !g.offline)).toHaveLength(8);
    expect((await searchState(page)).indexedNotes).toBe(TOTAL);
    await panel(page).getByTestId("scope-chip").nth(1).click(); // Shared only
    await expect(groupsLoc(page)).toHaveCount(3);
    await f.setHost("online");
    await expect.poll(async () => (await fullState(page)).syncState, { timeout: 15_000 }).toBe("online");
    await expect.poll(async () => (await readGroups(page)).filter((g) => g.offline).length, { timeout: 10_000 }).toBe(0);
    await expect(groupsLoc(page)).toHaveCount(3);
  });

  test("Quick open flags them too", async ({ page }) => {
    const f = await boot7(page);
    await f.setHost("offline");
    await expect.poll(async () => (await fullState(page)).syncState, { timeout: 15_000 }).toBe("offline");
    await openPalette(page);
    await quickInput(page).fill("drive spec");
    await expect(quickRows(page)).toHaveCount(1);
    await expect(quickRows(page).first().getByTestId("offline-flag")).toHaveText("offline");
    await quickInput(page).fill("filament");
    await expect(quickRows(page).first().getByTestId("offline-flag")).toHaveCount(0);
  });
});

test.describe("what the files say is what the search says", () => {
  test("after a scripted series of changes a second device built from the final files answers every query like the first", async ({ page, context }) => {
    const f = await boot7(page);
    await openNote(page, LOCAL, L2);
    await typeAtEnd(page, "\nA lemur crossed the line.");
    await f.external(LOCAL, "Daily/2026-12-11.md", "---\ntags: [walk]\n---\n# 2026-12-11\n\nA lemur on the guide rail.\n");
    await f.external(SHARED, "Meetings/Meeting 12-11.md", "# Meeting 12-11\n\nOnly lemurs now.\n");
    await f.externalDelete(SHOP, "Shop rules.md");
    await f.external(SHOP, "Printers/Spool.md", "# Spool\n\nlemur-proof. #printing\n");
    await expect.poll(async () => (await searchState(page)).indexedNotes, { timeout: 8000 }).toBe(TOTAL);
    await expect.poll(async () => (await fullState(page)).tabs[0]?.dirty, { timeout: 5000 }).toBe(false);
    const finalFiles: Record<string, Record<string, string>> = {};
    for (const l of [LOCAL, SHOP, SHARED]) {
      finalFiles[l] = {};
      for (const p of await f.notes(l)) finalFiles[l]![p] = (await f.text(l, p))!;
    }
    const other = await context.newPage();
    await boot7(other, { host: "online", libraries: [
      { id: LOCAL, name: "Plant Notes", scope: "local", files: finalFiles[LOCAL]! },
      { id: SHOP, name: "Shop notes", scope: "local", files: finalFiles[SHOP]! },
      { id: SHARED, name: "Plant", scope: "shared", files: finalFiles[SHARED]! },
    ] });
    for (const q of ["lemur", "guide", "#walk", "#printing", "retrofit", "meeting", "zzzz"]) {
      await openSearch(page);
      await search(page, q);
      await openSearch(other);
      await search(other, q);
      await expect.poll(async () => (await groupKeys(page)).slice().sort(), { message: q, timeout: 5000 }).toEqual((await groupKeys(other)).slice().sort());
      expect(await groupKeys(other), q).toEqual(await groupKeys(page)); // the same order too
    }
    expect((await searchState(other)).indexedNotes).toBe((await searchState(page)).indexedNotes);
    expect(await searchInput(page).inputValue()).toBe("zzzz");
  });
});
