// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";

// B01 acceptance (Lydia, written before the app): the Burst shell in the browser build (`pnpm e2e`).
// Names are in TEST-CONTRACT.md.

type Col = "expanded" | "collapsed";
type State = {
  version: number;
  app: string;
  accent: string;
  theme: string;
  view: string;
  lanes: string;
  scope: string;
  columns: { left: Col; right: Col };
};
type Hooked = { __burst?: { state?: () => State } };

async function openShell(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__burst?.state === "function");
}
const state = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__burst!.state!());

test.describe("B01 shell", () => {
  test("hook reports version 1, app Burst, defaults week and shared", async ({ page }) => {
    await openShell(page);
    const s = await state(page);
    expect(s.version).toBe(1);
    expect(s.app).toBe("Burst");
    expect(s.view).toBe("week");
    expect(s.scope).toBe("shared");
    expect(s.columns).toEqual({ left: "expanded", right: "expanded" });
    expect(s.accent.toUpperCase()).toBe("#8F8793");
  });

  test("computed --accent is #8F8793", async ({ page }) => {
    await openShell(page);
    const accent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
    expect(accent.toUpperCase()).toBe("#8F8793");
  });

  test("the mark is an inline svg with fill currentColor, never an img", async ({ page }) => {
    await openShell(page);
    const mark = page.getByTestId("burst-mark").first();
    await expect(mark).toBeVisible();
    expect(await mark.evaluate((el) => el.tagName.toLowerCase())).toBe("svg");
    expect(await mark.evaluate((el) => el.namespaceURI)).toBe("http://www.w3.org/2000/svg");
    const fills = await mark.evaluate((el) => {
      const own = el.getAttribute("fill");
      const inner = [...el.querySelectorAll("[fill]")].map((n) => n.getAttribute("fill"));
      return { own, inner };
    });
    expect([fills.own, ...fills.inner]).toContain("currentColor");
    expect(await page.locator('img[src*="burst" i], img[src*="favicon" i], img[src$=".svg"]').count()).toBe(0);
    expect(await page.locator('[data-testid="burst-mark"] img, img[data-testid="burst-mark"]').count()).toBe(0);
  });

  test("columns are left, view, right in DOM and screen order", async ({ page }) => {
    await openShell(page);
    const cols = await page.evaluate(() =>
      [...document.querySelectorAll("[data-col]")].map((el) => ({
        col: el.getAttribute("data-col"),
        x: el.getBoundingClientRect().left,
      })),
    );
    expect(cols.map((c) => c.col)).toEqual(["left", "view", "right"]);
    expect(cols[0].x).toBeLessThan(cols[1].x);
    expect(cols[1].x).toBeLessThan(cols[2].x);
  });

  test("both sidebars collapse and expand; state().columns follows", async ({ page }) => {
    await openShell(page);
    const left = page.getByTestId("collapse-left");
    const right = page.getByTestId("collapse-right");
    await expect(left).toHaveAttribute("aria-expanded", "true");
    await expect(right).toHaveAttribute("aria-expanded", "true");

    await left.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ left: "collapsed", right: "expanded" });
    await expect(left).toHaveAttribute("aria-expanded", "false");
    await right.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ left: "collapsed", right: "collapsed" });
    await expect(right).toHaveAttribute("aria-expanded", "false");

    await left.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ left: "expanded", right: "collapsed" });
    await right.click();
    await expect.poll(async () => (await state(page)).columns).toEqual({ left: "expanded", right: "expanded" });
  });

  test("the view switch updates state().view", async ({ page }) => {
    await openShell(page);
    await page.getByTestId("view-day").click();
    await expect.poll(async () => (await state(page)).view).toBe("day");
    await page.getByTestId("view-month").click();
    await expect.poll(async () => (await state(page)).view).toBe("month");
    await page.getByTestId("view-week").click();
    await expect.poll(async () => (await state(page)).view).toBe("week");
  });

  test("the Local/Shared switch updates state().scope", async ({ page }) => {
    await openShell(page);
    await page.getByTestId("scope-local").click();
    await expect.poll(async () => (await state(page)).scope).toBe("local");
    await page.getByTestId("scope-shared").click();
    await expect.poll(async () => (await state(page)).scope).toBe("shared");
  });

  test("state() returns a fresh object each call and mutating it changes nothing", async ({ page }) => {
    await openShell(page);
    const result = await page.evaluate(() => {
      const hook = (window as unknown as Hooked).__burst!.state!;
      const a = hook();
      const b = hook();
      const distinct = a !== b && a.columns !== b.columns;
      (a as { view: string }).view = "tampered";
      (a.columns as { left: string }).left = "tampered";
      (a as unknown as { extra: number }).extra = 1;
      const c = hook();
      return { distinct, view: c.view, left: c.columns.left, extra: "extra" in c };
    });
    expect(result).toEqual({ distinct: true, view: "week", left: "expanded", extra: false });
  });
});
