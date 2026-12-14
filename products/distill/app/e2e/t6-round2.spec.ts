// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { parseNote } from "../src/model";
import type { T4Seed } from "../test/t4-fake-bridge";
import { E2E_CONVEYOR, E2E_PUMP, indexText, localFiles6, noteCount, t6Seed } from "../test/t6-fixtures";
import { LOCAL, PUMP, activeTab, body, boot, editor, indexOf, libHeader, link, look, notice, openNote, renameInSidebar, state, textsOf, unresolved } from "../test/t6-ui";

// T6 round 2 (Lydia, after Farengar's review of Hrongar's build, test/T6-CONTRACT.md "Round 2"): a click never makes a note while
// the index is not ready, the Properties form refuses broken YAML, Undo is all or nothing, notes that are not UTF-8 are named,
// the raw YAML text survives a revision change, and the left Tags section collapses. Browser build, fake bridge of
// test/t4-fake-bridge.ts (slow reads, a failing libraries() list and failing writes are controls of that bridge).

test.use({ timezoneId: "UTC", viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

const L = localFiles6();
const NEW = "Projects/Pump skid.md";
const renamedIndex = () => indexText({ name: "Pump skid", lower: "Pump skid" });
const readyAll = (page: Page, n = noteCount()) => expect.poll(async () => (await indexOf(page)).notes, { timeout: 10_000 }).toBe(n);
const creates = async (f: Awaited<ReturnType<typeof boot>>) => (await f.ops()).filter((o) => o.op === "create");
const mutations = async (f: Awaited<ReturnType<typeof boot>>) => (await f.ops()).filter((o) => ["create", "write", "rename", "move", "delete"].includes(o.op));
const sorted = (o: Record<string, string>) => JSON.stringify(Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))));

/** After the index is ready, a click that was waiting has opened the note; if it did not wait, click again. Either way one new tab at `path`. */
async function opensOnceReady(page: Page, text: string, path: string, tabsBefore: number) {
  await page.waitForTimeout(1200); // a waiting click needs a moment after the index is ready; the wait proves nothing else
  if ((await state(page)).tabs.length === tabsBefore) await link(page, text).first().click();
  await expect.poll(async () => (await state(page)).tabs.length).toBe(tabsBefore + 1);
  expect((await activeTab(page))!.path).toBe(path);
}

test.describe("[T6 r2-1] a click never makes a note while the index is not ready", () => {
  test("slow reads: an alias link clicked early makes no note; it waits or says so, and resolves once the library is read", async ({ page }) => {
    const seed = t6Seed();
    seed.holdReads = [`${LOCAL}:Projects/Conveyor retrofit.md`]; // the note the alias [[CR retrofit]] names
    const f = await boot(page, seed);
    await openNote(page, LOCAL, "Index.md");
    // Not ready: no link is drawn as unresolved, and the ones drawn as pending look different from the same link once resolved.
    expect((await indexOf(page)).notes).toBeLessThan(noteCount());
    await expect(unresolved(page)).toHaveCount(0);
    const cr = link(page, "CR retrofit");
    await expect(cr).toHaveAttribute("data-pending", "true");
    await expect(cr).not.toHaveAttribute("data-unresolved", "true");
    const pendingLook = await look(cr);
    const tabs = (await state(page)).tabs.length;
    await cr.first().click();
    await page.waitForTimeout(1000);
    expect(await creates(f)).toEqual([]);
    expect(await f.has(LOCAL, "CR retrofit.md")).toBe(false);
    expect((await state(page)).tabs.length).toBe(tabs); // nothing opened yet: the note is not known
    await f.releaseReads();
    await readyAll(page);
    await opensOnceReady(page, "CR retrofit", "Projects/Conveyor retrofit.md", tabs);
    expect(await creates(f)).toEqual([]);
    // Ready: the pending mark is gone, and so is the pending look; the one real unresolved link is Ghost note.
    await page.getByTestId("tab").first().click();
    await expect(editor(page).locator('[data-wikilink][data-pending="true"]')).toHaveCount(0);
    await expect(unresolved(page)).toHaveCount(1);
    expect(await look(link(page, "CR retrofit"))).not.toBe(pendingLook);
  });

  test("the libraries list failed (empty after an error): links are not drawn unresolved, a click makes no note, and once the list is back the alias resolves", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, "Index.md");
    await readyAll(page);
    await f.setLibrariesDown(true);
    const calls = await f.librariesCalls();
    await expect.poll(() => f.librariesCalls(), { timeout: 10_000 }).toBeGreaterThan(calls); // the app's poll hit the error
    await page.waitForTimeout(500);
    await expect(unresolved(page)).toHaveCount(0, { timeout: 5000 });
    await expect(link(page, "CR retrofit")).toHaveAttribute("data-pending", "true", { timeout: 5000 });
    const tabs = (await state(page)).tabs.length;
    await link(page, "CR retrofit").first().click();
    await page.waitForTimeout(1000);
    expect(await creates(f)).toEqual([]);
    expect(await f.has(LOCAL, "CR retrofit.md")).toBe(false);
    await f.setLibrariesDown(false);
    await readyAll(page);
    await opensOnceReady(page, "CR retrofit", "Projects/Conveyor retrofit.md", tabs);
    expect(await creates(f)).toEqual([]);
  });
});

test.describe("[T6 r2-2] the Properties form on front matter that is not valid YAML", () => {
  const BROKEN = "---\ntitle: [unclosed\ntags: a\n---\nbody\n";
  const seedWithBroken = (): T4Seed => {
    const s = t6Seed();
    s.libraries[0].files["Broken.md"] = BROKEN;
    return s;
  };
  const panel = (page: Page) => body(page, "tags-properties");
  const field = (page: Page, id: string) => panel(page).getByTestId("properties-form").getByTestId(id);

  test("the form is refused with a notice, nothing is written, no second block, no repair; only Raw Apply replaces it", async ({ page }) => {
    const f = await boot(page, seedWithBroken());
    await openNote(page, LOCAL, "Broken.md");
    await expect(panel(page).getByTestId("prop-refusal")).toContainText(/not valid YAML/i);
    for (const id of ["prop-title", "prop-tags", "prop-aliases", "prop-ai"]) await expect(field(page, id), id).toBeDisabled();
    // An edit that gets past the disabled state (a script, a stale form) is refused as well: same notice, bytes unchanged.
    for (const id of ["prop-tags", "prop-title"]) {
      await field(page, id).evaluate((el) => {
        const i = el as HTMLInputElement;
        i.disabled = false;
        i.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(i, "q");
        i.dispatchEvent(new Event("input", { bubbles: true }));
        i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        i.blur();
      });
    }
    await page.waitForTimeout(1200);
    expect(await f.text(LOCAL, "Broken.md")).toBe(BROKEN);
    await expect(panel(page).getByTestId("prop-refusal")).toContainText(/not valid YAML/i);
    expect((await state(page)).tabs.find((t) => t.path === "Broken.md")!.dirty).toBe(false);
    // The raw block shows the file's text between its fences; looking at it and leaving writes nothing.
    await panel(page).getByTestId("prop-raw-toggle").click();
    await expect(panel(page).getByTestId("prop-raw")).toHaveValue(/^title: \[unclosed\ntags: a\n?$/);
    await panel(page).getByTestId("prop-raw-toggle").click();
    await page.waitForTimeout(800);
    expect(await f.text(LOCAL, "Broken.md")).toBe(BROKEN);
    // Raw Apply with YAML that parses is the one way out.
    await panel(page).getByTestId("prop-raw-toggle").click();
    await panel(page).getByTestId("prop-raw").fill("title: Fixed\ntags: [a]");
    await panel(page).getByTestId("prop-raw-apply").click();
    await expect.poll(async () => (await f.text(LOCAL, "Broken.md")) ?? "", { timeout: 5000 }).not.toBe(BROKEN);
    const now = (await f.text(LOCAL, "Broken.md"))!;
    expect(now.split("\n").filter((l) => l === "---")).toHaveLength(2);
    expect(now.endsWith("---\nbody\n")).toBe(true);
    expect(parseNote(new TextEncoder().encode(now)).frontMatter).toMatchObject({ title: "Fixed", tags: ["a"] });
    await panel(page).getByTestId("prop-raw-toggle").click();
    await expect(panel(page).getByTestId("prop-refusal")).toHaveCount(0);
    await expect(field(page, "prop-tags")).toBeEnabled();
  });
});

test.describe("[T6 r2-3] Undo is all or nothing", () => {
  async function renamed(page: Page) {
    const f = await boot(page);
    await readyAll(page);
    await renameInSidebar(page, LOCAL, PUMP, "Pump skid");
    await expect.poll(() => f.text(LOCAL, "Index.md"), { timeout: 10_000 }).toBe(renamedIndex());
    await expect(notice(page)).toContainText(/13 links/);
    await expect(page.getByTestId("links-undo")).toBeVisible();
    return f;
  }

  test("the old path is taken: Undo is refused before any write, says why, stays available, and works once the path is free", async ({ page }) => {
    const f = await renamed(page);
    await f.external(LOCAL, PUMP, "# Squatter\n");
    await page.waitForTimeout(400);
    const snap = sorted(await textsOf(f, LOCAL));
    await f.clearOps();
    await page.getByTestId("links-undo").click();
    await expect(notice(page)).toContainText(/exist|taken|already/i);
    await page.waitForTimeout(1000);
    expect(await mutations(f)).toEqual([]);
    expect(sorted(await textsOf(f, LOCAL))).toBe(snap);
    expect(await f.has(LOCAL, NEW)).toBe(true);
    await expect(page.getByTestId("links-undo")).toBeVisible();
    // The squatter goes; the same Undo now puts everything back.
    await f.externalDelete(LOCAL, PUMP);
    await page.getByTestId("links-undo").click();
    await expect.poll(async () => sorted(await textsOf(f, LOCAL)), { timeout: 10_000 }).toBe(sorted(L));
    expect(await f.text(LOCAL, PUMP)).toBe(E2E_PUMP);
    expect(await f.has(LOCAL, NEW)).toBe(false);
  });

  test("a write fails part-way: everything written is rolled back, Undo stays available, the message says it was not undone", async ({ page }) => {
    const f = await renamed(page);
    const snap = sorted(await textsOf(f, LOCAL));
    await f.failWrites(3, 1); // the third write of the Undo (two notes are back by then) throws once
    await page.getByTestId("links-undo").click();
    await expect(notice(page)).toContainText(/not undone/i, { timeout: 10_000 });
    await expect(notice(page)).not.toContainText(/partly/i);
    await page.waitForTimeout(800);
    expect(sorted(await textsOf(f, LOCAL))).toBe(snap); // every note, and the renamed one at its new path
    expect(await f.has(LOCAL, PUMP)).toBe(false);
    await expect(page.getByTestId("links-undo")).toBeVisible();
    await f.clearFailWrites();
    await page.getByTestId("links-undo").click();
    await expect.poll(async () => sorted(await textsOf(f, LOCAL)), { timeout: 10_000 }).toBe(sorted(L));
    expect(await f.text(LOCAL, PUMP)).toBe(E2E_PUMP);
  });

  test("a write fails and the rollback fails too: the message says Partly undone, never that nothing changed", async ({ page }) => {
    const f = await renamed(page);
    const snap = sorted(await textsOf(f, LOCAL));
    await f.failWrites(3, 1000); // from the third write on, every write throws: the two notes written cannot be put back
    await page.getByTestId("links-undo").click();
    await expect(notice(page)).toContainText(/partly undone/i, { timeout: 10_000 });
    await expect(notice(page)).not.toContainText(/nothing was changed|not undone/i);
    expect(sorted(await textsOf(f, LOCAL))).not.toBe(snap); // the premise: the first two writes did land
  });
});

test.describe("[T6 r2-4] a note that is not valid UTF-8 is named in the notice", () => {
  test("rename: its bytes stay, the notice counts what was rewritten and names the skipped note", async ({ page }) => {
    const latin = Buffer.concat([Buffer.from("# Latin note\n\nCaf", "latin1"), Buffer.from([0xe9]), Buffer.from(" [[Pump skid notes]]\n", "latin1")]);
    const b64 = latin.toString("base64");
    const seed = t6Seed();
    seed.libraries[0].files["Latin note.md"] = { base64: b64 };
    const f = await boot(page, seed);
    await readyAll(page, noteCount() + 1);
    await renameInSidebar(page, LOCAL, PUMP, "Pump skid");
    await expect.poll(() => f.text(LOCAL, "Index.md"), { timeout: 10_000 }).toBe(renamedIndex());
    await expect(notice(page)).toContainText(/13 links in 5 notes/);
    await expect(notice(page)).toContainText(/Latin note/);
    await expect(notice(page)).toContainText(/UTF-8/i);
    expect(await f.base64(LOCAL, "Latin note.md")).toBe(b64);
  });
});

test.describe("[T6 r2-5] the raw YAML text survives a revision change", () => {
  test("typed text stays in the textarea when the open note's body changes on disk", async ({ page }) => {
    const f = await boot(page);
    await openNote(page, LOCAL, "Projects/Conveyor retrofit.md");
    const raw = body(page, "tags-properties").getByTestId("prop-raw");
    await body(page, "tags-properties").getByTestId("prop-raw-toggle").click();
    const typed = (await raw.inputValue()).replace(/\n$/, "") + "\n# typed, not applied yet";
    await raw.fill(typed);
    await f.external(LOCAL, "Projects/Conveyor retrofit.md", E2E_CONVEYOR + "\nAnother line from outside.\n");
    await expect(editor(page)).toContainText("Another line from outside.", { timeout: 5000 });
    await expect(raw).toBeVisible();
    await expect(raw).toHaveValue(typed);
  });
});

test.describe("[T6 r2-6] the left Tags section collapses, per device", () => {
  const toggle = (page: Page) => page.getByTestId("tags-toggle");
  const treeArea = (page: Page) =>
    libHeader(page, LOCAL).evaluate((el) => {
      for (let n: HTMLElement | null = el.parentElement; n; n = n.parentElement) if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n.getBoundingClientRect().height;
      return 0;
    });

  test("the heading holds a toggle; collapsed hides the tree and the results; the choice survives a reload", async ({ page }) => {
    await boot(page);
    await readyAll(page);
    await expect(page.getByRole("heading", { name: "Tags", exact: true })).toBeVisible();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true"); // open by default (A)
    await expect(page.getByTestId("tag-tree")).toBeVisible();
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("tag-tree")).toBeHidden();
    await expect(page.getByTestId("tag-results")).toBeHidden();
    await expect(page.getByTestId("tags-heading")).toBeVisible();
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: () => unknown } }).__distill?.state === "function");
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("tag-tree")).toBeHidden();
    await toggle(page).click();
    await expect(page.getByTestId("tag-tree")).toBeVisible();
    await page.reload();
    await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: () => unknown } }).__distill?.state === "function");
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("tag-tree")).toBeVisible();
  });

  test("the tree area takes the free height: no tall tag block takes it, and collapsing Tags gives it back", async ({ page }) => {
    await boot(page);
    await readyAll(page);
    const open = await treeArea(page);
    expect(open).toBeGreaterThanOrEqual(300); // at 900 px of window height
    await toggle(page).click();
    await expect(page.getByTestId("tag-tree")).toBeHidden();
    expect(await treeArea(page)).toBeGreaterThan(open + 50);
  });
});
