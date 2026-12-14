// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { installFakeBridge4 } from "../test/t4-fake-bridge";
import { LOCAL, SHARED, t4Seed } from "../test/t4-fixtures";
import { installT9 } from "../test/t9-fake-bridge";
import { LOCAL_NOTE, PICK_LOCAL, SHARED_NOTE, fragSessions, hostClips } from "../test/t9-fixtures";
import { expect, test as base } from "./fixture";
import { installT9DesignShim } from "./t9-design-shim";

// The T9 fixture of the reference specs (Lydia): the Jolt clipboard section and the Local-file warning, on both targets.
//   design: `Main.dc.html` (RightPanel on its Clipboard tab, the design's default) with the T1 shim and the T9 shim; and `JoltPicker.dc.html` after choosing the Local file
//           ("guide-measurements.xlsx") and "Link file". Both waits are settle-safe: `document.fonts.ready`, then the y of the tagged elements equal on two reads 100 ms apart
//           (the design keeps moving while its web fonts load; ISSUES 65 and 68).
//   app:    the Vite build in a plain browser with the T4 fake bridge plus the T9 bridge member (agent and host both there), a note open, the Clipboard section open;
//           for the warning: a Shared note and a Local pick inserted with Insert file.
// What a spec may use beyond fixture.ts: the test ids of reference/SPECS-T9.md.
const refDir = fileURLToPath(new URL(".", import.meta.url));

interface T9Fixtures {
  /** The clipboard section on this target, with at least four cards on screen and the layout settled. */
  openClips: () => Promise<void>;
  /** The Local-file warning after a Local Jolt file was linked into a note, settled. */
  openLinked: () => Promise<void>;
  id: (name: string) => Locator;
}

/** Wait for the fonts, then for the tagged elements' y to be equal on two reads ~100 ms apart (at most 50 reads). */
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

export const test = base.extend<T9Fixtures>({
  openClips: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript(installT9DesignShim);
        await page.goto(targetUrl);
      } else {
        await page.addInitScript(installFakeBridge4, t4Seed());
        await page.addInitScript(installT9, { status: { agent: true, host: true }, clips: hostClips(Date.now()), frag: fragSessions() });
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
        await page.locator(`[data-testid="tree-item"][data-library="${LOCAL.id}"][data-path="${LOCAL_NOTE}"]`).getByTestId("note-row").click();
        const h = page.getByTestId("clips-header");
        await h.waitFor({ state: "visible" });
        if ((await h.getAttribute("aria-expanded")) !== "true") await h.click();
      }
      for (const id of ["clips-title", "clips-mark", "clips-body", "clips-group-label", "clips-hidden-note"]) await page.getByTestId(id).first().waitFor({ state: "visible" });
      await expect.poll(() => page.getByTestId("clip-item").count()).toBeGreaterThanOrEqual(4);
      await settle(page, ["clips-title", "clips-group-label", "clip-item", "clips-hidden-note"]);
    });
  },
  openLinked: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript(installT9DesignShim);
        await page.goto(targetUrl.replace("Main.dc.html", "JoltPicker.dc.html"));
        await page.getByRole("button", { name: /guide-measurements\.xlsx/ }).click();
        await page.getByRole("button", { name: "Link file", exact: true }).click();
      } else {
        await page.addInitScript(installFakeBridge4, t4Seed());
        await page.addInitScript(installT9, { status: { agent: true, host: true }, picks: [PICK_LOCAL] });
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
        await page.locator(`[data-testid="tree-item"][data-library="${SHARED.id}"][data-path="${SHARED_NOTE}"]`).getByTestId("note-row").click();
        await page.getByTestId("editor").click();
        await page.getByTestId("editor-toolbar").getByRole("button", { name: "Insert file", exact: true }).click();
      }
      await page.getByTestId("jolt-warning").first().waitFor({ state: "visible" });
      await settle(page, ["jolt-warning"]);
    });
  },
  id: async ({ page }, use) => {
    await use((name: string) => page.getByTestId(name).first());
  },
});

export { expect };
