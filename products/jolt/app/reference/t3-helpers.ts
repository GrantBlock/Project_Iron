// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixture";

// Helpers of the T3 reference spec (Lydia). They use only what reference/SPECS.md and test/T3-CONTRACT.md list: roles and
// accessible names the prototype already has, plus the test ids the shim adds to the prototype at runtime.

/** The T3 fields of window.__jolt.state() (test/T3-CONTRACT.md section 2), on both targets. */
export interface T3State {
  tabs: { id: unknown; title: string; path: string }[];
  activeTab: number;
  /** `netting://shared/` + the folder path without a leading slash: `netting://shared/` is the root. */
  activePath: string;
  /** The names of the selected rows, in list order. */
  selection: string[];
  view: "list" | "grid";
  frequent: { name: string; path: string; pinned: boolean }[];
  history: { name: string; path: string }[];
}

export const SCHEME = "netting://shared/";

export const stateT3 = (page: Page): Promise<T3State> => page.evaluate(() => (window as unknown as { __jolt: { state(): T3State } }).__jolt.state());

export const files = (page: Page): Locator => page.getByTestId("col-files");
export const sidebar = (page: Page): Locator => page.getByTestId("col-sidebar");
export const sideRows = (page: Page, section: SideSection): Locator => sidebar(page).locator(`[data-testid="side-row"][data-section="${section}"]`);
export type SideSection = "frequent" | "history" | "shared" | "pc" | "devices";

export interface Row {
  name: string;
  modified: string;
  type: string;
  size: string;
  from: string;
  status: string;
}

/** The rows of the list view's table body, in order, as the cells' text (Name, Date modified, Type, Size, From, Status). */
export async function rows(page: Page): Promise<Row[]> {
  return files(page)
    .locator("tbody tr")
    .evaluateAll((trs) =>
      trs.map((tr) => {
        const c = [...tr.querySelectorAll("td")].map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim());
        return { name: c[0] ?? "", modified: c[1] ?? "", type: c[2] ?? "", size: c[3] ?? "", from: c[4] ?? "", status: c[5] ?? "" };
      }),
    );
}

export const isFolderRow = (r: Row): boolean => /^File folder$/i.test(r.type);
export const folderNames = async (page: Page): Promise<string[]> => (await rows(page)).filter(isFolderRow).map((r) => r.name);

/** Click a row of the list view by its exact name (on its Name cell). */
export async function clickRow(page: Page, name: string): Promise<void> {
  await files(page).locator("tbody tr").filter({ has: page.locator("td:first-child", { hasText: new RegExp(`^\\s*${escapeRe(name)}\\s*$`) }) }).locator("td").first().click();
}

export const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Folders opened by clicking, from where the page is. Waits until the address bar shows the new folder. */
export async function openFolder(page: Page, name: string): Promise<void> {
  const before = (await stateT3(page)).activePath;
  await clickRow(page, name);
  await expect.poll(async () => (await stateT3(page)).activePath, { message: `opening ${name}` }).not.toBe(before);
}

export const upOne = (page: Page): Locator => page.getByRole("button", { name: "Up one level" });
export const backBtn = (page: Page): Locator => page.getByRole("button", { name: "Back", exact: true });
export const forwardBtn = (page: Page): Locator => page.getByRole("button", { name: "Forward", exact: true });

/** From the Shared root: go into the first folder that has a folder inside it, and into that. Returns the two paths. */
export async function drillTwice(page: Page): Promise<{ first: string; second: string; firstName: string; secondName: string }> {
  const root = (await stateT3(page)).activePath;
  expect(root).toBe(SCHEME);
  for (const name of await folderNames(page)) {
    await openFolder(page, name);
    const inner = await folderNames(page);
    if (inner.length > 0) {
      const first = (await stateT3(page)).activePath;
      await openFolder(page, inner[0]!);
      return { first, second: (await stateT3(page)).activePath, firstName: name, secondName: inner[0]! };
    }
    await upOne(page).click();
    await expect.poll(async () => (await stateT3(page)).activePath).toBe(root);
  }
  throw new Error("no Shared folder has a folder inside it");
}
