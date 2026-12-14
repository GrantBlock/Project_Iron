import { expect, test } from "@playwright/test";
import { MARK_PATHS, TABS, gotoTab, hoardState, openApp, tid } from "./helpers";
import { openPaired } from "./helpers/pair";

// H1 acceptance at 390x844 and 360x800 (projects in playwright.config.ts). Selectors: TEST-CONTRACT.md.

test.describe("shell", () => {
  test.beforeEach(async ({ page }) => openPaired(page)); // H3: the app starts unpaired (S0)

  test("header: mark, HOARD, status dot, avatar", async ({ page }) => {
    const h = tid(page, "mobile-header");
    await expect(h).toBeVisible();
    await expect(h.getByTestId("hoard-mark")).toBeVisible();
    await expect(h).toContainText(/hoard/i);
    await expect(h.getByTestId("status-dot")).toBeVisible();
    await expect(h.getByTestId("avatar-button")).toBeVisible();
  });

  test("header mark is the Hoard icon path data, coloured by currentColor", async ({ page }) => {
    const r = await tid(page, "mobile-header").getByTestId("hoard-mark").evaluate((svg) => {
      const paths = Array.from(svg.querySelectorAll("path"));
      return {
        d: paths.map((p) => p.getAttribute("d")),
        fills: paths.map((p) => getComputedStyle(p).fill),
        pathColors: paths.map((p) => getComputedStyle(p).color),
      };
    });
    expect(r.d).toEqual(MARK_PATHS);
    expect(r.fills).toEqual(r.pathColors); // fill resolves to the inherited text colour
  });

  test("tab bar: Home, Jolt, Frag, Ports; four equal tabs, each at least 44px tall", async ({ page }) => {
    await expect(tid(page, "tab-bar")).toBeVisible();
    const widths: number[] = [];
    for (const t of TABS) {
      const tab = tid(page, `tab-${t}`);
      await expect(tab).toBeVisible();
      await expect(tab).toContainText(new RegExp(`^\\s*${t}\\s*$`, "i"));
      const b = (await tab.boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.width).toBeGreaterThanOrEqual(44);
      widths.push(b.width);
    }
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2);
    await expect(tid(page, "tab-home")).toHaveAttribute("aria-current", "page");
  });

  test("Home: heading, four ActionCards (H13 supersedes: was three) with the ticket's labels, composer in view", async ({ page }) => {
    const heading = tid(page, "home-heading");
    await expect(heading).toBeVisible();
    expect(((await heading.textContent()) ?? "").replace(/\s+/g, " ").trim().toUpperCase()).toBe("WHAT ARE WE TESTING TODAY?");
    const cards = tid(page, "action-card");
    await expect(cards).toHaveCount(4); // H13 supersedes: was 3
    const labels = ["Ask Frag about a session", "Photo to Jolt", "Open a port", "Notes in Distill"];
    for (let i = 0; i < 4; i++) {
      await expect(cards.nth(i)).toBeVisible();
      expect(((await cards.nth(i).textContent()) ?? "").replace(/\s+/g, " ").toLowerCase()).toContain(labels[i].toLowerCase());
      const b = (await cards.nth(i).boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    await expect(tid(page, "composer")).toBeVisible();
    await expect(tid(page, "composer")).toBeInViewport();
    await expect(tid(page, "tab-bar")).toBeInViewport();
  });

  test("tab switching updates __hoard.state().tab and shows the screen", async ({ page }) => {
    expect((await hoardState(page)).tab).toBe("home");
    for (const t of ["jolt", "frag", "ports"] as const) {
      await gotoTab(page, t);
      await expect(tid(page, `tab-${t}`)).toHaveAttribute("aria-current", "page");
      await expect(tid(page, "tab-home")).not.toHaveAttribute("aria-current", "page");
      await expect(tid(page, `screen-${t}`)).toBeVisible();
      // Planner, ISSUES 17/26: tabs with real content (Jolt from H5, Frag from H6, Ports from H7) have no empty state.
      if (t !== "jolt" && t !== "frag" && t !== "ports") await expect(tid(page, "empty-state")).toBeVisible();
      await expect(tid(page, "home-heading")).toHaveCount(0);
      await expect(tid(page, "tab-bar")).toBeInViewport();
    }
    await gotoTab(page, "home");
    await expect(tid(page, "home-heading")).toBeVisible();
    await expect(tid(page, "screen-home")).toBeVisible();
  });

  test("__hoard.state() has the contract shape in the browser", async ({ page }) => {
    const s = await hoardState(page);
    expect(typeof s.version).toBe("string");
    expect(typeof s.route).toBe("string");
    expect(s.tab).toBe("home");
    expect(["dark", "light"]).toContain(s.theme);
    expect(s.connection).toBe("online"); // paired (H3)
  });

  test("dark by default; light when the system prefers light", async ({ page }) => {
    expect((await hoardState(page)).theme).toBe("dark");
    await page.emulateMedia({ colorScheme: "light" });
    await openApp(page);
    expect((await hoardState(page)).theme).toBe("light");
  });

  test("text at 200% has no horizontal scroll at 360px, on every tab", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    for (const t of TABS) {
      await gotoTab(page, t);
      const m = await page.evaluate(() => ({
        doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        body: document.body.scrollWidth - document.body.clientWidth,
        vw: document.documentElement.clientWidth,
      }));
      expect(m.vw).toBeLessThanOrEqual(360);
      expect(m.doc, `${t}: document scrolls horizontally`).toBeLessThanOrEqual(0);
      expect(m.body, `${t}: body scrolls horizontally`).toBeLessThanOrEqual(0);
    }
    // the tab bar and composer remain usable
    await gotoTab(page, "home");
    await expect(tid(page, "tab-bar")).toBeInViewport();
  });
});
