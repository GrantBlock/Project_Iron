// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator } from "@playwright/test";
import { installFakeBridge4 } from "../test/t4-fake-bridge";
import { t7Seed } from "../test/t7-fixtures";
import { expect, test as base } from "./fixture";
import { installT7DesignShim } from "./t7-design-shim";

// The T7 fixture of the reference specs (Lydia): the search palette and its results, on both targets.
//   design: Search.dc.html (same folder as Main.dc.html) with the T7 shim (reference/t7-design-shim.ts), query "guide".
//   app:    the Vite build in a plain browser with the T4 fake bridge seeded by test/t7-fixtures.ts. Two surfaces, because the spec puts full-text
//           search in the left sidebar and Quick open in a palette, where the design draws one box for both (ISSUES, T7 row):
//             palette: Ctrl+K, query "guide"  -> the design's frame, input row, footer and rows (title, badge, path);
//             search:  Ctrl+Shift+F, query "guide" -> the design's filter chips, matched lines with marks, count and empty text.
// What a spec may use beyond fixture.ts: the test ids of reference/SPECS-T7.md.

interface T7Fixtures {
  /** The palette frame on this target (design: the whole screen; app: Ctrl+K and "guide"); waits until the box and two rows are on screen. */
  openPalette: () => Promise<void>;
  /** The chips and the matched lines on this target (design: the same screen; app: the Search panel and "guide"); waits for two notes with a mark. */
  openSearch: () => Promise<void>;
  /** Type into the box of the open surface (design: the palette's box; app: the Search panel's box). */
  typeQuery: (text: string) => Promise<void>;
  /** The result rows of the search surface: design `quick-row`, app `result-group`. */
  rows: () => Locator;
  /** The count text of the search surface: design `quick-count`, app `search-count`. */
  count: () => Locator;
}

export const test = base.extend<T7Fixtures>({
  openPalette: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript(installT7DesignShim);
        await page.goto(targetUrl.replace("Main.dc.html", "Search.dc.html"));
      } else {
        await page.addInitScript(installFakeBridge4, t7Seed());
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
        await page.keyboard.press("Control+k");
        await page.getByTestId("quick-input").fill("guide");
      }
      for (const id of ["quick-palette", "quick-input", "quick-count", "quick-esc", "quick-footer", "quick-scrim"]) await page.getByTestId(id).first().waitFor({ state: "visible" });
      await expect.poll(() => page.getByTestId("quick-row").count()).toBeGreaterThanOrEqual(2);
      if (target === "design") {
        // The design page keeps moving while its web fonts settle (display=swap, blocked by the proxy). Wait for the fonts, then for the
        // list's and footer's y to be equal on two reads ~100 ms apart (bounded), so no spec measures a half-settled layout (ISSUES 68).
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const ys = () => page.evaluate(() => ["quick-list", "quick-footer"].map((id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().y ?? -1).join());
        let prev = await ys();
        for (let i = 0; i < 50; i++) {
          await page.waitForTimeout(100);
          const y = await ys();
          if (y === prev) break;
          prev = y;
        }
      }
    });
  },
  openSearch: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript(installT7DesignShim);
        await page.goto(targetUrl.replace("Main.dc.html", "Search.dc.html"));
        await page.getByTestId("quick-input").waitFor({ state: "visible" });
      } else {
        await page.addInitScript(installFakeBridge4, t7Seed());
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
        await page.keyboard.press("Control+Shift+F");
        await page.getByTestId("search-input").fill("guide");
      }
      await expect.poll(() => (target === "design" ? page.getByTestId("quick-row") : page.getByTestId("result-group")).count()).toBeGreaterThanOrEqual(2);
      await page.getByTestId("result-mark").first().waitFor({ state: "visible" });
      await page.getByTestId("scope-chip").first().waitFor({ state: "visible" });
    });
  },
  typeQuery: async ({ page, target }, use) => {
    await use(async (text: string) => {
      await page.getByTestId(target === "design" ? "quick-input" : "search-input").fill(text);
    });
  },
  rows: async ({ page, target }, use) => {
    await use(() => page.getByTestId(target === "design" ? "quick-row" : "result-group"));
  },
  count: async ({ page, target }, use) => {
    await use(() => page.getByTestId(target === "design" ? "quick-count" : "search-count"));
  },
});

export { expect };
