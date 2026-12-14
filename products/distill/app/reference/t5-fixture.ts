// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from "node:url";
import { defaultSeed, fake, installFakeBridge } from "../test/t5-fake-bridge";
import { expect, test as base } from "./fixture";
import { installT5DesignShim } from "./t5-design-shim";

// The T5 fixture of the reference specs (Lydia): the editor screen, on both targets.
//   design: Main.dc.html with the T1 shim and the T5 test ids (reference/t5-design-shim.ts); the screen is already the
//           "Conveyor retrofit" note with five tabs, one of them with a dirty dot.
//   app:    the Vite build in a plain browser, with the in-memory `window.distill` bridge of test/t5-fake-bridge.ts (a fake
//           Local library seeded with the same note), two notes opened ("Line 3 guides", then "Conveyor retrofit") and the cursor
//           put on the "Target speed" line, as in the design.
// What a spec may use beyond fixture.ts: the test ids of reference/SPECS-T5.md and `getByRole("button", { name: "New tab" })`.
const refDir = fileURLToPath(new URL(".", import.meta.url));

interface T5Fixtures {
  /** Load the editor screen on this target and wait until it is ready. */
  openEditor: () => Promise<void>;
  /** Make sure one tab is dirty (the design has one; on the app a write is held and a letter typed). */
  makeDirty: () => Promise<void>;
}

export const test = base.extend<T5Fixtures>({
  openEditor: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript(installT5DesignShim);
        await page.goto(targetUrl);
      } else {
        await page.addInitScript(installFakeBridge, defaultSeed());
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
        for (const name of ["Line 3 guides", "Conveyor retrofit"]) await page.getByTestId("note-row").filter({ hasText: new RegExp(`^${name}$`) }).click();
        await page.getByTestId("editor").getByText("Target speed", { exact: false }).click();
      }
      for (const id of ["col-left", "col-view", "col-right", "tablist", "tab", "editor-toolbar", "editor-page", "status-bar"]) await page.getByTestId(id).first().waitFor({ state: "attached" });
    });
  },
  makeDirty: async ({ page, target }, use) => {
    await use(async () => {
      if (target === "design") return;
      await fake(page).hold(true);
      await page.getByTestId("editor").getByText("Closing line of the note", { exact: true }).click();
      await page.keyboard.press("End");
      await page.keyboard.type("!");
      await page.getByTestId("tab-dirty").first().waitFor({ state: "attached" });
    });
  },
});

export { expect };
