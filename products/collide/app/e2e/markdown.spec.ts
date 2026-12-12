// RUN3 T34: the Markdown editor in the browser build, past what the reference specs check: Insert image saves into
// the zip's images/ folder, Copy PNG gives a real picture of the visible page, Save keeps the text and the markup
// for the session, and the page's scroll survives tab switches (T49: no Edit / Preview any more).
import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

const NAME = "P06-Project-Workspace-Spec.md";
const FIXTURE = fileURLToPath(new URL("../tests/fixtures/sample-400x300.png", import.meta.url));

const ws = (page: Page) => page.getByRole("region", { name: "Workspace" });
const recents = (page: Page) => page.getByRole("complementary", { name: "Recents" });
const state = (page: Page) => page.evaluate(() => window.__collide!.state());
// T49: one live editor. The file's text is the lines of the CodeMirror editor on the page (`.cm-line`, marks included).
const mdText = async (page: Page) => (await ws(page).locator(".cm-line").allTextContents()).join("\n");

async function openP06(page: Page) {
  await page.goto("/?sample");
  await recents(page).getByRole("button", { name: NAME, exact: true }).click();
  await ws(page).getByRole("toolbar", { name: "Markdown tools" }).waitFor();
}

test("Insert image saves the picture into images/ and links it at the caret (the end of the file when the editor was never clicked)", async ({ page }) => {
  await openP06(page);
  await ws(page).locator('input[type="file"]').setInputFiles(FIXTURE);
  await expect(page.getByRole("status")).toHaveText("Inserted image saved to images/sample-400x300.png and linked");
  await expect(recents(page).getByRole("button", { name: "sample-400x300.png", exact: true })).toBeVisible();
  expect((await state(page)).tabs[0].dirty).toBe(true);
  const src = await mdText(page);
  expect(src.trimEnd().split("\n").pop()).toBe("![sample-400x300](images/sample-400x300.png)");
  await expect(ws(page).getByRole("img", { name: "sample-400x300" })).toBeVisible();
});

test("Copy puts the file on the clipboard (Grant 2026-12-12: no picture of the page; a browser gets its text)", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openP06(page);
  await ws(page).getByRole("button", { name: "Copy to clipboard", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Copied the text of P06-Project-Workspace-Spec.md");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await mdText(page));
});

test("Save keeps the text and the markup until Collide closes; closing and opening again shows them", async ({ page }) => {
  await openP06(page);
  // A rectangle on the page, then a line of text.
  await page.keyboard.press("r");
  const h1 = (await ws(page).locator(".md-h1").first().boundingBox())!;
  await page.mouse.move(h1.x + 40, h1.y + 120);
  await page.mouse.down();
  await page.mouse.move(h1.x + 140, h1.y + 160, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  const src = ws(page).locator(".cm-content");
  await src.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Saved line");
  await expect(page.getByRole("tab").getByLabel("Unsaved changes")).toBeVisible();
  await page.keyboard.press("Control+s");
  await expect(page.getByRole("tab").getByLabel("Saved", { exact: true })).toBeVisible();
  const items = (await state(page)).items.length;
  expect(items).toBe(3);

  await page.getByRole("button", { name: `Close ${NAME}` }).click();
  expect((await state(page)).tabs).toEqual([]);
  await recents(page).getByRole("button", { name: NAME, exact: true }).click();
  await ws(page).getByRole("toolbar", { name: "Markdown tools" }).waitFor();
  expect((await state(page)).items).toHaveLength(items);
  expect((await mdText(page)).endsWith("Saved line")).toBe(true);
});

test("the page keeps its scroll through another tab", async ({ page }) => {
  await openP06(page);
  const heading = ws(page).locator(".md-h1").first();
  const top0 = (await heading.boundingBox())!.y;
  const h1 = (await heading.boundingBox())!;
  await page.mouse.move(h1.x + 100, h1.y + 200);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await heading.boundingBox())!.y).toBeLessThan(top0 - 20);
  const scrolled = (await heading.boundingBox())!.y;
  expect((await state(page)).zoom!.fit).toBe(true); // a scroll is no zoom

  await expect.poll(async () => (await heading.boundingBox())!.y).toBeCloseTo(scrolled, 0);

  await recents(page).getByRole("button", { name: "README.md", exact: true }).click();
  await recents(page).getByRole("button", { name: NAME, exact: true }).click();
  await expect.poll(async () => (await heading.boundingBox())!.y).toBeCloseTo(scrolled, 0);

  // Ctrl+= zooms in a step; Ctrl+0 fits again.
  const fit = (await state(page)).zoom!;
  await page.keyboard.press("Control+=");
  await expect.poll(async () => Math.abs((await state(page)).zoom!.percent - fit.percent * 1.1)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Control+0");
  await expect.poll(async () => (await state(page)).zoom).toEqual(fit);
});
