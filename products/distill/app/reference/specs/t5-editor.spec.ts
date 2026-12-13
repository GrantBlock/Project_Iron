// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../t5-fixture";

// T5 reference specs (Lydia, before the code): the editor screen's layout, on the design (Main.dc.html + TabBar.dc.html) first,
// then on the app. Only the test ids of reference/SPECS-T5.md and the "New tab" button by its name. Sizes are the design's
// (tab strip, 40 px ribbon, 680 px page, 26 px status bar) with the tolerance a different renderer needs; colours are compared
// with the state's accent, never typed here.
const box = async (l: Locator) => (await l.boundingBox())!;
const hex = (rgb: string) => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  return m ? "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase() : rgb;
};
const css = (l: Locator, prop: string) => l.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const tabsOf = (page: Page) => page.getByTestId("tab");

test("the tabs sit in one row, left to right, none overlapping, each a small button-height strip", async ({ page, openEditor }) => {
  await openEditor();
  const tabs = tabsOf(page);
  expect(await tabs.count()).toBeGreaterThanOrEqual(2);
  const boxes = [];
  for (let i = 0; i < (await tabs.count()); i++) boxes.push(await box(tabs.nth(i)));
  for (const b of boxes) {
    expect(b.height, "tab height").toBeGreaterThanOrEqual(26);
    expect(b.height, "tab height").toBeLessThanOrEqual(36);
    expect(b.width, "tab width").toBeGreaterThan(40);
    expect(b.width, "tab width").toBeLessThanOrEqual(230);
  }
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i].x, "next tab starts at or after the end of the previous").toBeGreaterThanOrEqual(boxes[i - 1].x + boxes[i - 1].width - 1);
    expect(Math.abs(boxes[i].y + boxes[i].height - (boxes[0].y + boxes[0].height)), "tabs share a baseline").toBeLessThanOrEqual(3);
  }
  const strip = await box(page.getByTestId("tablist"));
  for (const b of boxes) {
    expect(b.x).toBeGreaterThanOrEqual(strip.x - 1);
    expect(b.x + b.width).toBeLessThanOrEqual(strip.x + strip.width + 1);
  }
});

test("exactly one tab is selected, it is the open note, and it looks different from the others", async ({ page, openEditor }) => {
  await openEditor();
  const tabs = tabsOf(page);
  const selected = tabs.and(page.locator('[aria-selected="true"]'));
  await expect(selected).toHaveCount(1);
  await expect(selected).toContainText("Conveyor retrofit");
  const other = tabs.and(page.locator('[aria-selected="false"]')).first();
  const look = async (l: Locator) => ({ bg: await css(l, "background-color"), weight: await css(l, "font-weight"), color: await css(l, "color"), height: (await box(l)).height });
  const a = await look(selected);
  const b = await look(other);
  expect(a.bg !== b.bg || a.weight !== b.weight || a.color !== b.color || a.height !== b.height, "the selected tab is styled apart").toBe(true);
});

test("the + button follows the last tab on the same row", async ({ page, openEditor }) => {
  await openEditor();
  const tabs = tabsOf(page);
  const last = await box(tabs.nth((await tabs.count()) - 1));
  const plus = await box(page.getByRole("button", { name: "New tab" }));
  expect(plus.x).toBeGreaterThanOrEqual(last.x + last.width - 1);
  const strip = await box(page.getByTestId("tablist"));
  const centre = plus.y + plus.height / 2;
  expect(centre).toBeGreaterThanOrEqual(strip.y - 4);
  expect(centre).toBeLessThanOrEqual(strip.y + strip.height + 4);
});

test("a tab with unsaved text shows a small dot in the accent colour", async ({ page, openEditor, makeDirty, state }) => {
  await openEditor();
  await makeDirty();
  const dot = page.getByTestId("tab-dirty").first();
  await expect(dot).toBeVisible();
  const b = await box(dot);
  expect(b.width).toBeGreaterThanOrEqual(4);
  expect(b.width).toBeLessThanOrEqual(10);
  expect(Math.abs(b.width - b.height)).toBeLessThanOrEqual(1);
  expect(hex(await css(dot, "background-color"))).toBe((await state()).accent);
  const owner = page.getByTestId("tab").filter({ has: dot });
  await expect(owner).toHaveCount(1);
});

test("the toolbar is one row between the tabs and the page, 36 to 44 px high, with at least six buttons", async ({ page, openEditor }) => {
  await openEditor();
  const bar = await box(page.getByTestId("editor-toolbar"));
  const strip = await box(page.getByTestId("tablist"));
  const pageBox = await box(page.getByTestId("editor-page"));
  expect(bar.height).toBeGreaterThanOrEqual(36);
  expect(bar.height).toBeLessThanOrEqual(44);
  expect(bar.y, "below the tab strip").toBeGreaterThanOrEqual(strip.y + strip.height - 1);
  expect(bar.y + bar.height, "above the page").toBeLessThanOrEqual(pageBox.y + 1);
  const buttons = page.getByTestId("editor-toolbar").getByRole("button");
  expect(await buttons.count()).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < (await buttons.count()); i++) {
    const b = await buttons.nth(i).boundingBox();
    if (!b || b.width === 0) continue; // an overflow button may be hidden
    expect(b.y, `button ${i} inside the row`).toBeGreaterThanOrEqual(bar.y - 1);
    expect(b.y + b.height, `button ${i} inside the row`).toBeLessThanOrEqual(bar.y + bar.height + 1);
  }
});

test("the page is a centred column, 600 to 720 px wide, inside the viewing area, with a title of 24 to 36 px", async ({ page, openEditor }) => {
  await openEditor();
  const view = await box(page.getByTestId("col-view"));
  const card = await box(page.getByTestId("editor-page"));
  expect(card.width).toBeGreaterThanOrEqual(600);
  expect(card.width).toBeLessThanOrEqual(720);
  expect(card.x).toBeGreaterThanOrEqual(view.x);
  expect(card.x + card.width).toBeLessThanOrEqual(view.x + view.width + 1);
  expect(Math.abs(card.x + card.width / 2 - (view.x + view.width / 2)), "centred").toBeLessThanOrEqual(12);
  const title = page.getByTestId("editor-page").getByText("Conveyor retrofit", { exact: true }).first();
  const size = parseFloat(await css(title, "font-size"));
  expect(size).toBeGreaterThanOrEqual(24);
  expect(size).toBeLessThanOrEqual(36);
  expect(parseInt(await css(title, "font-weight"), 10)).toBeGreaterThanOrEqual(600);
});

test("the status bar is one 22 to 32 px row under the viewing area with the word count", async ({ page, openEditor }) => {
  await openEditor();
  const bar = page.getByTestId("status-bar");
  const b = await box(bar);
  const view = await box(page.getByTestId("col-view"));
  expect(b.height).toBeGreaterThanOrEqual(22);
  expect(b.height).toBeLessThanOrEqual(32);
  expect(b.y).toBeGreaterThanOrEqual(view.y + view.height - 1);
  expect(b.width).toBeGreaterThanOrEqual(view.width);
  await expect(bar).toContainText(/\d+ words?/);
});

test("live preview: the line with the cursor shows its Markdown, the others show the rendered text", async ({ page, openEditor }) => {
  await openEditor();
  const text = await page.getByTestId("editor-page").innerText();
  expect(text).toContain("==42 ft/min==");
  expect(text).toContain("[[Line 3 guides|guide]]");
  expect(text).toContain("VFD sizing");
  expect(text).not.toContain("[[VFD sizing]]");
});

test("tasks are checkboxes, one of the four checked; the callout text is on the page", async ({ page, openEditor }) => {
  await openEditor();
  const boxes = page.getByTestId("editor-page").getByRole("checkbox");
  await expect(boxes).toHaveCount(4);
  expect(await boxes.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked))).toEqual([true, false, false, false]);
  await expect(page.getByTestId("editor-page")).toContainText("Shutdown window is fixed.");
});
