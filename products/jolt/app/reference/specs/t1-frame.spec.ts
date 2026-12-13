// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "../fixture";

// T1 reference spec (Lydia, written before the app): the empty window frame, on the prototype first, then on the app.
// Uses only window.__jolt.state() and the test ids in reference/SPECS.md. Sizes (260, 270, 44) are in the app's own
// e2e spec; here only what both targets share.

const ORDER = ["open", "sidebar", "files", "clipboard"];

/** The four columns' test ids, in the order the page lists them, and their left edge. */
async function layout(page: import("@playwright/test").Page) {
  return page.locator('[data-testid^="col-"]').evaluateAll((els) =>
    els.map((e) => ({ id: (e.getAttribute("data-testid") ?? "").replace(/^col-/, ""), x: e.getBoundingClientRect().x, w: e.getBoundingClientRect().width })),
  );
}

test("the columns run Open, sidebar, files, Clipboard from left to right", async ({ page, open }) => {
  await open();
  const cols = await layout(page);
  expect(cols.map((c) => c.id)).toEqual(ORDER);
  for (let i = 1; i < cols.length; i++) expect(cols[i].x).toBeGreaterThanOrEqual(cols[i - 1].x + cols[i - 1].w - 1);
  for (const c of cols) expect(c.w, `${c.id} is visible`).toBeGreaterThan(0);
});

test("both panes start expanded", async ({ open, state }) => {
  await open();
  expect((await state()).columns).toEqual({ open: "expanded", clipboard: "expanded" });
});

test("Open collapses to a narrow strip and expands again", async ({ page, open, state }) => {
  await open();
  const before = (await layout(page)).find((c) => c.id === "open")!.w;
  const clipBefore = (await layout(page)).find((c) => c.id === "clipboard")!.w;
  const button = page.getByTestId("collapse-open");

  await button.click();
  await expect.poll(async () => (await state()).columns).toEqual({ open: "collapsed", clipboard: "expanded" });
  const strip = (await layout(page)).find((c) => c.id === "open")!.w;
  expect(strip).toBeLessThan(before);
  expect(strip).toBeCloseTo(44, 0);
  expect((await layout(page)).find((c) => c.id === "clipboard")!.w).toBeCloseTo(clipBefore, 0);

  await button.click();
  await expect.poll(async () => (await state()).columns).toEqual({ open: "expanded", clipboard: "expanded" });
  expect((await layout(page)).find((c) => c.id === "open")!.w).toBeGreaterThan(44);
});

test("Clipboard collapses to a narrow strip and expands again", async ({ page, open, state }) => {
  await open();
  const before = (await layout(page)).find((c) => c.id === "clipboard")!.w;
  const openBefore = (await layout(page)).find((c) => c.id === "open")!.w;
  const button = page.getByTestId("collapse-clipboard");

  await button.click();
  await expect.poll(async () => (await state()).columns).toEqual({ open: "expanded", clipboard: "collapsed" });
  const strip = (await layout(page)).find((c) => c.id === "clipboard")!.w;
  expect(strip).toBeLessThan(before);
  expect(strip).toBeCloseTo(44, 0);
  // Open is not touched by the other pane's collapse (it may grow or stay; it never becomes the strip).
  expect((await layout(page)).find((c) => c.id === "open")!.w).toBeGreaterThanOrEqual(openBefore - 1);

  await button.click();
  await expect.poll(async () => (await state()).columns).toEqual({ open: "expanded", clipboard: "expanded" });
  expect((await layout(page)).find((c) => c.id === "clipboard")!.w).toBeCloseTo(before, 0);
});

test("both panes can be collapsed at once, in either order, and the order of columns stays", async ({ page, open, state }) => {
  await open();
  await page.getByTestId("collapse-clipboard").click();
  await page.getByTestId("collapse-open").click();
  await expect.poll(async () => (await state()).columns).toEqual({ open: "collapsed", clipboard: "collapsed" });
  expect((await layout(page)).map((c) => c.id)).toEqual(ORDER);
});

test("the title bar has the Jolt mark, the name Jolt and at least one folder tab with a + button", async ({ page, open, state }) => {
  await open();
  const bar = page.getByTestId("titlebar");
  await expect(bar).toBeVisible();
  await expect(bar.getByTestId("jolt-mark")).toBeVisible();
  await expect(bar).toContainText("Jolt");
  await expect(bar.getByRole("tab").first()).toBeVisible();
  await expect(bar.getByRole("button", { name: "New tab" })).toBeVisible();
  const s = await state();
  expect(s.tabs.length).toBeGreaterThanOrEqual(1);
  expect(await bar.getByRole("tab").count()).toBe(s.tabs.length);
  expect(s.tabs[s.activeTab as number]).toBeDefined();
  for (const t of s.tabs) expect(t.title.length).toBeGreaterThan(0);
});

test("the default theme is Aura with the flame accent", async ({ open, state }) => {
  await open();
  const s = await state();
  expect(s.theme).toBe("aura");
  expect(s.accent.toUpperCase()).toBe("#E25822");
});
