// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from "node:url";
import { expect, test as base } from "./fixture";
import { coreClient } from "../e2e/fakes-control";
import { REF_CORE_PORT } from "./targets-t3";

// Helpers of the R2-6 reference spec (Lydia). The prototype shows the conflict window on its "Conflict window" screen (`#conflict`,
// plain file); proto-shim-r26.js (prototype only; proto-shim.js is not touched) gives it the test ids of test/R2-6-CONTRACT.md.
// The app project forces a 409 on the harness's fake core: a file in the Shared root is listed (version 1) and selected, the
// page's event stream is blocked, another PC saves version 2 through the core, and Add files uploads the same name.
const refDir = fileURLToPath(new URL(".", import.meta.url));
const core = coreClient(`http://127.0.0.1:${REF_CORE_PORT}`);

export const NAME = "r26-plan-notes.md";

export const test = base.extend<{ openConflict: () => Promise<void> }>({
  openConflict: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      if (target === "prototype") {
        await page.addInitScript({ path: `${refDir}proto-shim.js` });
        await page.addInitScript({ path: `${refDir}proto-shim-r26.js` });
        await page.goto(`${targetUrl}#conflict`);
      } else {
        const name = `r26-${Date.now().toString(36)}-${NAME}`;
        await core.put(`/${name}`, "alpha\nbeta\ngamma\n");
        await page.route("**/v1/events", (r) => r.abort());
        await page.goto(targetUrl);
        await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
        const row = page.getByTestId("col-files").locator("tbody tr").filter({ has: page.locator("td:first-child").filter({ hasText: name }) });
        await expect(row).toBeVisible({ timeout: 10_000 });
        await row.locator("td").first().click({ modifiers: ["Control"] });
        await expect(row).toHaveAttribute("aria-selected", "true");
        await core.put(`/${name}`, "alpha\nbeta (theirs)\ngamma\n", 1);
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("col-files").getByRole("toolbar", { name: "File commands" }).getByRole("button", { name: "Add files" }).click()]);
        await chooser.setFiles([{ name, mimeType: "text/markdown", buffer: Buffer.from("alpha (mine)\nbeta\ngamma\n") }]);
        appName = name;
      }
      await expect(page.getByRole("dialog")).toBeVisible();
    });
  },
});

/** The name of the file in the window: fixed on the prototype, unique per test on the app. */
export let appName = NAME;
export const fileName = (target: string): string => (target === "prototype" ? "jolt-plan.md" : appName);
export { expect };
