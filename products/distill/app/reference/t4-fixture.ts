// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from "node:url";
import { installFakeBridge4 } from "../test/t4-fake-bridge";
import { t4Seed } from "../test/t4-fixtures";
import { expect, test as base } from "./fixture";
import { installT4DesignShim } from "./t4-design-shim";

// The T4 fixture of the reference specs (Lydia): the left sidebar, on both targets.
//   design: Main.dc.html with the T1 shim and the T4 test ids (reference/t4-design-shim.ts).
//   app:    the Vite build in a plain browser with the T4 in-memory `window.distill` bridge (test/t4-fake-bridge.ts: two Local
//           libraries and one Shared, all expanded) and no note open.
// What a spec may use beyond fixture.ts: the test ids of reference/SPECS-T4.md and `getByRole("button", { name: "Appearance" })`.
const refDir = fileURLToPath(new URL(".", import.meta.url));

interface T4Fixtures {
  /** Load the sidebar on this target and wait until it is ready. */
  openSidebar: () => Promise<void>;
}

export const test = base.extend<T4Fixtures>({
  openSidebar: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      let design = false;
      if (target === "design") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript(installT4DesignShim);
        await page.goto(targetUrl);
        design = true;
      } else {
        await page.addInitScript(installFakeBridge4, t4Seed());
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
      }
      for (const id of ["col-left", "app-header", "new-note", "quick-open", "library-list", "tags-heading", "collapse-left"]) await page.getByTestId(id).first().waitFor({ state: "attached" });
      await page.getByTestId("library-header").first().waitFor({ state: "visible" });
      if (design) {
        // The design page keeps moving while its web fonts settle (display=swap, blocked by the proxy), so a baseline read
        // right here can be a few px off. Wait for the fonts, then for the header's y to be equal on two reads ~100 ms apart (bounded).
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const yOf = () => page.getByTestId("library-header").first().evaluate((el) => el.getBoundingClientRect().y);
        let prev = await yOf();
        for (let i = 0; i < 50; i++) {
          await page.waitForTimeout(100);
          const y = await yOf();
          if (y === prev) break;
          prev = y;
        }
      }
    });
  },
});

export { expect };
