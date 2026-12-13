// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { cell, files, row, stateOf, toolbar } from "./t3-helpers";
import { uniq } from "./fakes-control";

// T4 (Lydia): helpers shared by the T4 specs (browser: e2e/t4-*.spec.ts, Electron: e2e-electron/t4-this-pc.spec.ts). Test ids, roles and
// names are those of test/T4-CONTRACT.md section 1; real HTML5 drag is used everywhere (Playwright's dragTo works in Chromium and in
// Electron, checked by Lydia on a stand-in page), Shift held with keyboard.down. The toolbar path (Copy/Cut, Paste) is tested as well.

/** This PC's name in the fakes (the Agent's device, `/v1/status`). */
export const PC = "pc-1";

/** Obviously fake text; never a key shape. The key-file log must never contain it. */
export const FAKE_SECRET = "KEYFILE-CONTENT-MARKER-4f2a synthetic placeholder, not a key\n";

export interface KeyfileLogEntry {
  at: string;
  pattern: string;
  action: "warned" | "copy-anyway" | "cancelled";
}

export type T4State = Awaited<ReturnType<typeof stateOf>> & { keyfileLog: KeyfileLogEntry[] };
export const stateT4 = (page: Page): Promise<T4State> => stateOf(page) as Promise<T4State>;
export const keyfileLog = async (page: Page): Promise<KeyfileLogEntry[]> => (await stateT4(page)).keyfileLog;

/** The Agent's Local root: `GET /v1/local/roots`. */
export async function localRootOf(agentUrl: string): Promise<string> {
  const res = await fetch(`${agentUrl}/v1/local/roots`);
  if (!res.ok) throw new Error(`local roots: ${res.status}`);
  const { roots } = (await res.json()) as { roots: { path: string }[] };
  return roots[0]!.path;
}

/** A new uniquely named folder at the top of This PC (below the Local root), with its On-screen address `pc-1:/<name>`. */
export interface PcDir {
  name: string;
  abs: string;
  /** `pc-1:/<name>` or `pc-1:/<name>/<rel>`. */
  shown(rel?: string): string;
  /** Write a text file (and its folders) below the folder. Returns the absolute path. */
  write(rel: string, text: string): string;
  mkdir(rel: string): string;
}

export function makePcDir(root: string, prefix: string, pc = PC): PcDir {
  const name = uniq(`T4-${prefix}`);
  const abs = join(root, name);
  mkdirSync(abs, { recursive: true });
  return {
    name,
    abs,
    shown: (rel) => `${pc}:/${name}${rel ? `/${rel}` : ""}`,
    write(rel, text) {
      const p = join(abs, ...rel.split("/"));
      mkdirSync(join(p, ".."), { recursive: true });
      writeFileSync(p, text);
      return p;
    },
    mkdir(rel) {
      const p = join(abs, ...rel.split("/"));
      mkdirSync(p, { recursive: true });
      return p;
    },
  };
}

// ---- sidebar ----
export const sidebarOf = (page: Page): Locator => page.getByTestId("col-sidebar");
export const sideRow = (page: Page, section: "pc" | "shared" | "devices", name: string): Locator =>
  sidebarOf(page).locator(`[data-testid="side-row"][data-section="${section}"][data-name="${name.replace(/"/g, '\\"')}"]`);
export const sideRowAt = (page: Page, section: "pc" | "shared" | "devices", path: string): Locator =>
  sidebarOf(page).locator(`[data-testid="side-row"][data-section="${section}"][data-path="${path.replace(/"/g, '\\"')}"]`);

/** Open a top-level This PC folder from the sidebar, then the rest of `rel` ("a/b") by clicking list rows. */
export async function enterPc(page: Page, name: string, rel = ""): Promise<void> {
  await sideRow(page, "pc", name).click();
  let acc = `${PC}:/${name}`;
  await expect.poll(async () => (await stateT4(page)).activePath).toBe(acc);
  for (const part of rel.split("/").filter(Boolean)) {
    await cell(row(page, part), "name").click();
    acc += `/${part}`;
    await expect.poll(async () => (await stateT4(page)).activePath).toBe(acc);
  }
}

/** Open a top-level Shared folder from the sidebar, then the rest of `rel` by clicking list rows. */
export async function enterShared(page: Page, name: string, rel = ""): Promise<void> {
  await sideRow(page, "shared", name).click();
  let acc = `netting://shared/${name}`;
  await expect.poll(async () => (await stateT4(page)).activePath).toBe(acc);
  for (const part of rel.split("/").filter(Boolean)) {
    await cell(row(page, part), "name").click();
    acc += `/${part}`;
    await expect.poll(async () => (await stateT4(page)).activePath).toBe(acc);
  }
}

// ---- drag ----
/** Real HTML5 drag from `source` to `target`, with Shift held when asked. */
export async function drag(page: Page, source: Locator, target: Locator, opts: { shift?: boolean } = {}): Promise<void> {
  if (opts.shift) await page.keyboard.down("Shift");
  try {
    await source.dragTo(target);
  } finally {
    if (opts.shift) await page.keyboard.up("Shift");
  }
}

/** The name cell of a row of the list, the part a user grabs. */
export const grab = (page: Page, name: string): Locator => row(page, name);

/** Ctrl-click select (no open of a folder). */
export async function pick(page: Page, ...names: string[]): Promise<void> {
  for (const name of names) {
    if ((await row(page, name).getAttribute("aria-selected")) !== "true") await cell(row(page, name), "name").click({ modifiers: ["Control"] });
    await expect(row(page, name)).toHaveAttribute("aria-selected", "true");
  }
}

// ---- dialogs (test/T4-CONTRACT.md section 1) ----
export const clashDialog = (page: Page): Locator => page.getByRole("dialog", { name: "File already exists" });
export const moveDialog = (page: Page): Locator => page.getByRole("dialog", { name: /^Move/ });
export const keyDialog = (page: Page): Locator => page.getByRole("dialog", { name: "This looks like a key or secrets file" });
export const alertBox = (page: Page): Locator => page.getByRole("alert");

export const toolbarButton = (page: Page, name: string | RegExp): Locator => toolbar(page).getByRole("button", { name });

/** Copy (or Cut) the selected rows from the toolbar, open another folder and Paste. */
export async function toolbarTransfer(page: Page, how: "Copy" | "Cut", openTarget: () => Promise<void>): Promise<void> {
  await toolbarButton(page, how).click();
  await openTarget();
  await toolbarButton(page, "Paste").click();
}

/** Wait a moment for something that must NOT happen (a transfer after Cancel, a request while offline). */
export const settle = (page: Page): Promise<void> => page.waitForTimeout(700);

export const fileNames = (page: Page): Promise<string[]> =>
  files(page).locator("tbody tr").evaluateAll((trs) => trs.map((tr) => (tr.querySelector("td")?.textContent ?? "").replace(/\s+/g, " ").trim()));
