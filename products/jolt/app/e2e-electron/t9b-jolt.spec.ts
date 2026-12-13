// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { coreClient, uniq } from "../e2e/fakes-control";
import { button, cell, enter, row } from "../e2e/t3-helpers";
import { archiveNote, archiveOf, listed, openArchive, openSub } from "../e2e/t9b-helpers";
import { fakePng, manifestFrom, sessionFixture, unzip, zip } from "../../format/test/rawzip";
import { launch } from "./launch";

// T9b acceptance (Lydia, written before the app): a .jolt in Electron with the in-process fakes (`xvfb-run -a pnpm e2e:electron`).
// Contract: test/T9b-CONTRACT.md "Electron". Add photos / Add snip ask the main process for the image files (the native open dialog,
// images only), which JOLT_E2E replaces with `__joltMain.setNextPick(paths)` exactly like Add files (T3 contract section 9); the main
// process reads the picked files and hands their names and bytes to the page, which saves the .jolt through the Agent with ifVersion.

type Main = { fakes: { core: { url: string }; agent: { url: string } }; setNextPick(paths: string[]): void };
const hooked = (page: Page) => page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
const connected = (page: Page) => expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
const coreUrl = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes.core.url);
const setPick = (app: ElectronApplication, paths: string[]) => app.evaluate((_, p) => (globalThis as unknown as { __joltMain: Main }).__joltMain.setNextPick(p), paths);

async function start() {
  const l = await launch({ env: { JOLT_FAKES: "1" } });
  const page = await l.app.firstWindow();
  await hooked(page);
  await connected(page);
  return { ...l, page };
}

test("open a .jolt, add a photo and a snip through the file dialog hook (setNextPick); the bytes on the core hold them", async () => {
  const { app, page, home, close } = await start();
  try {
    const core = coreClient(await coreUrl(app));
    const dir = await core.mkdirp(`/${uniq("T9b-el")}`);
    const path = `${dir}/session.jolt`;
    await core.put(path, sessionFixture());
    await enter(page, dir);
    await expect(cell(row(page, "session.jolt"), "type")).toHaveText("Jolt file");
    await expect(row(page, "session.jolt")).toHaveAttribute("data-format", "jolt");

    await cell(row(page, "session.jolt"), "name").click(); // already in the folder: the row opens like a folder
    await expect.poll(async () => (await archiveOf(page))?.path).toBe(path);
    expect(await archiveOf(page)).toMatchObject({ kind: "app-session", writable: true });
    expect(await listed(page)).toEqual(expect.arrayContaining(["assets", "content"]));
    await openSub(page, dir, "session.jolt", "content");
    expect((await listed(page)).sort()).toEqual(["notes.md", "plan.md"]);
    await page.getByRole("button", { name: "Up one level" }).click();

    mkdirSync(join(home, "pics"), { recursive: true });
    const photo = fakePng("electron-photo");
    const photoPath = join(home, "pics", "harbour.png");
    writeFileSync(photoPath, photo);
    await setPick(app, [photoPath]);
    await button(page, "Add photos").click();
    await expect.poll(async () => (await core.stat(path))?.version, { timeout: 10_000 }).toBe(2);
    let files = unzip(await core.bytes(path));
    expect(Array.from(files.get("assets/harbour.png")!)).toEqual(Array.from(photo));
    let m = manifestFrom(await core.bytes(path));
    expect(m.items.find((i) => i.path === "assets/harbour.png")).toMatchObject({ kind: "photo" });
    expect(m.version).toBe(2);

    const snip = fakePng("electron-snip");
    const snipPath = join(home, "pics", "region.png");
    writeFileSync(snipPath, snip);
    await setPick(app, [snipPath]);
    await button(page, "Add snip").click();
    await expect.poll(async () => (await core.stat(path))?.version, { timeout: 10_000 }).toBe(3);
    files = unzip(await core.bytes(path));
    expect(Array.from(files.get("assets/region.png")!)).toEqual(Array.from(snip));
    m = manifestFrom(await core.bytes(path));
    expect(m.items.find((i) => i.path === "assets/region.png")).toMatchObject({ kind: "snip" });
    expect(Array.from(files.get("assets/harbour.png")!)).toEqual(Array.from(photo)); // the earlier photo is still there

    await openSub(page, dir, "session.jolt", "assets");
    await expect.poll(async () => (await listed(page)).sort()).toEqual(["harbour.png", "region.png", "start.png"]);
  } finally {
    await close();
  }
});

test("a plain .zip in Electron opens read-only: no Add photos, writes disabled", async () => {
  const { app, page, close } = await start();
  try {
    const core = coreClient(await coreUrl(app));
    const dir = await core.mkdirp(`/${uniq("T9b-elz")}`);
    await core.put(`${dir}/plain.zip`, zip([{ path: "docs/a.txt", data: "a\n" }]));
    await openArchive(page, dir, "plain.zip");
    expect(await archiveOf(page)).toEqual({ path: `${dir}/plain.zip`, kind: "generic", writable: false });
    await expect(archiveNote(page)).toContainText(/read-only/i);
    await expect(button(page, "Add photos")).toHaveCount(0);
    await expect(button(page, "Add files")).toBeDisabled();
    expect(await listed(page)).toEqual(["docs"]);
  } finally {
    await close();
  }
});
