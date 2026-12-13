// SPDX-License-Identifier: AGPL-3.0-only
import { test as base, expect, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import type { RefOptions } from "./targets";

// The shared fixture of the Jolt reference specs (Lydia, T1; modelled on Collide's reference/fixture.ts).
//
// A spec is written once and runs against the prototype and against the app. It may use only:
//   - the visible UI: roles, labels and text;
//   - the test ids listed in SPECS.md (the shim adds them to the prototype's DOM at runtime);
//   - `state()`: window.__jolt.state(), the same read-only hook in both (reference/HOOK.md). On the prototype it
//     is provided by reference/proto-shim.js, which reads the prototype's DOM. The prototype file is never edited.
// Never the prototype's ids or classes, `S`, or the app's other hooks. What differs between the targets belongs
// in this file, not in a spec.

/** The T1 fields of window.__jolt.state() (version 1); later tasks add fields. */
export interface RefState {
  version: number;
  theme: string;
  aura: string;
  accent: string;
  columns: { open: "expanded" | "collapsed"; clipboard: "expanded" | "collapsed" };
  tabs: { id: unknown; title: string; path: string }[];
  activeTab: unknown;
}

type Hooked = { __jolt?: { state?: () => RefState } };

interface Fixtures {
  /** Load the target fresh (nothing saved from an earlier test) and wait until it is ready. */
  open: () => Promise<void>;
  /** window.__jolt.state(): a fresh copy each call. */
  state: () => Promise<RefState>;
  /** Uncaught page errors so far. Checked after every test: a spec fails if there are any. */
  pageErrors: string[];
}

const refDir = fileURLToPath(new URL(".", import.meta.url));

export const test = base.extend<Fixtures & RefOptions>({
  target: ["prototype", { option: true }],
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
      if (target === "prototype") await page.addInitScript({ path: `${refDir}proto-shim.js` });
      await page.goto(targetUrl);
      await waitReady(page);
    });
  },

  state: async ({ page }, use) => {
    await use(() => page.evaluate(() => (window as unknown as Hooked).__jolt!.state!()));
  },
});

async function waitReady(page: Page) {
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__jolt?.state === "function");
  // Both targets carry the collapse buttons' test ids once ready (the shim adds them on the prototype).
  await page.getByTestId("collapse-open").waitFor({ state: "attached" });
  await page.getByTestId("collapse-clipboard").waitFor({ state: "attached" });
}

export { expect };
