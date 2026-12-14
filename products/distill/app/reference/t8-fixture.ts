// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from "node:url";
import type { Locator } from "@playwright/test";
import { installFakeBridge4, type T4Seed } from "../test/t4-fake-bridge";
import { installT8Sync } from "../test/t8-fake-bridge";
import { PC2, SHARED, WIN_MINE, WIN_PATH, WIN_REQUEST } from "../test/t8-fixtures";
import { expect, test as base } from "./fixture";
import { installT8DesignShim } from "./t8-design-shim";

// The T8 fixture of the reference specs (Lydia): the Jolt conflict window (design screen 7), on both targets.
//   design: Conflict.dc.html (same folder as Main.dc.html) with the T8 shim (reference/t8-design-shim.ts); shows the pick step.
//   app:    the Vite build in a plain browser with the T4 fake bridge (a Shared library "Plant" with the note open) and the T8 sync fake
//           (test/t8-fake-bridge.ts); the fixture raises a conflict and waits for the window, the tab badge, the pill and the banner.
// What a spec may use beyond fixture.ts: the test ids of reference/SPECS-T8.md.
const refDir = fileURLToPath(new URL(".", import.meta.url));

interface T8Fixtures {
  /** Load the conflict screen on this target and wait until the window (pick step), badge, pill and banner are on screen. */
  openConflict: () => Promise<void>;
  /** Go to the merge view (click Merge…). */
  toMerge: () => Promise<void>;
  /** A test id's element. */
  id: (name: string) => Locator;
}

export const test = base.extend<T8Fixtures>({
  openConflict: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript(installT8DesignShim);
        await page.goto(targetUrl.replace("Main.dc.html", "Conflict.dc.html"));
      } else {
        const seed: T4Seed = { libraries: [{ id: SHARED.id, name: SHARED.name, scope: "shared", files: { [WIN_PATH]: WIN_MINE } }], host: "online" };
        await page.addInitScript(installFakeBridge4, seed);
        await page.addInitScript(installT8Sync, { request: WIN_REQUEST });
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
        await page.locator(`[data-testid="tree-item"][data-library="${SHARED.id}"][data-path="${WIN_PATH}"]`).getByTestId("note-row").click();
        await page.getByTestId("editor").waitFor({ state: "visible" });
        await page.evaluate(
          (c) => (window as unknown as { __t8sync: { set(s: unknown): void } }).__t8sync.set(c),
          { state: "conflict", queued: 0, conflicts: [{ library: SHARED.id, path: WIN_PATH, mineRev: "r41", theirsRev: "r42", theirsPC: PC2, detectedAt: "2026-12-14T10:00:00.000Z" }] },
        );
      }
      for (const name of ["conflict-window", "conflict-copy", "conflict-merge", "conflict-overwrite", "tab-conflict", "sync-pill", "conflict-banner"]) {
        await page.getByTestId(name).first().waitFor({ state: "visible" });
      }
    });
  },
  toMerge: async ({ page }, use) => {
    await use(async () => {
      await page.getByTestId("conflict-merge").click();
      await page.getByTestId("conflict-save-merged").waitFor({ state: "visible" });
    });
  },
  id: async ({ page }, use) => {
    await use((name: string) => page.getByTestId(name).first());
  },
});

export { expect };
