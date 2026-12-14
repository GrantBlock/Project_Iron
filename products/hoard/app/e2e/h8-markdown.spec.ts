import { expect, test, type Page } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import {
  EVIL_MD, NOTES_MD, NOTES_PATH, PROJECTS, fakeFileByPath, fakeText, namesIn, openEditor, openFolders, openJolt, pcEdit, putsFor, row, seedJolt, select,
} from "./helpers/jolt";
import { checkConnection, openPaired, resetFake, setConnection } from "./helpers/pair";

// H8 acceptance: S2b Markdown view and edit. Selectors and fake controls: TEST-CONTRACT.md "H8 test contract".
// Written before the implementation (Lydia); run at 390x844 and 360x800.

test.beforeEach(async ({ page }) => {
  await openPaired(page);
  await seedJolt(page.request);
  await openJolt(page);
});
test.afterEach(async ({ request }) => resetFake(request));

const PHONE_BODY = "# Phone edit\n\nWritten on the phone.\n";
const PC_BODY = "# PC edit\n\nWritten on the PC.\n";
const pending = async (page: Page) => ((await hoardState(page)).outbox as { pending: number; rejected: number });
const goOffline = async (page: Page) => {
  await setConnection(page.request, "server-down");
  await checkConnection(page);
  await expect.poll(async () => (await hoardState(page)).connection).toBe("server-down");
};
const goOnline = async (page: Page) => {
  await setConnection(page.request, "online");
  await checkConnection(page);
};

test("Edit on a .md is enabled and opens the editor with the file's text; Preview toggles", async ({ page }) => {
  await openEditor(page);
  await expect(tid(page, "md-title")).toHaveText("notes.md");
  await expect(tid(page, "md-editor")).toHaveValue(NOTES_MD);
  await expect(tid(page, "md-tab-edit")).toHaveAttribute("aria-selected", "true");
  await expect(tid(page, "md-save")).toBeDisabled(); // nothing changed yet
  await tid(page, "md-editor").fill(PHONE_BODY);
  await expect(tid(page, "md-save")).toBeEnabled();
  await tid(page, "md-tab-preview").click();
  await expect(tid(page, "md-tab-preview")).toHaveAttribute("aria-selected", "true");
  await expect(tid(page, "md-editor")).toBeHidden();
  await expect(tid(page, "md-preview").getByRole("heading", { name: "Phone edit" })).toBeVisible(); // the unsaved text, rendered
  await tid(page, "md-tab-edit").click();
  await expect(tid(page, "md-editor")).toHaveValue(PHONE_BODY); // nothing lost by toggling
  await tid(page, "md-back").click();
  await expect(tid(page, "screen-preview")).toBeVisible();
});

test("edit and save: the fake has the new body and a new etag; If-Match carried the base etag", async ({ page }) => {
  const before = await fakeFileByPath(page.request, NOTES_PATH);
  await openEditor(page);
  await tid(page, "md-editor").fill(PHONE_BODY);
  await tid(page, "md-save").click();
  await expect(tid(page, "md-saved")).toBeVisible();
  await expect(tid(page, "md-saved")).toContainText(/saved/i);
  await expect(tid(page, "md-conflict")).toHaveCount(0);
  await expect(tid(page, "md-save")).toBeDisabled(); // clean again
  const after = await fakeFileByPath(page.request, NOTES_PATH);
  expect(after.id).toBe(before.id);
  expect(after.etag).not.toBe(before.etag);
  expect(await fakeText(page.request, after.id)).toBe(PHONE_BODY);
  const puts = await putsFor(page.request, before.id);
  expect(puts).toEqual([{ status: 200, ifMatch: before.etag }]);
  expect(await namesIn(page.request, PROJECTS)).not.toContain("notes (phone conflict).md");
});

test("a second save uses the etag the first save returned", async ({ page }) => {
  const before = await fakeFileByPath(page.request, NOTES_PATH);
  await openEditor(page);
  await tid(page, "md-editor").fill(PHONE_BODY);
  await tid(page, "md-save").click();
  await expect(tid(page, "md-saved")).toBeVisible();
  const mid = await fakeFileByPath(page.request, NOTES_PATH);
  await tid(page, "md-editor").fill(PHONE_BODY + "\nMore.\n");
  await tid(page, "md-save").click();
  await expect.poll(async () => (await putsFor(page.request, before.id)).length).toBe(2);
  const puts = await putsFor(page.request, before.id);
  expect(puts.map((p) => p.status)).toEqual([200, 200]);
  expect(puts[1].ifMatch).toBe(mid.etag);
  expect(await fakeText(page.request, before.id)).toBe(PHONE_BODY + "\nMore.\n");
  await expect(tid(page, "md-conflict")).toHaveCount(0);
});

test("save against a file a PC changed: conflict copy next to it, both bodies kept, message says so", async ({ page }) => {
  const orig = await fakeFileByPath(page.request, NOTES_PATH);
  await openEditor(page);
  await tid(page, "md-editor").fill(PHONE_BODY);
  const changed = await pcEdit(page.request, NOTES_PATH, PC_BODY); // the PC saves first
  expect(changed.etag).not.toBe(orig.etag);
  await tid(page, "md-save").click();
  await expect(tid(page, "md-conflict")).toBeVisible();
  await expect(tid(page, "md-conflict")).toContainText("notes (phone conflict).md");
  await expect(tid(page, "md-conflict")).toContainText(/nothing was overwritten/i);
  await expect(tid(page, "md-saved")).toHaveCount(0);
  const kept = await fakeFileByPath(page.request, NOTES_PATH);
  expect(await fakeText(page.request, kept.id)).toBe(PC_BODY); // the PC's version stays
  const copy = await fakeFileByPath(page.request, `${PROJECTS}/notes (phone conflict).md`);
  expect(await fakeText(page.request, copy.id)).toBe(PHONE_BODY); // the phone's version is kept beside it
  const puts = await putsFor(page.request, orig.id);
  expect(puts.every((p) => p.ifMatch === orig.etag)).toBe(true);
  expect(puts.some((p) => p.status === 412)).toBe(true);
  await expect.poll(async () => (await pending(page)).rejected).toBe(0); // handled, not left rejected in the outbox
  expect((await pending(page)).pending).toBe(0);
});

test("out-of-date banner when the open file changes on a PC while editing; typed text is kept; Reload loads the PC version", async ({ page }) => {
  await openEditor(page);
  await expect(tid(page, "md-out-of-date")).toHaveCount(0);
  await tid(page, "md-editor").fill(PHONE_BODY);
  await pcEdit(page.request, NOTES_PATH, PC_BODY);
  await expect(tid(page, "md-out-of-date")).toBeVisible({ timeout: 5_000 });
  await expect(tid(page, "md-out-of-date")).toContainText(/out of date/i);
  await expect(tid(page, "md-editor")).toHaveValue(PHONE_BODY);
  await tid(page, "md-reload").click();
  await expect(tid(page, "md-out-of-date")).toHaveCount(0);
  await expect(tid(page, "md-editor")).toHaveValue(PC_BODY);
  await expect(tid(page, "md-save")).toBeDisabled();
});

test("no out-of-date banner for another file, or for the phone's own save", async ({ page }) => {
  await openEditor(page);
  await pcEdit(page.request, `${PROJECTS}/plain.txt`, "changed elsewhere\n");
  await page.waitForTimeout(1500);
  await expect(tid(page, "md-out-of-date")).toHaveCount(0);
  await tid(page, "md-editor").fill(PHONE_BODY);
  await tid(page, "md-save").click();
  await expect(tid(page, "md-saved")).toBeVisible();
  await page.waitForTimeout(1500); // the fake's own file.changed echo has arrived by now
  await expect(tid(page, "md-out-of-date")).toHaveCount(0);
});

test("toolbar inserts Markdown at the cursor or selection", async ({ page }) => {
  await openEditor(page);
  const ed = tid(page, "md-editor");
  const bar = page.getByRole("toolbar");
  await expect(bar.getByRole("button")).toHaveCount(5); // heading, bold, list, checkbox, link: nothing else
  await ed.fill("alpha beta\nitem\nlast");
  await select(page, 6, 10); // "beta"
  await tid(page, "md-tool-bold").click();
  await expect(ed).toHaveValue("alpha **beta**\nitem\nlast");
  await ed.fill("alpha beta\nitem\nlast");
  await select(page, 6, 10);
  await tid(page, "md-tool-link").click();
  await expect(ed).toHaveValue("alpha [beta](url)\nitem\nlast");
  await ed.fill("alpha beta\nitem\nlast");
  await select(page, 13); // caret inside "item"
  await tid(page, "md-tool-heading").click();
  await expect(ed).toHaveValue("alpha beta\n## item\nlast");
  await ed.fill("alpha beta\nitem\nlast");
  await select(page, 13);
  await tid(page, "md-tool-list").click();
  await expect(ed).toHaveValue("alpha beta\n- item\nlast");
  await ed.fill("alpha beta\nitem\nlast");
  await select(page, 13);
  await tid(page, "md-tool-checkbox").click();
  await expect(ed).toHaveValue("alpha beta\n- [ ] item\nlast");
  await ed.fill("ab");
  await select(page, 1); // no selection: bold inserts a placeholder at the caret, not at the end
  await tid(page, "md-tool-bold").click();
  await expect(ed).toHaveValue("a**bold**b");
  await expect(tid(page, "md-save")).toBeEnabled();
});

test("New .md: name prompt, .md added once, file created in the current folder and opened in the editor", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  await expect(tid(page, "jolt-new-md")).toBeEnabled();
  await tid(page, "jolt-new-md").click();
  await expect(tid(page, "new-md-name")).toBeVisible();
  await expect(tid(page, "new-md-create")).toBeDisabled(); // empty name
  await tid(page, "new-md-name").fill("meeting");
  await tid(page, "new-md-create").click();
  await expect(tid(page, "screen-md-editor")).toBeVisible();
  await expect(tid(page, "md-title")).toHaveText("meeting.md");
  await expect(tid(page, "md-editor")).toHaveValue("");
  expect(await namesIn(page.request, PROJECTS)).toContain("meeting.md");
  await tid(page, "md-editor").fill("# Meeting\n");
  await tid(page, "md-save").click();
  await expect(tid(page, "md-saved")).toBeVisible();
  const f = await fakeFileByPath(page.request, `${PROJECTS}/meeting.md`);
  expect(await fakeText(page.request, f.id)).toBe("# Meeting\n");
  // typing the extension does not double it
  await tid(page, "md-back").click();
  if (await tid(page, "screen-preview").isVisible()) await tid(page, "preview-back").click();
  await expect(tid(page, "screen-jolt")).toBeVisible();
  await tid(page, "jolt-new-md").click();
  await tid(page, "new-md-name").fill("second.md");
  await tid(page, "new-md-create").click();
  await expect(tid(page, "md-title")).toHaveText("second.md");
  const names = await namesIn(page.request, PROJECTS);
  expect(names).toContain("second.md");
  expect(names).not.toContain("second.md.md");
  await tid(page, "md-back").click();
  if (await tid(page, "screen-preview").isVisible()) await tid(page, "preview-back").click();
  await expect(row(page, "meeting.md")).toBeVisible();
});

test("New .md can be cancelled and creates nothing", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  const before = await namesIn(page.request, PROJECTS);
  await tid(page, "jolt-new-md").click();
  await tid(page, "new-md-name").fill("nope");
  await tid(page, "new-md-cancel").click();
  await expect(tid(page, "new-md-name")).toHaveCount(0);
  expect(await namesIn(page.request, PROJECTS)).toEqual(before);
});

test("offline save queues with the base etag and lands exactly once on reconnect", async ({ page }) => {
  const before = await fakeFileByPath(page.request, NOTES_PATH);
  await openEditor(page);
  await goOffline(page);
  await tid(page, "md-editor").fill(PHONE_BODY);
  await tid(page, "md-save").click();
  await expect(tid(page, "md-queued")).toBeVisible();
  await expect(tid(page, "md-queued")).toContainText(/queued|offline|when/i);
  await expect.poll(async () => (await pending(page)).pending).toBe(1);
  expect(await fakeText(page.request, before.id)).toBe(NOTES_MD); // nothing reached the server
  await goOnline(page);
  await expect.poll(async () => fakeText(page.request, before.id), { timeout: 30_000 }).toBe(PHONE_BODY);
  await expect.poll(async () => (await pending(page)).pending, { timeout: 30_000 }).toBe(0);
  await page.waitForTimeout(1500); // a duplicate would show up now
  const puts = (await putsFor(page.request, before.id)).filter((p) => p.status === 200);
  expect(puts).toEqual([{ status: 200, ifMatch: before.etag }]);
  expect((await fakeFileByPath(page.request, NOTES_PATH)).etag).not.toBe(before.etag);
  expect(await namesIn(page.request, PROJECTS)).not.toContain("notes (phone conflict).md");
});

test("offline save of a file that changed meanwhile becomes the conflict copy on reconnect", async ({ page }) => {
  const before = await fakeFileByPath(page.request, NOTES_PATH);
  await openEditor(page);
  await goOffline(page);
  await tid(page, "md-editor").fill(PHONE_BODY);
  await tid(page, "md-save").click();
  await expect(tid(page, "md-queued")).toBeVisible();
  await pcEdit(page.request, NOTES_PATH, PC_BODY); // a PC saves while the phone is offline
  await goOnline(page);
  await expect
    .poll(async () => namesIn(page.request, PROJECTS), { timeout: 30_000 })
    .toContain("notes (phone conflict).md");
  const copy = await fakeFileByPath(page.request, `${PROJECTS}/notes (phone conflict).md`);
  expect(await fakeText(page.request, copy.id)).toBe(PHONE_BODY);
  expect(await fakeText(page.request, before.id)).toBe(PC_BODY);
  await expect.poll(async () => (await pending(page)).pending, { timeout: 30_000 }).toBe(0);
  expect((await pending(page)).rejected).toBe(0);
  expect((await namesIn(page.request, PROJECTS)).filter((n) => n.includes("(phone conflict)"))).toHaveLength(1);
});

test("a file with raw HTML shows nothing executable in the editor or its preview", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
  await openEditor(page, "evil.md");
  await expect(tid(page, "md-editor")).toHaveValue(EVIL_MD); // literal text
  const live = (sel: string) => page.locator(`[data-testid="screen-md-editor"] ${sel}`).count();
  expect(await live("img")).toBe(0);
  expect(await live("script")).toBe(0);
  await tid(page, "md-tab-preview").click();
  const prev = tid(page, "md-preview");
  await expect(prev).toBeVisible();
  await expect(prev).toContainText("<script>"); // shown as text
  await expect(prev).toContainText("Plain");
  expect(await live("img")).toBe(0);
  expect(await live("script")).toBe(0);
  expect(await live('[onerror], [onclick], [onload]')).toBe(0);
  expect(await live('a[href^="javascript" i]')).toBe(0);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: unknown }).__pwned)).toBeUndefined();
  expect(dialogs).toEqual([]);
});

test("no callouts anywhere in the editor", async ({ page }) => {
  await openEditor(page);
  expect(await page.locator('[data-testid*="callout" i]').count()).toBe(0);
  expect((await tid(page, "screen-md-editor").innerText()).toLowerCase()).not.toMatch(/callout|annotat/);
  await tid(page, "md-tab-preview").click();
  expect(await page.locator('[data-testid*="callout" i]').count()).toBe(0);
});

test("editor layout: touch-size controls, no horizontal scroll, editor and Save in view", async ({ page }) => {
  await openEditor(page);
  for (const id of ["md-tab-preview", "md-tab-edit", "md-save", "md-back", "md-tool-heading", "md-tool-bold", "md-tool-list", "md-tool-checkbox", "md-tool-link"]) {
    const b = (await tid(page, id).boundingBox())!;
    expect(b.height, id).toBeGreaterThanOrEqual(44 - 1);
    expect(b.width, id).toBeGreaterThanOrEqual(44 - 1);
  }
  await expect(tid(page, "md-editor")).toBeInViewport();
  await expect(tid(page, "md-save")).toBeInViewport();
  const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.body.scrollWidth - innerWidth]);
  expect(over.every((n) => n <= 0)).toBe(true);
  await tid(page, "md-editor").fill(PHONE_BODY);
  await pcEdit(page.request, NOTES_PATH, PC_BODY);
  await expect(tid(page, "md-out-of-date")).toBeVisible({ timeout: 5_000 });
  const over2 = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(over2).toBeLessThanOrEqual(0);
  const r = (await tid(page, "md-reload").boundingBox())!;
  expect(r.height).toBeGreaterThanOrEqual(44 - 1 - 4); // design: Reload is 40px high; allow it
});
