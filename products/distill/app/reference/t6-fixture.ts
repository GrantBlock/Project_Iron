// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from "node:url";
import type { Locator } from "@playwright/test";
import { installFakeBridge4 } from "../test/t4-fake-bridge";
import { t6Seed } from "../test/t6-fixtures";
import { expect, test as base } from "./fixture";
import { installT6DesignShim } from "./t6-design-shim";

// The T6 fixture of the reference specs (Lydia): the right panel, on both targets.
//   design: Main.dc.html with the T1 shim and the T6 shim (reference/t6-design-shim.ts), RightPanel on its Info tab.
//   app:    the Vite build in a plain browser with the T4 multi-library bridge seeded by test/t6-fixtures.ts, the note "Pump skid
//           notes" open (3 headings, 11 backlinks) and the Properties' raw YAML view on.
// What a spec may use beyond fixture.ts: the test ids of reference/SPECS-T6.md.
const refDir = fileURLToPath(new URL(".", import.meta.url));

interface T6Fixtures {
  /** Load the right panel on this target and wait until Outline, Backlinks and the raw YAML are on screen. */
  openPanel: () => Promise<void>;
  /** The raw YAML block: the design's `pre`, the app's Properties textarea. */
  rawYaml: () => Locator;
}

export const test = base.extend<T6Fixtures>({
  openPanel: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "design") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript(installT6DesignShim);
        await page.goto(targetUrl);
      } else {
        await page.addInitScript(installFakeBridge4, t6Seed());
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
        await page.locator('[data-testid="tree-item"][data-library="lib-local"][data-path="Projects/Pump skid notes.md"]').getByTestId("note-row").click();
        await page.getByTestId("prop-raw-toggle").click();
      }
      for (const id of ["col-right", "outline-list", "backlinks-list", "raw-yaml"]) await page.getByTestId(id).first().waitFor({ state: "visible" });
    });
  },
  rawYaml: async ({ page, target }, use) => {
    await use(() => (target === "design" ? page.getByTestId("raw-yaml") : page.getByTestId("prop-raw")));
  },
});

export { expect };
