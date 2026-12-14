import { expect, test, type Page } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { PROJECTS, joltState, openFolders, openJolt, row, seedJolt } from "./helpers/jolt";
import { openPaired, resetFake } from "./helpers/pair";

// H5 acceptance: S2 Jolt Files (browse, breadcrumb, search, `.jolt`/`.zip` as folders). Selectors: TEST-CONTRACT.md "H5 test contract".

test.beforeEach(async ({ page }) => {
  await openPaired(page);
  await seedJolt(page.request);
  await openJolt(page);
});
test.afterEach(async ({ request }) => resetFake(request));

const names = (page: Page) => page.getByTestId("file-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-name")));

test("Jolt opens on Files at /Shared and state().jolt says so", async ({ page }) => {
  await expect(tid(page, "jolt-segment-files")).toHaveAttribute("aria-selected", "true");
  await expect(tid(page, "jolt-segment-clipboard")).toHaveAttribute("aria-selected", "false");
  const j = await joltState(page);
  expect(j).toMatchObject({ path: "/Shared", segment: "files", uploads: [] });
  await expect(row(page, "Hoard")).toHaveAttribute("data-kind", "folder");
  await expect(row(page, "notes")).toHaveAttribute("data-kind", "folder");
});

test("browse into folders; breadcrumb shows the path and each part goes back", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  expect((await joltState(page)).path).toBe(PROJECTS);
  const crumbs = tid(page, "jolt-breadcrumb");
  await expect(crumbs).toContainText("Shared");
  await expect(crumbs).toContainText("Hoard");
  await expect(crumbs).toContainText("Projects");
  expect(await names(page)).toEqual(expect.arrayContaining(["site-photo.png", "spec.pdf", "notes.md", "evil.md", "plain.txt", "bundle.jolt", "archive.zip"]));
  await crumbs.locator('[data-testid="breadcrumb-segment"][data-path="/Shared/Hoard"]').click();
  expect((await joltState(page)).path).toBe("/Shared/Hoard");
  await expect(row(page, "Projects")).toBeVisible();
  await expect(row(page, "notes.md")).toHaveCount(0);
  await tid(page, "jolt-breadcrumb").locator('[data-testid="breadcrumb-segment"][data-path="/Shared"]').click();
  expect((await joltState(page)).path).toBe("/Shared");
});

test("each row shows its kind (folder, archive, MD, PNG, PDF, TXT)", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  await expect(row(page, "notes.md").getByTestId("file-kind")).toHaveText(/md/i);
  await expect(row(page, "site-photo.png").getByTestId("file-kind")).toHaveText(/png/i);
  await expect(row(page, "spec.pdf").getByTestId("file-kind")).toHaveText(/pdf/i);
  await expect(row(page, "plain.txt").getByTestId("file-kind")).toHaveText(/txt/i);
  for (const n of ["notes.md", "site-photo.png", "spec.pdf", "plain.txt"]) await expect(row(page, n)).toHaveAttribute("data-kind", "file");
  await expect(row(page, "bundle.jolt")).toHaveAttribute("data-kind", "archive");
  await expect(row(page, "archive.zip")).toHaveAttribute("data-kind", "archive");
  await page.locator('[data-testid="breadcrumb-segment"][data-path="/Shared"]').click();
  await openFolders(page, ["notes"]);
  expect(await names(page)).toEqual(["readme.md", "todo.txt"]);
});

test("search filters the current folder; clearing restores it", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  const all = (await names(page)).length;
  expect(all).toBeGreaterThanOrEqual(7);
  await tid(page, "jolt-search").fill("notes");
  await expect.poll(() => names(page)).toEqual(["notes.md"]);
  await tid(page, "jolt-search").fill("zzz-nothing");
  await expect.poll(async () => (await names(page)).length).toBe(0);
  await expect(tid(page, "empty-state")).toBeVisible();
  await tid(page, "jolt-search").fill("");
  await expect.poll(async () => (await names(page)).length).toBe(all);
});

test("search is sent as q for the current folder", async ({ page, request }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  await tid(page, "jolt-search").fill("evil");
  await expect.poll(() => names(page)).toEqual(["evil.md"]);
  const log = (await (await request.get("/__fake/log")).json()).requests as { url: string }[];
  const hit = log.find((r) => r.url.includes("/jolt/shared") && /[?&]q=evil/.test(r.url));
  expect(hit, "GET /jolt/shared with q=evil").toBeTruthy();
  expect(decodeURIComponent(hit!.url)).toContain(`path=${PROJECTS}`);
});

test(".jolt opens like a folder, its entries open in the preview", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  await row(page, "bundle.jolt").click();
  await expect(tid(page, "screen-jolt")).toBeVisible();
  expect((await joltState(page)).path).toBe(`${PROJECTS}/bundle.jolt`);
  await expect(tid(page, "jolt-breadcrumb")).toContainText("bundle.jolt");
  await expect.poll(() => names(page)).toEqual(["inside.md", "inside.png"]);
  await row(page, "inside.md").click();
  await expect(tid(page, "screen-preview")).toBeVisible();
  await expect(tid(page, "preview-markdown")).toContainText("Inside the jolt");
});

test(".zip opens like a folder too", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects", "archive.zip"]);
  expect((await joltState(page)).path).toBe(`${PROJECTS}/archive.zip`);
  await expect.poll(() => names(page)).toEqual(["readme.txt"]);
  await row(page, "readme.txt").click();
  await expect(tid(page, "preview-text")).toContainText("zip entry text");
});

test("layout: segmented control and rows are touch size, no horizontal scroll", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  for (const id of ["jolt-segment-files", "jolt-segment-clipboard", "jolt-search", "jolt-upload-button", "jolt-new-md"]) {
    const box = await tid(page, id).boundingBox();
    expect(box, id).toBeTruthy();
    expect(box!.height, `${id} height`).toBeGreaterThanOrEqual(44 - 1);
  }
  for (const r of await page.getByTestId("file-row").all()) expect((await r.boundingBox())!.height).toBeGreaterThanOrEqual(44 - 1);
  const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.body.scrollWidth - innerWidth]);
  expect(over.every((n) => n <= 0)).toBe(true);
  await expect(tid(page, "tab-bar")).toBeInViewport();
});

test("New .md is present and enabled (H8 supersedes: it was disabled until H8)", async ({ page }) => {
  await expect(tid(page, "jolt-new-md")).toBeVisible();
  await expect(tid(page, "jolt-new-md")).toBeEnabled();
});

test("there is no rename, move or delete anywhere in Files", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  await row(page, "notes.md").click();
  const text = (await page.locator("body").innerText()).toLowerCase();
  for (const w of ["rename", "delete", "move to"]) expect(text, w).not.toContain(w);
});

test("Jolt state survives switching tabs: same folder when coming back", async ({ page }) => {
  await openFolders(page, ["Hoard", "Projects"]);
  await tid(page, "tab-home").click();
  await expect.poll(async () => (await hoardState(page)).tab).toBe("home");
  await tid(page, "tab-jolt").click();
  expect((await joltState(page)).path).toBe(PROJECTS);
});
