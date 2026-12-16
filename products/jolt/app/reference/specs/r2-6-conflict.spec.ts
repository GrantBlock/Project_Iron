// SPDX-License-Identifier: AGPL-3.0-only
import { expect, fileName, test } from "../r26-helpers";

// R2-6 reference spec (Lydia): the conflict window of the plain file, on the prototype (`#conflict`) and on the app. Test ids, wording
// and order: test/R2-6-CONTRACT.md. Runs on both projects; the .jolt window is covered by e2e/r2-6-conflict.spec.ts.

test("title, line and note are the v2 wording", async ({ page, target, openConflict }) => {
  await openConflict();
  const win = page.getByRole("dialog");
  await expect(win.getByTestId("conflict-title")).toHaveText(`${fileName(target)} changed on two PCs`);
  await expect(win.getByTestId("conflict-line")).toHaveText("Both versions were saved since this PC last synced. Choose how to keep them.");
  await expect(win.getByTestId("conflict-note")).toHaveText("Overwrite sends the other version to Trash.");
});

test("two version columns headed by PC and time, This PC first", async ({ page, openConflict }) => {
  await openConflict();
  const win = page.getByRole("dialog");
  const mine = win.getByTestId("conflict-mine");
  const theirs = win.getByTestId("conflict-theirs");
  const [m, t] = [await mine.boundingBox(), await theirs.boundingBox()];
  expect(m && t && m.x < t.x).toBe(true);
  const mh = (await mine.locator('[data-field="head"]').innerText()).replace(/\s+/g, " ").trim();
  const th = (await theirs.locator('[data-field="head"]').innerText()).replace(/\s+/g, " ").trim();
  expect(mh).toMatch(/^This PC · \S.* · \S/); // This PC · <pc> · <time>
  expect(th).toMatch(/^(?!This PC)\S.* · \S/); // <pc> · <time>
  expect(th).not.toBe(mh);
});

test("buttons: Save as a copy, Merge, Overwrite in that order; Overwrite is the primary one", async ({ page, openConflict }) => {
  await openConflict();
  const win = page.getByRole("dialog");
  const names = await win.getByRole("button").evaluateAll((bs) => bs.map((b) => (b.textContent ?? "").replace(/\s+/g, " ").trim()));
  // the prototype's plain window has no Cancel; the app keeps one (first). Neither may have Update.
  expect(names.filter((n) => n !== "Cancel" && n !== "Plain file" && n !== ".jolt session")).toEqual(["Save as a copy", "Merge", "Overwrite"]);
  await expect(win.getByRole("button", { name: "Update", exact: true })).toHaveCount(0);
  await expect(win.getByRole("button", { name: "Overwrite", exact: true })).toHaveClass(/primary/);
  for (const n of ["Save as a copy", "Merge"]) await expect(win.getByRole("button", { name: n, exact: true })).not.toHaveClass(/primary/);
});
