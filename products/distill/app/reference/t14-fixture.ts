// SPDX-License-Identifier: AGPL-3.0-only
import { defaultSeed, installFakeBridge } from "../test/t5-fake-bridge";
import { installFakeBridge4, type T4Seed } from "../test/t4-fake-bridge";
import { installT8Sync } from "../test/t8-fake-bridge";
import { SHARED, WIN_MINE, WIN_PATH, WIN_REQUEST } from "../test/t8-fixtures";
import { expect, test as base } from "./fixture";
import { installT14DesignShim } from "./t14-design-shim";

// The T14 fixture of the reference specs (Lydia): the status bar and the sync pill, on both targets.
//   design: StatusBar.dc.html and TabBar.dc.html (same folder as Main.dc.html, served by the harness) with the T14 shim (reference/t14-design-shim.ts);
//           the status bar shows "SHARED · 412 words", the tab bar the "Synced" pill.
//   app:    the Vite build in a plain browser. Status bar: the T5 fake bridge (a Local library with the "Conveyor retrofit" note, opened). Pill: the T4 fake
//           bridge with a Shared library and the T8 sync fake in its online state (the pill says "Synced").
// What a spec may use beyond fixture.ts: the test ids of reference/SPECS-T14.md.
interface T14Fixtures {
  /** Load the status bar on this target and wait until it is on screen with a scope badge and a word count. */
  openStatusBar: () => Promise<void>;
  /** Load the sync pill (Synced) on this target and wait until it is on screen. */
  openPill: () => Promise<void>;
}

export const test = base.extend<T14Fixtures>({
  openStatusBar: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript(installT14DesignShim);
        await page.goto(targetUrl.replace("Main.dc.html", "StatusBar.dc.html"));
      } else {
        await page.addInitScript(installFakeBridge, defaultSeed());
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
        await page.getByTestId("note-row").filter({ hasText: /^Conveyor retrofit$/ }).click();
        await page.getByTestId("editor").waitFor({ state: "visible" });
        await page.getByTestId("statusbar-words").waitFor({ state: "visible" });
      }
      await page.getByTestId("status-bar").first().waitFor({ state: "visible" });
    });
  },
  openPill: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript(installT14DesignShim);
        await page.goto(targetUrl.replace("Main.dc.html", "TabBar.dc.html"));
      } else {
        const seed: T4Seed = { libraries: [{ id: SHARED.id, name: SHARED.name, scope: "shared", files: { [WIN_PATH]: WIN_MINE } }], host: "online" };
        await page.addInitScript(installFakeBridge4, seed);
        await page.addInitScript(installT8Sync, { request: WIN_REQUEST, snapshot: { state: "online" as const, queued: 0, conflicts: [] } });
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
      }
      const pill = page.getByTestId("sync-pill").first();
      await pill.waitFor({ state: "visible" });
      await expect(pill).toHaveText("Synced");
    });
  },
});

export { expect };
