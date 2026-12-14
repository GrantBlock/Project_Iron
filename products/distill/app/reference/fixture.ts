// SPDX-License-Identifier: AGPL-3.0-only
import { test as base, expect, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import type { RefOptions } from "./targets";

// The shared fixture of the Distill reference specs (Lydia, T1; modelled on Jolt's reference/fixture.ts).
//
// A spec is written once and runs against the design screen and against the app. It may use only:
//   - the visible UI: roles, labels and text;
//   - the test ids listed in SPECS.md (the shim adds them to the design's DOM at runtime);
//   - `state()`: window.__distill.state(), the same read-only hook in both (reference/HOOK.md). On the design it
//     is provided by reference/proto-shim.js, which reads the design's DOM. The design files are never edited.
// Never the design's ids or classes, or the app's other hooks. What differs between the targets belongs in this
// file, not in a spec.

/** The T1 fields of window.__distill.state() (version 1); later tasks add fields. */
export interface RefState {
  version: number;
  platform: "desktop" | "web";
  theme: string;
  aura: string;
  accent: string;
  columns: { left: "expanded" | "collapsed"; right: "expanded" | "collapsed" };
  tabs: unknown[];
  activeTab: unknown;
  syncState: string;
}

type Hooked = { __distill?: { state?: () => RefState } };

interface Fixtures {
  /** Load the target fresh (nothing saved from an earlier test) and wait until it is ready. */
  open: () => Promise<void>;
  /** window.__distill.state(): a fresh copy each call. */
  state: () => Promise<RefState>;
  /** Uncaught page errors so far. Checked after every test: a spec fails if there are any. */
  pageErrors: string[];
}

const refDir = fileURLToPath(new URL(".", import.meta.url));

export const test = base.extend<Fixtures & RefOptions>({
  target: ["design", { option: true }],
  targetUrl: ["", { option: true }],

  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await use(errors);
      expect(errors, "uncaught errors in the page").toEqual([]);
    },
    { auto: true },
  ],

  open: async ({ page, target, targetUrl }, use) => {
    await use(async () => {
      // Every test has its own browser context, so nothing is saved from an earlier test.
      if (target === "design") await page.addInitScript({ path: `${refDir}proto-shim.js` });
      await page.goto(targetUrl);
      await waitReady(page);
    });
  },

  state: async ({ page }, use) => {
    await use(() => page.evaluate(() => (window as unknown as Hooked).__distill!.state!()));
  },
});

async function waitReady(page: Page) {
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function");
  // Both targets carry these test ids once ready (the shim adds them to the design after its <dc-import>s have loaded).
  for (const id of ["col-left", "col-view", "col-right", "collapse-left", "collapse-right", "app-header", "distill-mark"]) {
    await page.getByTestId(id).first().waitFor({ state: "attached" });
  }
}

export { expect };
