import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Repo-root design files (read only): design/app-icons/Hoard/... */
export const designFile = (...p: string[]) =>
  fileURLToPath(new URL(`../../../../design/app-icons/Hoard/${p.join("/")}`, import.meta.url));
export const appFile = (...p: string[]) => fileURLToPath(new URL(`../${p.join("/")}`, import.meta.url));
export const netFontFile = (name: string) =>
  fileURLToPath(new URL(`../../../netting/desktop/apps/hoard/assets/${name}`, import.meta.url));

/** Every `d` attribute of every <path> in an SVG source string, in order. */
export const pathDs = (svg: string): string[] => [...svg.matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((m) => m[1]);
export const MARK_SVG = readFileSync(designFile("black-on-transparent", "hoard-icon-512.svg"), "utf8");
export const MARK_PATHS = pathDs(MARK_SVG);

import { expect, type Page } from "@playwright/test";

export const TABS = ["home", "jolt", "frag", "ports"] as const;
export type Tab = (typeof TABS)[number];
type Hooked = { __hoard?: { state?: () => Record<string, unknown> } };

/** Open the app at the base path and wait for the hook. */
export async function openApp(page: Page, path = "/hoard/") {
  await page.goto(path);
  await page.waitForFunction(() => typeof (window as unknown as Hooked).__hoard?.state === "function");
}
export const hoardState = (page: Page) => page.evaluate(() => (window as unknown as Hooked).__hoard!.state!());
export const tid = (page: Page, id: string) => page.getByTestId(id);
export async function gotoTab(page: Page, tab: Tab) {
  await tid(page, `tab-${tab}`).click();
  await expect.poll(async () => (await hoardState(page)).tab).toBe(tab);
}
