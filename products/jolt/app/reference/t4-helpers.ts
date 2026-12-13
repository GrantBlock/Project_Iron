// SPDX-License-Identifier: AGPL-3.0-only
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixture";
import type { Target } from "./targets";
import { REF_CONTROL_URL } from "./targets-t4";
import { escapeRe, files, isFolderRow, openFolder, rows, sidebar, stateT3 } from "./t3-helpers";

// Helpers of the T4 reference spec (Lydia). Only roles, accessible names and the test ids of test/T4-CONTRACT.md section 1
// (the prototype gets them from test/T4-proto-shim-additions.js.txt).

/** This PC's name: the section header reads `This PC · <name>` (prototype: grantsboxx, app: pc-1). */
export async function thisPcName(page: Page): Promise<string> {
  const head = sidebar(page).locator('[data-testid="side-section"][data-section="pc"]');
  await expect(head).toContainText(/^This PC · \S+/);
  const m = /^This PC · (.+)$/.exec(((await head.textContent()) ?? "").replace(/\s+/g, " ").trim());
  return m![1]!;
}

/** The header's label button: opens This PC's root. */
export const pcHeaderButton = (page: Page): Locator => page.getByRole("button", { name: /^This PC · / });

/** A row of the sidebar by section and exact folder name. */
export const sideRow = (page: Page, section: "pc" | "devices" | "shared", name: string): Locator =>
  sidebar(page).locator(`[data-testid="side-row"][data-section="${section}"][data-name="${name.replace(/"/g, '\\"')}"]`);

/** The root rows of Other devices (data-path ends with `:/`): one per device. */
export const deviceRoots = (page: Page): Locator => sidebar(page).locator('[data-testid="side-row"][data-section="devices"][data-path$=":/"]');

/** The folder rows of one device (below its root row). */
export const deviceFolders = (page: Page, device: string): Locator =>
  sidebar(page).locator(`[data-testid="side-row"][data-section="devices"][data-path^="${device}:/"]:not([data-path$=":/"])`);

export const toggleOf = (row: Locator): Locator => row.getByTestId("side-toggle");

export const addressPathParts = (page: Page): Promise<string[]> =>
  page.getByTestId("address-path").getByRole("button").evaluateAll((bs) => bs.map((b) => (b.textContent ?? "").trim()));

/** Make the app project's second device (pc-3) offline; the prototype already has an offline device (shop-pc). Idempotent. */
export async function ensureOfflineDevice(target: Target): Promise<void> {
  if (target !== "app") return;
  const res = await fetch(`${REF_CONTROL_URL}/core/online`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceId: "dev-3", online: false }) });
  if (!res.ok) throw new Error(`reference control: ${res.status}`);
}

/** From where the page is: open the first folder row until a folder with a file in it is on screen. Returns the file rows' names. */
export async function descendToFiles(page: Page, maxDepth = 4): Promise<string[]> {
  for (let i = 0; i < maxDepth; i++) {
    const rs = await rows(page);
    const fileNames = rs.filter((r) => !isFolderRow(r)).map((r) => r.name);
    if (fileNames.length > 0) return fileNames;
    const folder = rs.find(isFolderRow);
    if (!folder) break;
    await openFolder(page, folder.name);
  }
  throw new Error("no folder with a file below here");
}

export { escapeRe, files, stateT3 };
