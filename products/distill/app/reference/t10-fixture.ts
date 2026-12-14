// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { installFakeBridge4 } from "../test/t4-fake-bridge";
import { installT10 } from "../test/t10-fake-bridge";
import { LOCAL, MANUAL, t10Seed } from "../test/t10-fixtures";
import { expect, test as base } from "./fixture";
import { installT10DesignShim } from "./t10-design-shim";

// The T10 fixture of the reference specs (Lydia): the Distill menu and the AI notes entries of a manual note, on both targets.
//   design: `Distill.dc.html` (served next to `Main.dc.html`) with the T1 shim and the T10 shim. The menu is open when the page loads ("Before"); the "After" button of the
//           prototype switch closes it and shows the entries in the right panel's AI notes tab. Waits are settle-safe: `document.fonts.ready`, then the y of the tagged
//           elements equal on two reads 100 ms apart (the design keeps moving while its web fonts load; ISSUES 65 and 68).
//   app:    the Vite build in a plain browser with the T4 fake bridge plus the T10 member (host there), the manual note `Line 3 guides.md` open; the menu opened from the
//           toolbar; for the entries Summarize and Extract actions run through the menu and the AI notes section is open.
// What a spec may use beyond fixture.ts: the test ids of reference/SPECS-T10.md.
const refDir = fileURLToPath(new URL(".", import.meta.url));

interface T10Fixtures {
  /** The Distill menu on this target, open, layout settled. */
  openMenu: () => Promise<void>;
  /** The AI notes of a manual note with two entries (Summarize, Extract actions), layout settled. */
  openEntries: () => Promise<void>;
  id: (name: string) => Locator;
}

async function settle(page: Page, ids: string[]) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const ys = () => page.evaluate((list) => list.map((id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().y ?? -1).join(), ids);
  let prev = await ys();
  for (let i = 0; i < 50; i++) {
    await page.waitForTimeout(100);
    const y = await ys();
    if (y === prev) return;
    prev = y;
  }
}
async function appReady(page: Page, targetUrl: string) {
  await page.addInitScript(installFakeBridge4, t10Seed());
  await page.addInitScript(installT10, { status: { host: true, claude: false } });
  await page.goto(targetUrl);
  await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
  await page.locator(`[data-testid="tree-item"][data-library="${LOCAL.id}"][data-path="${MANUAL}"]`).getByTestId("note-row").click();
  await page.getByTestId("editor-toolbar").waitFor({ state: "visible" });
}

export const test = base.extend<T10Fixtures>({
  openMenu: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript(installT10DesignShim);
        await page.goto(targetUrl.replace("Main.dc.html", "Distill.dc.html"));
      } else {
        await appReady(page, targetUrl);
        await page.getByTestId("editor-toolbar").getByRole("button", { name: "Distill", exact: true }).click();
      }
      for (const id of ["distill-menu", "distill-service"]) await page.getByTestId(id).first().waitFor({ state: "visible" });
      await expect.poll(() => page.getByTestId("distill-item").count()).toBeGreaterThanOrEqual(8);
      await settle(page, ["distill-menu", "distill-menu-label", "distill-item", "distill-service"]);
    });
  },
  openEntries: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript(installT10DesignShim);
        await page.goto(targetUrl.replace("Main.dc.html", "Distill.dc.html"));
        await page.getByRole("button", { name: "After", exact: true }).click();
      } else {
        await appReady(page, targetUrl);
        for (const name of ["Summarize", "Extract actions"]) {
          await page.getByTestId("editor-toolbar").getByRole("button", { name: "Distill", exact: true }).click();
          await page.getByTestId("distill-menu").getByRole("menuitem", { name, exact: true }).click();
          await expect.poll(() => page.getByTestId("ai-entry").count()).toBeGreaterThan(name === "Summarize" ? 0 : 1);
        }
      }
      for (const id of ["ai-manual-note", "ai-entry", "ai-entry-head", "ai-entry-text", "ai-copy", "ai-delete", "ai-insert"]) await page.getByTestId(id).first().waitFor({ state: "visible" });
      await settle(page, ["ai-manual-note", "ai-entry", "ai-entry-head", "ai-entry-text"]);
    });
  },
  id: async ({ page }, use) => {
    await use((name: string) => page.getByTestId(name).first());
  },
});

export { expect };
