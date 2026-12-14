// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../t4-fixture";

// T4 reference spec (Lydia, before the code): the left sidebar's layout, on LeftNav.dc.html first, then on the app (`pnpm ref`).
// Only what both share (reference/SPECS-T4.md). Spec libraries (Local / Shared, badge text Local / Shared) against the design's
// notebooks (badge text SHARED / PC-1 / OBSIDIAN): the badge text is not compared for Local, ISSUES 4. Recent and Pinned are not in
// the design (the e2e covers them).

const box = async (l: Locator) => (await l.first().boundingBox())!;
const bg = (l: Locator) => l.first().evaluate((e) => getComputedStyle(e).backgroundColor);
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};
const ACCENT = rgb("#5C7474");

async function headers(page: Page) {
  const hs = page.getByTestId("library-header");
  const n = await hs.count();
  const out: { scope: string | null; text: string; box: { x: number; y: number; width: number; height: number }; badge: { x: number; y: number; width: number; height: number }; badgeBg: string; expanded: string | null }[] = [];
  for (let i = 0; i < n; i++) {
    const h = hs.nth(i);
    if (!(await h.isVisible())) continue;
    const badge = h.getByTestId("scope-badge");
    out.push({
      scope: await h.getAttribute("data-scope"),
      text: ((await h.innerText()) ?? "").trim(),
      box: (await h.boundingBox())!,
      badge: (await badge.boundingBox())!,
      badgeBg: await bg(badge),
      expanded: await h.getAttribute("aria-expanded"),
    });
  }
  return out;
}

test("top to bottom: the top row, New note, Quick open, the libraries, Tags, the footer", async ({ page, openSidebar }) => {
  await openSidebar();
  const ids = ["app-header", "new-note", "quick-open", "library-list", "tags-heading"];
  let last = -1;
  for (const id of ids) {
    const b = await box(page.getByTestId(id));
    expect(b.y, `${id} is below the one before`).toBeGreaterThanOrEqual(last - 1);
    last = b.y;
  }
  const foot = await box(page.getByTestId("col-left").getByRole("button", { name: "Appearance" }));
  expect(foot.y).toBeGreaterThan(last);
  const left = await box(page.getByTestId("col-left"));
  expect(foot.y + foot.height).toBeLessThanOrEqual(left.y + left.height + 1);
  expect(foot.y, "the footer sits in the lower part of the column").toBeGreaterThan(left.y + left.height - 160);
});

test("the top row holds the mark, the name and the collapse button, with the name left of the button", async ({ page, openSidebar }) => {
  await openSidebar();
  const row = await box(page.getByTestId("app-header"));
  const mark = await box(page.getByTestId("app-header").getByTestId("distill-mark"));
  const btn = await box(page.getByTestId("collapse-left"));
  expect(mark.x).toBeGreaterThanOrEqual(row.x);
  expect(mark.x).toBeLessThan(row.x + 30);
  expect(btn.x).toBeGreaterThan(row.x + row.width - 60);
  expect(btn.x + btn.width).toBeLessThanOrEqual(row.x + row.width + 1);
  const name = page.getByTestId("app-header").getByText("Distill", { exact: true });
  const nb = await box(name);
  expect(nb.x).toBeGreaterThan(mark.x + mark.width - 1);
  expect(nb.x + nb.width).toBeLessThanOrEqual(btn.x + 1);
});

test("New note is the filled accent button and Quick open the bordered row with Ctrl K, both inside the sidebar's padding", async ({ page, openSidebar }) => {
  await openSidebar();
  const left = await box(page.getByTestId("col-left"));
  for (const id of ["new-note", "quick-open"]) {
    const b = await box(page.getByTestId(id));
    expect(b.x, `${id} left margin`).toBeGreaterThanOrEqual(left.x + 8);
    expect(b.x + b.width, `${id} right margin`).toBeLessThanOrEqual(left.x + left.width - 8);
    expect(b.height, `${id} height`).toBeGreaterThanOrEqual(28);
    expect(b.height, `${id} height`).toBeLessThanOrEqual(44);
  }
  expect(await bg(page.getByTestId("new-note"))).toBe(ACCENT);
  await expect(page.getByTestId("quick-open")).toContainText(/Ctrl K/);
  expect(await bg(page.getByTestId("quick-open"))).not.toBe(ACCENT);
  const nn = await box(page.getByTestId("new-note"));
  const qo = await box(page.getByTestId("quick-open"));
  expect(qo.y).toBeGreaterThanOrEqual(nn.y + nn.height - 1);
});

test("every library header carries a small scope badge at its right end; Shared is filled with the accent, Local is not", async ({ page, openSidebar }) => {
  await openSidebar();
  const hs = await headers(page);
  expect(hs.length).toBeGreaterThanOrEqual(2);
  expect(hs.some((h) => h.scope === "shared")).toBe(true);
  expect(hs.some((h) => h.scope === "local")).toBe(true);
  for (const h of hs) {
    expect(h.box.height, "header height").toBeGreaterThanOrEqual(24);
    expect(h.box.height, "header height").toBeLessThanOrEqual(42);
    expect(h.badge.height, "badge height").toBeLessThanOrEqual(22);
    expect(h.badge.width, "badge width").toBeLessThanOrEqual(90);
    expect(h.badge.x + h.badge.width, "badge at the right end").toBeGreaterThan(h.box.x + h.box.width - 24);
    expect(h.badge.x + h.badge.width).toBeLessThanOrEqual(h.box.x + h.box.width + 1);
    if (h.scope === "shared") {
      expect(h.badgeBg).toBe(ACCENT);
      expect(h.badge.height).toBeGreaterThan(0);
      expect(h.text).toMatch(/shared/i);
    } else {
      expect(h.badgeBg).not.toBe(ACCENT);
      expect(h.text.length).toBeGreaterThan(0);
    }
  }
  const ys = hs.map((h) => h.box.y);
  expect([...ys].sort((a, b) => a - b)).toEqual(ys);
});

test("a library header collapses and expands its tree: aria-expanded flips and the next library moves up", async ({ page, openSidebar }) => {
  await openSidebar();
  const first = page.getByTestId("library-header").first();
  const second = page.getByTestId("library-header").nth(1);
  await expect(first).toHaveAttribute("aria-expanded", "true");
  const y0 = (await box(second)).y;
  await first.click();
  await expect(first).toHaveAttribute("aria-expanded", "false");
  await expect.poll(async () => (await box(second)).y).toBeLessThan(y0);
  await first.click();
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => (await box(second)).y).toBeCloseTo(y0, 0);
});

test("the sidebar is a full-height column that differs from the viewing area, the footer buttons are at its bottom", async ({ page, openSidebar }) => {
  await openSidebar();
  const left = await box(page.getByTestId("col-left"));
  expect(left.height).toBeGreaterThanOrEqual(800);
  expect(await bg(page.getByTestId("col-left"))).not.toBe(await bg(page.getByTestId("col-view")));
  await expect(page.getByTestId("col-left").getByRole("button", { name: "Appearance" })).toBeVisible();
});
