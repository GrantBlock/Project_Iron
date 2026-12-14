// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "../fixture";

// T1 reference spec (Lydia, written before the app): the empty window frame, on the design screen first, then on the app.
// Uses only window.__distill.state() and the test ids in reference/SPECS.md. Exact widths (280, 300, 44) and the
// empty-state texts belong to the app's own e2e spec (e2e/t1-shell.spec.ts); here only what both targets share.
// The design has the left sidebar at 280 px and the right panel at 300 px (LeftNav.dc.html, RightPanel.dc.html), so
// the expanded widths are checked here too (+-2 px for the border).

const ORDER = ["left", "view", "right"];

/** The three columns' test ids, in the order the page lists them, with left edge and width. */
async function layout(page: import("@playwright/test").Page) {
  return page.locator('[data-testid^="col-"]').evaluateAll((els) =>
    els.map((e) => ({ id: (e.getAttribute("data-testid") ?? "").replace(/^col-/, ""), x: e.getBoundingClientRect().x, w: e.getBoundingClientRect().width })),
  );
}
const width = async (page: import("@playwright/test").Page, id: string) => (await layout(page)).find((c) => c.id === id)!.w;

test("the columns run left, view, right from left to right", async ({ page, open }) => {
  await open();
  const cols = await layout(page);
  expect(cols.map((c) => c.id)).toEqual(ORDER);
  for (let i = 1; i < cols.length; i++) expect(cols[i].x).toBeGreaterThanOrEqual(cols[i - 1].x + cols[i - 1].w - 1);
  for (const c of cols) expect(c.w, `${c.id} is visible`).toBeGreaterThan(0);
});

test("the sidebars are 280 px and 300 px wide and the view takes the rest", async ({ page, open }) => {
  await open();
  expect(await width(page, "left")).toBeGreaterThanOrEqual(278);
  expect(await width(page, "left")).toBeLessThanOrEqual(282);
  expect(await width(page, "right")).toBeGreaterThanOrEqual(298);
  expect(await width(page, "right")).toBeLessThanOrEqual(302);
  expect(await width(page, "view")).toBeGreaterThan(500);
});

test("both sidebars start expanded", async ({ open, state }) => {
  await open();
  expect((await state()).columns).toEqual({ left: "expanded", right: "expanded" });
});

test("the left sidebar collapses to a narrow strip and expands again", async ({ page, open, state }) => {
  await open();
  const before = await width(page, "left");
  const rightBefore = await width(page, "right");
  const button = page.getByTestId("collapse-left");

  await button.click();
  await expect.poll(async () => (await state()).columns).toEqual({ left: "collapsed", right: "expanded" });
  expect(await width(page, "left")).toBeLessThan(before);
  expect(await width(page, "left")).toBeLessThanOrEqual(60);
  expect(await width(page, "right")).toBeCloseTo(rightBefore, 0);

  await button.click();
  await expect.poll(async () => (await state()).columns).toEqual({ left: "expanded", right: "expanded" });
  expect(await width(page, "left")).toBeCloseTo(before, 0);
});

test("the right sidebar collapses to a narrow strip and expands again", async ({ page, open, state }) => {
  await open();
  const before = await width(page, "right");
  const leftBefore = await width(page, "left");
  const button = page.getByTestId("collapse-right");

  await button.click();
  await expect.poll(async () => (await state()).columns).toEqual({ left: "expanded", right: "collapsed" });
  expect(await width(page, "right")).toBeLessThan(before);
  expect(await width(page, "right")).toBeLessThanOrEqual(60);
  expect(await width(page, "left")).toBeCloseTo(leftBefore, 0);

  await button.click();
  await expect.poll(async () => (await state()).columns).toEqual({ left: "expanded", right: "expanded" });
  expect(await width(page, "right")).toBeCloseTo(before, 0);
});

test("both sidebars can be collapsed at once, in either order, and the order of columns stays", async ({ page, open, state }) => {
  await open();
  await page.getByTestId("collapse-right").click();
  await page.getByTestId("collapse-left").click();
  await expect.poll(async () => (await state()).columns).toEqual({ left: "collapsed", right: "collapsed" });
  expect((await layout(page)).map((c) => c.id)).toEqual(ORDER);
});

// CHANGED in T4 (Lydia; Grant-approved 2026-12-13, ISSUES 13): was "the header shows the Distill mark and the name Distill" with no
// position. The common design has the mark and the name in the top row of the left sidebar (LeftNav), no header across the window.
// The old assertions (visible mark over 8 px, the text "Distill") are kept; the position is added.
test("the top row of the left sidebar shows the Distill mark and the name Distill, with no full-width header", async ({ page, open }) => {
  await open();
  const header = page.getByTestId("app-header");
  await expect(header).toBeVisible();
  await expect(page.getByTestId("col-left").getByTestId("app-header")).toHaveCount(1);
  await expect(header.getByTestId("distill-mark")).toBeVisible();
  const box = await header.getByTestId("distill-mark").boundingBox();
  expect(box!.width).toBeGreaterThan(8);
  expect(box!.height).toBeGreaterThan(8);
  await expect(header).toContainText("Distill");
  const hb = await header.boundingBox();
  expect(hb!.y).toBeLessThanOrEqual(1);
  expect(hb!.x).toBeLessThanOrEqual(1);
  expect(hb!.width).toBeLessThanOrEqual(282);
  expect(hb!.height).toBeGreaterThanOrEqual(32);
  expect(hb!.height).toBeLessThanOrEqual(64);
  await expect(header.getByTestId("collapse-left")).toBeVisible();
});

test("the accent is slate #5C7474", async ({ open, state }) => {
  await open();
  expect((await state()).accent.toUpperCase()).toBe("#5C7474");
});
