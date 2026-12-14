import { expect, test, type Page } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { NOTES_MD, NOTES_PATH, PROJECTS, fakeFileByPath, fakeText, namesIn, openEditor, openFolders, openJolt, pcEdit, putFile, putsFor, seedJolt } from "./helpers/jolt";
import { checkConnection, openPaired, resetFake, setConnection } from "./helpers/pair";

// Hrongar's regression tests for H8 review r1 (reviews/H8-review-r1.md): coalesced offline saves, MdDraft, conflict
// copy names, New .md names. Lydia's h8-markdown.spec.ts is not edited.

test.beforeEach(async ({ page }) => {
  await openPaired(page);
  await seedJolt(page.request);
  await openJolt(page);
});
test.afterEach(async ({ request }) => resetFake(request));

const outbox = async (page: Page) => (await hoardState(page)).outbox as { pending: number; rejected: number };
const goOffline = async (page: Page) => {
  await setConnection(page.request, "server-down");
  await checkConnection(page);
  await expect.poll(async () => (await hoardState(page)).connection).toBe("server-down");
};
const goOnline = async (page: Page) => {
  await setConnection(page.request, "online");
  await checkConnection(page);
};

test("a conflict copy whose name is taken is saved as (phone conflict 2); the older copy is untouched", async ({ page }) => {
  await putFile(page.request, `${PROJECTS}/notes (phone conflict).md`, "text/markdown", "older copy\n");
  await openEditor(page);
  await tid(page, "md-editor").fill("# Phone\n");
  await pcEdit(page.request, NOTES_PATH, "# PC\n");
  await tid(page, "md-save").click();
  await expect(tid(page, "md-conflict")).toContainText("notes (phone conflict 2).md");
  const older = await fakeFileByPath(page.request, `${PROJECTS}/notes (phone conflict).md`);
  expect(await fakeText(page.request, older.id)).toBe("older copy\n");
  const copy = await fakeFileByPath(page.request, `${PROJECTS}/notes (phone conflict 2).md`);
  expect(await fakeText(page.request, copy.id)).toBe("# Phone\n");
  await expect(tid(page, "md-title")).toHaveText("notes (phone conflict 2).md");
});

test("two saves while offline: one queued item, one PUT with the latest body and the original base etag", async ({ page }) => {
  const before = await fakeFileByPath(page.request, NOTES_PATH);
  await openEditor(page);
  await goOffline(page);
  await tid(page, "md-editor").fill("first\n");
  await tid(page, "md-save").click();
  await expect(tid(page, "md-queued")).toBeVisible();
  await tid(page, "md-editor").fill("second\n");
  await tid(page, "md-save").click();
  await expect(tid(page, "md-save")).toBeDisabled();
  await expect.poll(async () => (await outbox(page)).pending).toBe(1);
  await goOnline(page);
  await expect.poll(async () => fakeText(page.request, before.id), { timeout: 30_000 }).toBe("second\n");
  await expect.poll(async () => (await outbox(page)).pending, { timeout: 30_000 }).toBe(0);
  await page.waitForTimeout(1500);
  const ok = (await putsFor(page.request, before.id)).filter((p) => p.status === 200);
  expect(ok).toEqual([{ status: 200, ifMatch: before.etag }]);
  expect((await namesIn(page.request, PROJECTS)).filter((n) => n.includes("phone conflict"))).toEqual([]);
  expect((await outbox(page)).rejected).toBe(0);
  await expect(tid(page, "md-out-of-date")).toHaveCount(0);
});

test("reopening a file with a save still queued shows the queued text and says it is waiting", async ({ page }) => {
  await openEditor(page);
  await goOffline(page);
  await tid(page, "md-editor").fill("queued body\n");
  await tid(page, "md-save").click();
  await expect(tid(page, "md-queued")).toBeVisible();
  await tid(page, "md-back").click();
  await tid(page, "preview-edit").click();
  await expect(tid(page, "md-editor")).toHaveValue("queued body\n");
  await expect(tid(page, "md-queued")).toContainText(/waiting/i);
  await expect(tid(page, "md-save")).toBeDisabled();
});

test("unsaved text survives a reload as a draft, and Discard drops it", async ({ page }) => {
  await openEditor(page);
  await tid(page, "md-editor").fill("draft text\n");
  await page.waitForTimeout(1200); // past the 500 ms autosave
  await page.reload();
  await openJolt(page);
  await openEditor(page);
  await expect(tid(page, "md-editor")).toHaveValue("draft text\n");
  await expect(tid(page, "md-restored")).toContainText(/restored unsaved changes/i);
  await expect(tid(page, "md-save")).toBeEnabled();
  await tid(page, "md-discard").click();
  await expect(tid(page, "md-editor")).toHaveValue(NOTES_MD);
  await expect(tid(page, "md-save")).toBeDisabled();
  await page.waitForTimeout(800);
  await page.reload();
  await openJolt(page);
  await openEditor(page);
  await expect(tid(page, "md-editor")).toHaveValue(NOTES_MD);
  await expect(tid(page, "md-restored")).toHaveCount(0);
});

test("Back with unsaved text keeps it: the preview says so and Edit brings it back; a save clears the draft", async ({ page }) => {
  await openEditor(page);
  await tid(page, "md-editor").fill("kept\n");
  await tid(page, "md-back").click();
  await expect(tid(page, "preview-draft-note")).toBeVisible();
  await tid(page, "preview-edit").click();
  await expect(tid(page, "md-editor")).toHaveValue("kept\n");
  await tid(page, "md-save").click();
  await expect(tid(page, "md-saved")).toBeVisible();
  await tid(page, "md-back").click();
  await expect(tid(page, "screen-preview")).toBeVisible();
  await expect(tid(page, "preview-draft-note")).toHaveCount(0);
});

test("Reload while out of date keeps the phone's text behind Undo", async ({ page }) => {
  await openEditor(page);
  await tid(page, "md-editor").fill("mine\n");
  await pcEdit(page.request, NOTES_PATH, "theirs\n");
  await expect(tid(page, "md-out-of-date")).toBeVisible({ timeout: 5_000 });
  await tid(page, "md-reload").click();
  await expect(tid(page, "md-editor")).toHaveValue("theirs\n");
  await tid(page, "md-undo-reload").click();
  await expect(tid(page, "md-editor")).toHaveValue("mine\n");
  await tid(page, "md-save").click(); // the old base: the conflict copy, nothing overwritten
  await expect(tid(page, "md-conflict")).toBeVisible();
  expect(await fakeText(page.request, (await fakeFileByPath(page.request, NOTES_PATH)).id)).toBe("theirs\n");
});

test("New .md refuses bad and taken names with a message, and Cancel creates nothing", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  const before = await namesIn(page.request, PROJECTS);
  await tid(page, "jolt-new-md").click();
  for (const bad of ["notes", "NOTES.md", "a/b", "..", ".hidden", "CON"]) {
    await tid(page, "new-md-name").fill(bad);
    await expect(tid(page, "new-md-create"), bad).toBeDisabled();
    await expect(tid(page, "new-md-hint"), bad).not.toHaveText(/creates/i);
  }
  await tid(page, "new-md-name").fill("notes");
  await expect(tid(page, "new-md-hint")).toContainText(/already/i);
  await tid(page, "new-md-cancel").click();
  expect(await namesIn(page.request, PROJECTS)).toEqual(before);
});
