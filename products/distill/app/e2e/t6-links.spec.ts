// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { maskLinks, indexText, localFiles6, noteCount, pumpText, shopFiles6, sharedFiles6, E2E_PUMP } from "../test/t6-fixtures";
import { LOCAL, PUMP, SHARED, SHOP, activeTab, boot, caretLine, editor, folderRow, inView, indexOf, item, libHeader, link, look, noteRow, notice, openNote, renameInSidebar, state, textsOf, typeAtEnd, unresolved } from "../test/t6-ui";

// T6 acceptance (Lydia, before the code): links, autocomplete and rename in the browser build (`pnpm e2e`), on the three-library
// fake bridge of test/t4-fake-bridge.ts seeded by test/t6-fixtures.ts (Local "Plant Notes", Local "Shop notes", Shared "Plant").
// Real disk and byte diffs: e2e-electron/t6-links.spec.ts. Contract, ids and the (A) choices: test/T6-CONTRACT.md.
// Waits are polls; the only timed waits prove an absence, capped at 1.5 s. Ticket T6 Acceptance bullets are marked [T6-n].

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

const ready = (page: Page) => expect.poll(async () => (await indexOf(page)).notes, { timeout: 10_000 }).toBe(noteCount());
const L = localFiles6();
const heading = (page: Page, text: string) => editor(page).locator(".cm-line").filter({ hasText: new RegExp(`^(#{1,6} )?${text}$`) });
async function clickLink(page: Page, text: string | RegExp) {
  const before = (await state(page)).tabs.length;
  await link(page, text).first().click();
  await expect.poll(async () => (await state(page)).tabs.length).toBe(before + 1);
  return (await activeTab(page))!;
}
async function first(page: Page) {
  await page.getByTestId("tab").first().click();
}

test.describe("[T6-1] links resolve in the editor", () => {
  test("a link by alias opens the aliased note; a label does not change the target", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, "Index.md");
    expect((await clickLink(page, "CR retrofit")).path).toBe("Projects/Conveyor retrofit.md");
    await first(page);
    expect((await clickLink(page, "pump alias")).path).toBe(PUMP);
    await first(page);
    expect((await clickLink(page, "lowercase label")).path).toBe(PUMP); // [[pump skid notes|…]]: other case, same note
    await first(page);
    expect((await clickLink(page, "the pump")).path).toBe(PUMP);
  });

  test("a heading link opens the note at the heading; a block link at the block", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, "Index.md");
    expect((await clickLink(page, "spacing")).path).toBe(PUMP);
    await expect.poll(() => inView(page, heading(page, "Spacing rules"))).toBe(true);
    expect(await inView(page, editor(page).locator(".cm-line").filter({ hasText: /^Intro with/ }))).toBe(false);
    expect(await caretLine(page)).toMatch(/Spacing rules/);
    await first(page);
    expect((await clickLink(page, "block twelve")).path).toBe(PUMP);
    const blockLine = editor(page).locator(".cm-line").filter({ hasText: /This paragraph has a block id/ });
    await expect.poll(() => inView(page, blockLine)).toBe(true);
    expect(await caretLine(page)).toMatch(/block id/);
  });

  test("a link inside the note to one of its own headings opens a tab at that heading", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, PUMP);
    expect((await clickLink(page, "self wiring")).path).toBe(PUMP);
    await expect.poll(() => inView(page, heading(page, "Wiring plan"))).toBe(true);
  });

  test("duplicate names: the note in the linking note's own folder wins", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, "Projects/Standup.md");
    expect((await clickLink(page, "Meeting")).path).toBe("Projects/Meeting.md");
    await openNote(page, LOCAL, "Archive/Old plan.md");
    expect((await clickLink(page, "Meeting")).path).toBe("Archive/Meeting.md");
  });

  test("a link that falls back to another library (T4, ISSUES 37) still opens, and a link to nothing is styled apart from the rest", async ({ page }) => {
    await boot(page);
    await openNote(page, LOCAL, "Index.md");
    await ready(page);
    await expect(unresolved(page)).toHaveCount(1); // [[Ghost note]]; [[Drive spec]] is found in the Shared library
    await expect(unresolved(page)).toHaveText("Ghost note");
    expect(await look(unresolved(page))).not.toBe(await look(link(page, "the pump")));
    expect((await clickLink(page, "Drive spec")).path).toBe("Specs/Drive spec.md");
  });

  test("clicking a link to nothing creates the note in the linking note's folder, with an id and a heading, and opens it", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, "Index.md");
    await ready(page);
    const before = (await indexOf(page)).unresolved;
    const tab = await clickLink(page, "Ghost note");
    expect(tab.path).toBe("Ghost note.md");
    await expect.poll(() => f.has(LOCAL, "Ghost note.md")).toBe(true);
    const t = (await f.text(LOCAL, "Ghost note.md"))!;
    expect(t).toMatch(/^---\nid: [0-7][0-9A-HJKMNP-TV-Z]{25}\n/);
    expect(t).toContain("# Ghost note");
    await first(page);
    await expect(unresolved(page)).toHaveCount(0);
    await expect.poll(async () => (await indexOf(page)).unresolved).toBe(before - 1);
    // From a note in a folder: the folder.
    await openNote(page, LOCAL, "Archive/Old plan.md");
    await typeAtEnd(page, " [[Brand new]]");
    await page.keyboard.press("ArrowUp"); // the caret leaves the line, so its link is drawn rendered
    await expect(unresolved(page)).toHaveCount(1);
    expect((await clickLink(page, "Brand new")).path).toBe("Archive/Brand new.md");
    await expect.poll(() => f.has(LOCAL, "Archive/Brand new.md")).toBe(true);
  });

  test("links follow the library as it changes: a note another program adds resolves them, one it deletes unresolves them", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, "Index.md");
    await ready(page);
    await expect(unresolved(page)).toHaveCount(1);
    await f.external(LOCAL, "Ghost note.md", "# Ghost note\n");
    await expect(unresolved(page)).toHaveCount(0, { timeout: 5000 });
    await f.externalDelete(LOCAL, "Line 3 guides.md");
    await expect(unresolved(page)).toHaveCount(1, { timeout: 5000 });
    await expect(unresolved(page)).toHaveText("Line 3 guides");
  });
});

test.describe("[T6-2] [[ autocomplete", () => {
  async function typeLink(page: Page, typed: string) {
    await openNote(page, LOCAL, "Daily/2026-12-11.md");
    await ready(page);
    await editor(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("[[" + typed);
  }
  const list = (page: Page) => page.getByRole("listbox");
  const options = (page: Page) => list(page).getByRole("option");
  const saved = (f: Awaited<ReturnType<typeof boot>>) => async () => (await f.text(LOCAL, "Daily/2026-12-11.md"))!;
  const occurrences = (s: string, needle: string) => s.split(needle).length - 1;

  test("lists aliases with the note they belong to; picking one inserts [[File name|alias]], nothing doubled", async ({ page }) => {
    const f = await boot(page);
    await typeLink(page, "CR r");
    await expect(list(page)).toBeVisible();
    const o = options(page).filter({ hasText: "CR retrofit" });
    await expect(o).toHaveCount(1);
    await expect(o).toContainText("Conveyor retrofit");
    await page.keyboard.press("Enter");
    await expect.poll(saved(f), { timeout: 5000 }).toContain("[[Conveyor retrofit|CR retrofit]]");
    const t = await saved(f)();
    expect(t).not.toMatch(/\]\]\]|\[\[\[/);
    expect(occurrences(t, "[[Conveyor retrofit|CR retrofit]]")).toBe(1);
    await expect(list(page)).toBeHidden();
  });

  test("lists notes by file name; picking inserts [[Name]]; names that start with the query come first", async ({ page }) => {
    const f = await boot(page);
    await typeLink(page, "Pump skid n");
    await expect(options(page).first()).toContainText("Pump skid notes");
    await page.keyboard.press("Enter");
    await expect.poll(async () => occurrences(await saved(f)(), "[[Pump skid notes]]"), { timeout: 5000 }).toBe(2);
    expect(await saved(f)()).not.toMatch(/\]\]\]|\[\[\[/);
  });

  test("one name in two folders: both offered with their folder; picking one inserts the shortest path that tells them apart", async ({ page }) => {
    const f = await boot(page);
    await typeLink(page, "Meet");
    const o = options(page).filter({ hasText: "Meeting" });
    await expect(o).toHaveCount(2);
    await expect(o.filter({ hasText: "Archive" })).toHaveCount(1);
    await expect(o.filter({ hasText: "Projects" })).toHaveCount(1);
    await o.filter({ hasText: "Archive" }).click();
    await expect.poll(saved(f), { timeout: 5000 }).toContain("[[Archive/Meeting]]");
  });

  test("after # the note's headings are offered and picking one inserts [[Note#Heading]]", async ({ page }) => {
    const f = await boot(page);
    await typeLink(page, "Pump skid notes#");
    await expect(options(page)).toHaveCount(3);
    await expect(options(page).nth(1)).toContainText("Spacing rules");
    await expect(options(page).nth(2)).toContainText("Wiring plan");
    await options(page).filter({ hasText: "Spacing rules" }).click();
    await expect.poll(saved(f), { timeout: 5000 }).toContain("[[Pump skid notes#Spacing rules]]");
    expect(await saved(f)()).not.toMatch(/\]\]\]|\[\[\[/);
  });

  test("a note whose title is not its file name is offered by the title and inserts [[File|Title]]", async ({ page }) => {
    const f = await boot(page);
    await typeLink(page, "sizing guide");
    await expect(options(page).filter({ hasText: "Drive sizing guide" })).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect.poll(saved(f), { timeout: 5000 }).toContain("[[VFD sizing|Drive sizing guide]]");
  });

  test("Escape closes the list and inserts nothing; after | there is no list (the user is typing a label)", async ({ page }) => {
    const f = await boot(page);
    await typeLink(page, "Pump");
    await expect(list(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(list(page)).toBeHidden();
    await page.keyboard.type("|la");
    await expect(list(page)).toBeHidden();
    await expect.poll(saved(f), { timeout: 5000 }).toMatch(/\[\[Pump\|la/);
    expect(await saved(f)()).not.toContain("[[Pump skid notes|la");
  });
});

test.describe("[T6-3] renaming a note updates links in every note of its library", () => {
  const NEW = "Projects/Pump skid.md";
  const after = () => ({
    "Index.md": indexText({ name: "Pump skid", lower: "Pump skid" }),
    "Projects/Conveyor retrofit.md": L["Projects/Conveyor retrofit.md"].replace("Pump: [[Pump skid notes]].", "Pump: [[Pump skid]]."),
    "Daily/2026-12-11.md": L["Daily/2026-12-11.md"].replace("Pump: [[Pump skid notes]]", "Pump: [[Pump skid]]"),
    "Projects/Long log.md": L["Projects/Long log.md"].replace("[[Pump skid notes]] again", "[[Pump skid]] again"),
    [NEW]: pumpText({ self: "Pump skid" }),
  });
  const writes = (ops: { op: string; path: string; library: string }[]) => ops.filter((o) => o.op === "write").map((o) => `${o.library}:${o.path}`);

  test("F2 rename: every linking note is rewritten, byte diff limited to link text; labels, headings and block ids stay; code, aliases and unrelated notes are untouched", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, PUMP);
    await ready(page);
    await f.clearOps();
    await renameInSidebar(page, LOCAL, PUMP, "Pump skid");
    const want = after();
    await expect.poll(() => f.text(LOCAL, "Index.md"), { timeout: 10_000 }).toBe(want["Index.md"]);
    for (const [p, text] of Object.entries(want)) await expect.poll(() => f.text(LOCAL, p), { message: p, timeout: 10_000 }).toBe(text);
    expect(await f.has(LOCAL, PUMP)).toBe(false);
    // Every other note of every library is byte for byte what it was.
    const now = await textsOf(f, LOCAL);
    for (const [p, text] of Object.entries(L)) if (!(p in want) && p !== PUMP) expect(now[p], p).toBe(text);
    for (const [p, text] of Object.entries(shopFiles6())) expect(await f.text(SHOP, p), p).toBe(text);
    for (const [p, text] of Object.entries(sharedFiles6())) expect(await f.text(SHARED, p), p).toBe(text);
    // Only link text changed, in every rewritten note.
    for (const [p, text] of Object.entries(want)) expect(maskLinks(text)).toBe(maskLinks(p === NEW ? E2E_PUMP : L[p]));
    // One batch: the other libraries saw no operation; each linking note was written once; one rename.
    const ops = await f.ops();
    expect(ops.filter((o) => o.library !== LOCAL)).toEqual([]);
    expect(ops.filter((o) => o.op === "rename")).toHaveLength(1);
    const w = writes(ops);
    for (const p of ["Index.md", "Projects/Conveyor retrofit.md", "Daily/2026-12-11.md", "Projects/Long log.md"]) expect(w.filter((x) => x === `${LOCAL}:${p}`), p).toHaveLength(1);
    expect(ops.filter((o) => o.op === "create")).toEqual([]);
    // The open tab followed; nothing says "changed on disk" or "not saved".
    expect((await state(page)).tabs.map((t) => t.path)).toEqual([NEW]);
    await expect(page.getByTestId("changed-on-disk")).toHaveCount(0);
    await expect(page.getByTestId("status-bar")).not.toContainText(/not saved/i);
    // The notice says what happened and offers Undo.
    await expect(notice(page)).toContainText(/13 links/);
    await expect(notice(page)).toContainText(/5 notes/);
    await expect(page.getByTestId("links-undo")).toBeVisible();
  });

  test("the note in another library that linked to it by fallback is not rewritten, and now finds the namesake of the other library", async ({ page }) => {
    const f = await boot(page);
    await ready(page);
    await renameInSidebar(page, LOCAL, PUMP, "Pump skid");
    await expect.poll(() => f.text(LOCAL, "Index.md"), { timeout: 10_000 }).toBe(after()["Index.md"]);
    expect(await f.text(SHARED, "Specs/Drive spec.md")).toBe(sharedFiles6()["Specs/Drive spec.md"]);
    // [[Pump skid notes]] in the Shared note: not in its own library, no longer in Plant Notes, so the next library in the list: Shop notes.
    await openNote(page, SHARED, "Specs/Drive spec.md");
    const tab = await clickLink(page, "Pump skid notes");
    expect(tab.path).toBe("Pump skid notes.md");
    await expect(editor(page)).toContainText("The shop's own copy");
  });

  test("a linking note that is open takes the new text; typing not yet saved is kept and saved with the new link", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, "Index.md");
    await ready(page);
    await typeAtEnd(page, "\n\nTYPED-JUST-NOW");
    await renameInSidebar(page, LOCAL, PUMP, "Pump skid");
    // Typing saves the note (its front matter is stamped, T5), so the text is compared by what matters.
    await expect.poll(async () => (await f.text(LOCAL, "Index.md")) ?? "", { timeout: 10_000 }).toContain("Names: [[Pump skid]] and [[Pump skid|lowercase label]].");
    const saved = (await f.text(LOCAL, "Index.md"))!;
    expect(saved).toContain("TYPED-JUST-NOW");
    expect(saved).toContain("Not links: `[[Pump skid notes]]`");
    expect(saved).toContain("Path: [[Projects/Pump skid]]");
    await expect(link(page, "the pump")).toHaveCount(1);
    await expect(editor(page)).toContainText("TYPED-JUST-NOW");
    await expect(page.getByTestId("changed-on-disk")).toHaveCount(0);
    await expect(page.getByTestId("status-bar")).not.toContainText(/not saved/i);
    await expect.poll(async () => (await activeTab(page))?.dirty, { timeout: 5000 }).toBe(false);
    // The link in the open tab now opens the renamed note.
    expect((await clickLink(page, "the pump")).path).toBe(NEW);
  });

  test("Undo puts the note, every link and the open tab back as they were, in one step", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, PUMP);
    await ready(page);
    await renameInSidebar(page, LOCAL, PUMP, "Pump skid");
    await expect.poll(() => f.text(LOCAL, "Index.md"), { timeout: 10_000 }).toBe(after()["Index.md"]);
    await page.getByTestId("links-undo").click();
    await expect.poll(async () => JSON.stringify(await textsOf(f, LOCAL)), { timeout: 10_000 }).toBe(JSON.stringify(Object.fromEntries(Object.entries(L).sort(([a], [b]) => (a < b ? -1 : 1)))));
    expect(await f.has(LOCAL, NEW)).toBe(false);
    expect(await f.text(LOCAL, PUMP)).toBe(E2E_PUMP);
    await expect(noteRow(page, LOCAL, PUMP)).toBeVisible();
    expect((await state(page)).tabs.map((t) => t.path)).toEqual([PUMP]);
    await expect.poll(async () => (await indexOf(page)).links).toBeGreaterThan(0);
  });

  test("Undo refuses when a rewritten note changed since, and then leaves everything as it is", async ({ page }) => {
    const f = await boot(page);
    await ready(page);
    await renameInSidebar(page, LOCAL, PUMP, "Pump skid");
    await expect.poll(() => f.text(LOCAL, "Index.md"), { timeout: 10_000 }).toBe(after()["Index.md"]);
    await f.external(LOCAL, "Projects/Conveyor retrofit.md", after()["Projects/Conveyor retrofit.md"] + "\nEdited by another program.\n");
    await page.getByTestId("links-undo").click();
    await expect(notice(page)).toContainText(/changed/i);
    await page.waitForTimeout(800);
    expect(await f.has(LOCAL, NEW)).toBe(true);
    expect(await f.has(LOCAL, PUMP)).toBe(false);
    expect(await f.text(LOCAL, "Index.md")).toBe(after()["Index.md"]);
    expect(await f.text(LOCAL, "Projects/Conveyor retrofit.md")).toContain("Edited by another program.");
  });

  test("moving a note to another folder rewrites only the links that named its folder; bare names that are still unique stay byte for byte", async ({ page }) => {
    const f = await boot(page);
    await ready(page);
    await f.clearOps();
    await folderRow(page, LOCAL, "zeta").scrollIntoViewIfNeeded();
    await noteRow(page, LOCAL, PUMP).dragTo(folderRow(page, LOCAL, "zeta"));
    await expect(item(page, LOCAL, "zeta/Pump skid notes.md")).toBeVisible();
    await expect.poll(() => f.text(LOCAL, "Index.md"), { timeout: 10_000 }).toBe(indexText({ folder: "zeta" }));
    expect(await f.has(LOCAL, "zeta/Pump skid notes.md")).toBe(true);
    expect(await f.text(LOCAL, "zeta/Pump skid notes.md")).toBe(E2E_PUMP);
    for (const p of ["Projects/Conveyor retrofit.md", "Daily/2026-12-11.md", "Projects/Long log.md"]) expect(await f.text(LOCAL, p), p).toBe(L[p]);
    await page.waitForTimeout(800);
    expect([...new Set(writes(await f.ops()))]).toEqual([`${LOCAL}:Index.md`]);
    await expect(notice(page)).toContainText(/\b3 links\b/);
  });

  test("the title-driven rename (Rename file) updates the links as well", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, PUMP);
    await ready(page);
    await editor(page).click();
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("End");
    for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
    const dialog = page.getByRole("dialog", { name: /rename/i });
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await dialog.getByRole("button", { name: "Rename file" }).click();
    await expect(dialog).toBeHidden();
    const want = after();
    for (const p of ["Index.md", "Projects/Conveyor retrofit.md", "Daily/2026-12-11.md", "Projects/Long log.md"]) await expect.poll(() => f.text(LOCAL, p), { message: p, timeout: 10_000 }).toBe(want[p as keyof typeof want]);
    const pump = (await f.text(LOCAL, NEW))!;
    expect(pump).toContain("# Pump skid\n");
    expect(pump).toContain("[[Pump skid#Wiring plan|self wiring]]");
    expect((await state(page)).tabs.map((t) => t.path)).toEqual([NEW]);
    await expect(page.getByTestId("status-bar")).not.toContainText(/not saved/i);
  });

  test("a new name that another folder already has: links use the shortest path that is unique", async ({ page }) => {
    const f = await boot(page);
    await ready(page);
    await renameInSidebar(page, LOCAL, "Archive/Old plan.md", "Standup");
    await expect.poll(() => f.text(LOCAL, "Index.md"), { timeout: 10_000 }).toBe(indexText({ oldPlan: "Archive/Standup" }));
    expect(await f.has(LOCAL, "Archive/Standup.md")).toBe(true);
    expect(await f.text(LOCAL, "Projects/Standup.md")).toBe(L["Projects/Standup.md"]);
    await openNote(page, LOCAL, "Index.md");
    expect((await clickLink(page, "Archive/Standup")).path).toBe("Archive/Standup.md");
  });

  test("a rename that is refused (the name exists) writes no link", async ({ page }) => {
    const f = await boot(page);
    await ready(page);
    await f.clearOps();
    await renameInSidebar(page, LOCAL, "Projects/Meeting.md", "Standup");
    await expect(notice(page)).toContainText(/exists|already/i);
    await page.waitForTimeout(800);
    expect((await f.ops()).filter((o) => o.op === "write" || o.op === "create")).toEqual([]);
    expect(await f.text(LOCAL, "Projects/Standup.md")).toBe(L["Projects/Standup.md"]);
  });

  test("Share does not rewrite: a link that named the note now reaches it in the other library (T4), and the notes that said so are byte for byte unchanged", async ({ page }) => {
    const f = await boot(page);
    await ready(page);
    await f.clearOps();
    await libHeader(page, SHARED).scrollIntoViewIfNeeded();
    await noteRow(page, LOCAL, "Line 3 guides.md").dragTo(libHeader(page, SHARED));
    await page.getByTestId("confirm-dialog").getByRole("button", { name: "Share", exact: true }).click();
    await expect(item(page, SHARED, "Line 3 guides.md")).toBeVisible();
    await page.waitForTimeout(800);
    expect((await f.ops()).filter((o) => o.op === "write")).toEqual([]);
    expect(await f.text(LOCAL, "Index.md")).toBe(L["Index.md"]);
    expect(await f.text(LOCAL, "Projects/Conveyor retrofit.md")).toBe(L["Projects/Conveyor retrofit.md"]);
    await openNote(page, LOCAL, "Index.md");
    expect((await clickLink(page, "Line 3 guides")).path).toBe("Line 3 guides.md");
  });

  test("a rename in the Shared library updates the Shared notes only; the Local note that linked to it by fallback keeps its text and now has a link to nothing", async ({ page }) => {
    const f = await boot(page);
    await ready(page);
    await f.clearOps();
    await renameInSidebar(page, SHARED, "Specs/Drive spec.md", "Drive guide");
    await expect.poll(() => f.text(SHARED, "Handbook.md"), { timeout: 10_000 }).toBe("# Handbook\n\nSee [[Drive guide]] and [[Index]]. #handbook\n");
    expect(await f.has(SHARED, "Specs/Drive guide.md")).toBe(true);
    expect((await f.ops()).filter((o) => o.library !== SHARED)).toEqual([]);
    expect(await f.text(LOCAL, "Index.md")).toBe(L["Index.md"]);
    await openNote(page, LOCAL, "Index.md");
    await expect(unresolved(page)).toHaveCount(2, { timeout: 5000 }); // Ghost note and Drive spec
  });
});
