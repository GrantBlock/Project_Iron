// SPDX-License-Identifier: AGPL-3.0-only
import { expect, type Locator, type Page } from "@playwright/test";
import { APP_PATH, core, uniq } from "./fakes-control";

// T3 (Lydia): helpers shared by the browser e2e specs of the shared explorer (t3-shared, t3-live, t3-conflict). They use the roles,
// accessible names and test ids of test/T3-CONTRACT.md and the fake core (e2e/fakes-control.ts) to arrange and check Shared.

export const SCHEME = "netting://shared/";

export interface T3State {
  activePath: string;
  selection: string[];
  view: "list" | "grid";
  frequent: { name: string; path: string; pinned: boolean }[];
  history: { name: string; path: string }[];
  tabs: { id: unknown; title: string; path: string; back?: string[]; forward?: string[] }[];
  activeTab: number;
  netting: string;
}

export const stateOf = (page: Page): Promise<T3State> => page.evaluate(() => (window as unknown as { __jolt: { state(): T3State } }).__jolt.state());

/** Load the app on the fake Agent and wait until it is connected. */
export async function openApp(page: Page, extraQuery = ""): Promise<void> {
  await page.goto(extraQuery ? `${APP_PATH}${extraQuery}` : APP_PATH);
  await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
}

/** A new, uniquely named Shared folder under the root, e.g. /T3-up-k3j2. */
export async function testDir(prefix: string): Promise<string> {
  return core.mkdirp(`/${uniq(`T3-${prefix}`)}`);
}

export const files = (page: Page): Locator => page.getByTestId("col-files");

/** A row of the list view (body rows only) whose Name cell is exactly `name`. */
export function row(page: Page, name: string): Locator {
  return files(page)
    .locator("tbody tr")
    .filter({ has: page.locator("td:first-child").filter({ hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`) }) });
}

export const cell = (r: Locator, column: "name" | "modified" | "type" | "size" | "from" | "status"): Locator =>
  r.locator("td").nth(["name", "modified", "type", "size", "from", "status"].indexOf(column));

export const names = (page: Page): Promise<string[]> =>
  files(page).locator("tbody tr").evaluateAll((trs) => trs.map((tr) => (tr.querySelector("td")?.textContent ?? "").replace(/\s+/g, " ").trim()));

export async function selectRow(page: Page, name: string): Promise<void> {
  // A plain click opens a folder, so Ctrl-click (it selects without opening); nothing to do when it is selected already.
  if ((await row(page, name).getAttribute("aria-selected")) !== "true") await cell(row(page, name), "name").click({ modifiers: ["Control"] });
  await expect(row(page, name)).toHaveAttribute("aria-selected", "true");
}

/** Open a Shared folder by clicking down from the root: `/a/b` clicks a, then b. Starts from the root of the tab in front. */
export async function enter(page: Page, path: string): Promise<void> {
  await expect.poll(async () => (await stateOf(page)).activePath).toBe(SCHEME);
  let acc = "";
  for (const part of path.split("/").filter(Boolean)) {
    acc += `/${part}`;
    await cell(row(page, part), "name").click();
    await expect.poll(async () => (await stateOf(page)).activePath).toBe(`${SCHEME}${acc.slice(1)}`);
  }
}

export const toolbar = (page: Page): Locator => files(page).getByRole("toolbar", { name: "File commands" });
export const button = (page: Page, name: string | RegExp): Locator => toolbar(page).getByRole("button", { name });

/** Open the ••• menu ("See more") and click an item of it. */
export async function moreItem(page: Page, name: string | RegExp): Promise<void> {
  await button(page, "See more").click();
  await page.getByRole("menuitem", { name }).click();
}

/** Type a name into the name box the app shows after New ▾ > Folder or Rename and press Enter. */
export async function nameBox(page: Page, value: string): Promise<void> {
  const box = page.getByRole("textbox", { name: "Name", exact: true });
  await expect(box).toBeVisible();
  await box.fill(value);
  await box.press("Enter");
}

export const dialog = (page: Page, name: string | RegExp): Locator => page.getByRole("dialog", { name });
