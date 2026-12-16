// SPDX-License-Identifier: AGPL-3.0-only
import { expect, filterButton, panel, rows, section, stateT6, test } from "../t6-helpers";
import type { Locator, Page } from "@playwright/test";

// T7 reference spec (Lydia, written before the app): Pin and the Pinned section on the prototype first, then on the app. Only what
// the prototype really does: Pinned sits above Recent, pinned rows carry the pin marker (and Recent rows do not), the Pin action on
// a selected row moves the clip into Pinned and its button then reads Unpin, which moves it back. The app's own checks (label,
// every PC, peer clips and Pull, masked clips, offline, the race) are in e2e/t7-pins.spec.ts and e2e/t7-race.spec.ts. Uses the
// test ids of test/T7-CONTRACT.md section 1 that both targets have (the shim adds clip-pin-marker to the prototype:
// test/T7-proto-shim-additions.js.txt). Rows are followed by their data-clip-id, which the app keeps when a clip is pinned.

const marker = (row: Locator): Locator => row.getByTestId("clip-pin-marker");
const count = async (page: Page, which: "pinned" | "recent"): Promise<number> => Number(((await section(page, which).textContent()) ?? "").match(/·\s*(\d+)/)?.[1]);
const recentRows = (page: Page): Locator => rows(page).and(page.locator("[data-section='recent']"));
// v2's This PC also holds a blocked stub (Delete only): the clip to pin is the first clean one
const cleanRecentRows = (page: Page): Locator => recentRows(page).and(page.locator("[data-status='clean']"));
const pinnedRows = (page: Page): Locator => rows(page).and(page.locator("[data-section='pinned']"));
const rowById = (page: Page, id: string): Locator => panel(page).locator(`[data-testid="clip-row"][data-clip-id="${id}"]`);

async function select(page: Page, id: string): Promise<Locator> {
  const row = rowById(page, id);
  if ((await row.getAttribute("aria-selected")) !== "true") await row.getByTestId("clip-meta").click();
  await expect(row).toHaveAttribute("aria-selected", "true");
  return row;
}

test("Pinned sits above Recent, and every pinned row carries the pin marker while no recent row does", async ({ page, openClips }) => {
  await openClips();
  expect((await section(page, "pinned").boundingBox())!.y).toBeLessThan((await section(page, "recent").boundingBox())!.y);
  const pinned = pinnedRows(page);
  const recent = recentRows(page);
  expect(await pinned.count()).toBeGreaterThan(0);
  expect(await recent.count()).toBeGreaterThan(0);
  for (const r of await pinned.all()) await expect(marker(r)).toBeVisible();
  for (const r of await recent.all()) await expect(marker(r)).toHaveCount(0);
});

test("Pin on a selected recent clip moves it into Pinned with the marker; its button then reads Unpin", async ({ page, openClips }) => {
  await openClips();
  const pinnedBefore = await count(page, "pinned");
  const recentBefore = await count(page, "recent");
  const id = (await cleanRecentRows(page).first().getAttribute("data-clip-id"))!;
  const row = await select(page, id);
  await expect(row.getByRole("button", { name: "Pin", exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Pin", exact: true }).click();

  await expect(rowById(page, id)).toHaveAttribute("data-section", "pinned");
  await expect(marker(rowById(page, id))).toBeVisible();
  expect(await count(page, "pinned")).toBe(pinnedBefore + 1);
  expect(await count(page, "recent")).toBe(recentBefore - 1);
  await expect(section(page, "pinned")).toHaveText(new RegExp(`^Pinned(?: · on Netting)? · ${pinnedBefore + 1}$`));
  expect((await stateT6(page)).clips.count).toBe(pinnedBefore + recentBefore);
  // it is shown once, and its place is under the Pinned header and above Recent's
  await expect(rowById(page, id)).toHaveCount(1);
  const y = (await rowById(page, id).boundingBox())!.y;
  expect(y).toBeLessThan((await section(page, "recent").boundingBox())!.y);
  expect(y).toBeGreaterThan((await section(page, "pinned").boundingBox())!.y);

  const again = await select(page, id);
  await expect(again.getByRole("button", { name: "Unpin", exact: true })).toBeVisible();
  await expect(again.getByRole("button", { name: "Pin", exact: true })).toHaveCount(0);
});

test("Unpin on a pinned clip sends it back to Recent and removes the marker", async ({ page, openClips }) => {
  await openClips();
  const id = (await cleanRecentRows(page).first().getAttribute("data-clip-id"))!;
  await (await select(page, id)).getByRole("button", { name: "Pin", exact: true }).click();
  await expect(rowById(page, id)).toHaveAttribute("data-section", "pinned");
  const pinnedBefore = await count(page, "pinned");
  const recentBefore = await count(page, "recent");
  const row = await select(page, id);
  await row.getByRole("button", { name: "Unpin", exact: true }).click();
  await expect(rowById(page, id)).toHaveAttribute("data-section", "recent");
  await expect(marker(rowById(page, id))).toHaveCount(0);
  expect(await count(page, "pinned")).toBe(pinnedBefore - 1);
  expect(await count(page, "recent")).toBe(recentBefore + 1);
  const back = await select(page, id);
  await expect(back.getByRole("button", { name: "Pin", exact: true })).toBeVisible();
});

test("a pinned clip stays pinned when the type filter hides and shows it again, and the filters keep Pinned above Recent", async ({ page, openClips }) => {
  await openClips();
  const id = (await cleanRecentRows(page).first().getAttribute("data-clip-id"))!;
  const row = await select(page, id);
  await row.getByRole("button", { name: "Pin", exact: true }).click();
  await expect(rowById(page, id)).toHaveAttribute("data-section", "pinned");
  await filterButton(page, "Images").click();
  await filterButton(page, "All").click();
  await expect(rowById(page, id)).toHaveAttribute("data-section", "pinned");
  await expect(marker(rowById(page, id))).toBeVisible();
  expect((await section(page, "pinned").boundingBox())!.y).toBeLessThan((await section(page, "recent").boundingBox())!.y);
});
