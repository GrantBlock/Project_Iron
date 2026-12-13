// SPDX-License-Identifier: AGPL-3.0-only
import { expect, type Locator, type Page } from "@playwright/test";
import { CORE_URL, core, type CoreItem } from "./fakes-control";
import { SCHEME, cell, enter, files, row, stateOf } from "./t3-helpers";
import { unzip, manifestFrom } from "../../format/test/rawzip";

// T9b (Lydia): helpers for the .jolt specs (browser and Electron). Contract: test/T9b-CONTRACT.md. Fixtures are written by the tests'
// own zip writer (../../format/test/rawzip.ts, no fflate, no package code) and read back the same way, so the checks are independent
// of the code under test.

export { unzip, manifestFrom };

export interface ArchiveState {
  /** The Shared path of the .jolt or .zip being browsed (`/dir/name.jolt`), or null outside one. */
  path: string;
  kind: "generic" | "app-session";
  writable: boolean;
}

export const archiveOf = async (page: Page): Promise<ArchiveState | null> =>
  ((await stateOf(page)) as unknown as { archive?: ArchiveState | null }).archive ?? null;

/** The address-bar path as the Shared path of the folder in front, with the scheme: `netting://shared/<dir>/<name>[/<sub>]`. */
export const at = (dir: string, ...rest: string[]): string => `${SCHEME}${[dir.slice(1), ...rest].join("/")}`;

/** From the Shared root: go to `dir`, then open the archive row `name` with a click (it opens like a folder). */
export async function openArchive(page: Page, dir: string, name: string): Promise<void> {
  await enter(page, dir);
  await cell(row(page, name), "name").click();
  await expect.poll(async () => (await stateOf(page)).activePath).toBe(at(dir, name));
}

/** Inside an archive: click the folder row `sub` and wait for the address to follow. */
export async function openSub(page: Page, dir: string, name: string, sub: string): Promise<void> {
  await cell(row(page, sub), "name").click();
  await expect.poll(async () => (await stateOf(page)).activePath).toBe(at(dir, name, sub));
}

/** The names in the list in front. */
export const listed = (page: Page): Promise<string[]> =>
  files(page).locator("tbody tr").evaluateAll((trs) => trs.map((tr) => (tr.querySelector("td")?.textContent ?? "").replace(/\s+/g, " ").trim()));

/** Click the address-bar segment named `segment` (a folder above the archive, e.g. the test folder) and wait for it. */
export async function goTo(page: Page, segment: string, expectedPath: string): Promise<void> {
  await page.getByTestId("address-path").getByRole("button", { name: segment, exact: true }).click();
  await expect.poll(async () => (await stateOf(page)).activePath).toBe(expectedPath);
}

export const archiveNote = (page: Page): Locator => page.getByTestId("archive-note");

/** Items of a Shared folder as the fake core lists them (format and mime are what the tests read). */
export async function listItems(dir: string): Promise<(CoreItem & { format?: string; mime?: string })[]> {
  const res = await fetch(`${CORE_URL}/v1/fs/list?path=${encodeURIComponent(dir)}`);
  if (!res.ok) throw new Error(`core list ${dir}: ${res.status}`);
  return ((await res.json()) as { items: (CoreItem & { format?: string; mime?: string })[] }).items;
}

/** The files of a .jolt on the fake core (manifest.json left out) and its manifest. */
export async function readCoreJolt(path: string) {
  const bytes = await core.bytes(path);
  const all = unzip(bytes);
  const manifest = manifestFrom(bytes);
  all.delete("manifest.json");
  return { bytes, files: all, names: [...all.keys()].sort(), manifest };
}
