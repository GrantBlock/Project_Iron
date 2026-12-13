// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { core } from "./fakes-control";
import { button, cell, enter, nameBox, names, openApp, row, selectRow, testDir } from "./t3-helpers";

// T3 acceptance (Lydia, written before the app): live updates (success criterion 1, "a change made on one PC shows on the others
// within 5 s"). Two Jolt instances = two browser contexts (two pages, no shared storage) on the same fake core and Agent. The app
// follows the core's SSE `fs.changed` through the Agent's `item.changed` events and refreshes the folder it shows. Contract:
// test/T3-CONTRACT.md section 6.

test.use({ viewport: { width: 1440, height: 900 } });

async function twoInstances(browser: import("@playwright/test").Browser, dir: string): Promise<{ a: Page; b: Page; close: () => Promise<void> }> {
  const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  for (const p of [a, b]) {
    await openApp(p);
    await enter(p, dir);
  }
  return { a, b, close: async () => void (await Promise.all([ctxA.close(), ctxB.close()])) };
}

test("a folder made on one instance shows on the other within 5 s, and so does its rename", async ({ browser }) => {
  const dir = await testDir("live");
  const { a, b, close } = await twoInstances(browser, dir);
  try {
    await button(a, /^New/).click();
    await a.getByRole("menuitem", { name: "Folder" }).click();
    await nameBox(a, "from-a");
    await expect(row(a, "from-a")).toBeVisible();
    await expect(row(b, "from-a")).toBeVisible({ timeout: 5000 });
    expect(await core.stat(`${dir}/from-a`)).not.toBeNull();

    await selectRow(a, "from-a");
    await button(a, "Rename").click();
    await nameBox(a, "renamed-by-a");
    await expect(row(b, "renamed-by-a")).toBeVisible({ timeout: 5000 });
    await expect(row(b, "from-a")).toHaveCount(0, { timeout: 5000 });

    // and the other way round
    await button(b, /^New/).click();
    await b.getByRole("menuitem", { name: "Folder" }).click();
    await nameBox(b, "from-b");
    await expect(row(a, "from-b")).toBeVisible({ timeout: 5000 });
  } finally {
    await close();
  }
});

test("a file written or removed behind the app's back (another PC) shows within 5 s", async ({ browser }) => {
  const dir = await testDir("live2");
  const { a, b, close } = await twoInstances(browser, dir);
  try {
    await core.put(`${dir}/arrived.txt`, "from another PC\n");
    for (const p of [a, b]) await expect(row(p, "arrived.txt")).toBeVisible({ timeout: 5000 });
    await expect(cell(row(a, "arrived.txt"), "from")).toHaveText(/^pc-\d · \S/);

    await core.move(`${dir}/arrived.txt`, `${dir}/moved-away.txt`);
    for (const p of [a, b]) {
      await expect(row(p, "moved-away.txt")).toBeVisible({ timeout: 5000 });
      await expect(row(p, "arrived.txt")).toHaveCount(0, { timeout: 5000 });
    }

    await core.trash(`${dir}/moved-away.txt`);
    for (const p of [a, b]) await expect(row(p, "moved-away.txt")).toHaveCount(0, { timeout: 5000 });
    expect(await names(a)).toEqual(await names(b));
  } finally {
    await close();
  }
});

test("a change in a folder the other instance is not looking at does not move it", async ({ browser }) => {
  const dir = await testDir("live3");
  await core.mkdirp(`${dir}/other`);
  const { a, b, close } = await twoInstances(browser, dir);
  try {
    await cell(row(b, "other"), "name").click(); // b looks inside `other`
    await expect.poll(() => b.evaluate(() => (window as unknown as { __jolt: { state(): { activePath: string } } }).__jolt.state().activePath)).toMatch(/\/other$/);
    await core.put(`${dir}/only-in-parent.txt`, "x");
    await expect(row(a, "only-in-parent.txt")).toBeVisible({ timeout: 5000 });
    await expect(row(b, "only-in-parent.txt")).toHaveCount(0);
    await core.put(`${dir}/other/inner.txt`, "y");
    await expect(row(b, "inner.txt")).toBeVisible({ timeout: 5000 });
  } finally {
    await close();
  }
});
