// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { coreClient, uniq } from "../e2e/fakes-control";
import { cell, files, names, row, selectRow } from "../e2e/t3-helpers";
import {
  FAKE_SECRET,
  clashDialog,
  drag,
  enterPc,
  enterShared,
  keyDialog,
  keyfileLog,
  makePcDir,
  moveDialog,
  settle,
  sideRow,
  stateT4,
  toolbarButton,
  toolbarTransfer,
} from "../e2e/t4-helpers";
import { launch } from "./launch";

// T4 acceptance (Lydia, written before the app): This PC in Electron with the in-process fakes (`xvfb-run -a pnpm e2e:electron`,
// JOLT_FAKES=1). Contract: test/T4-CONTRACT.md. Real HTML5 drag works in Electron under Playwright (Lydia checked it on a stand-in
// page: dragStart/drop with Shift), so the drags below are real; each flow is also done with the toolbar (Copy/Cut, Paste).
//
//   __joltMain.fakes.agent.localRoot   the fake Agent's temp Local root (seeded Documents, Pictures, Desktop)
//   __joltMain.fakes.core              the fake core controller (stop(), start(), setOnline())
//   __joltMain.keyfileLog()            JOLT_E2E only: a copy of the main process's key-file log, the same entries as the page's
//                                      `state().keyfileLog`: { at, pattern, action }[] (never a name, a path or content)

type Main = {
  fakes: { core: { url: string; stop(): Promise<void>; start(): Promise<void> }; agent: { url: string; localRoot: string } };
  keyfileLog(): { at: string; pattern: string; action: string }[];
};
const hooked = (page: Page) => page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
const connected = (page: Page) => expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
const info = (app: ElectronApplication) =>
  app.evaluate(() => {
    const f = (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes;
    return { core: f.core.url, agent: f.agent.url, root: f.agent.localRoot };
  });

async function start() {
  const l = await launch({ env: { JOLT_FAKES: "1" } });
  const page = await l.app.firstWindow();
  await hooked(page);
  await connected(page);
  const i = await info(l.app);
  const core = coreClient(i.core);
  const sharedPath = await core.mkdirp(`/${uniq("T4-el")}`);
  const pc = makePcDir(i.root, "el");
  return { ...l, page, core, sharedPath, shared: sharedPath.slice(1), pc, root: i.root };
}

test("This PC lists the fake Local root's folders and files, with <pc>:/… and the suffix this PC; protected folders are never listed", async () => {
  const { page, root, pc, close } = await start();
  try {
    // protected folders seeded in the fake's root, obviously fake content
    mkdirSync(join(root, ".ssh"), { recursive: true });
    writeFileSync(join(root, ".ssh", "id_rsa"), FAKE_SECRET);
    mkdirSync(join(root, "AppData", "Roaming", "Microsoft", "Credentials"), { recursive: true });
    writeFileSync(join(root, "AppData", "Roaming", "Microsoft", "Credentials", "cred.bin"), FAKE_SECRET);
    await page.reload();
    await hooked(page);
    await connected(page);
    await expect(page.getByTestId("sidebar-pc")).toContainText("This PC · pc-1");
    for (const n of ["Documents", "Pictures", "Desktop"]) await expect(sideRow(page, "pc", n)).toBeVisible();
    await expect(sideRow(page, "pc", ".ssh")).toHaveCount(0);
    await sideRow(page, "pc", "Documents").click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-1:/Documents");
    await expect(row(page, "scratch-notes.md")).toBeVisible();
    await expect(cell(row(page, "scratch-notes.md"), "status")).toHaveText("Local · this PC");
    await expect(page.getByTestId("location-suffix")).toContainText("this PC");
    await page.getByRole("button", { name: /^This PC · / }).click();
    await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-1:/");
    expect(await names(page)).not.toContain(".ssh");
    expect(await names(page)).toEqual(expect.arrayContaining(["Documents", "Pictures", "Desktop", pc.name]));
    await enterPc(page, "AppData", "Roaming/Microsoft");
    expect(await names(page)).not.toContain("Credentials");
    expect(await page.locator("body").innerText()).not.toContain("KEYFILE-CONTENT-MARKER");
    expect(existsSync(join(root, ".ssh", "id_rsa"))).toBe(true);
  } finally {
    await close();
  }
});

test("copy across both ways by drag, and by Copy/Paste; a Shift+drag move asks first; a name clash asks", async () => {
  const { page, core, sharedPath, shared, pc, close } = await start();
  try {
    pc.write("up.txt", "up by drag\n");
    pc.write("tb-up.txt", "up by toolbar\n");
    pc.write("mv.txt", "moved\n");
    pc.write("clash.txt", "NEW pc\n");
    await core.put(`${sharedPath}/down.txt`, "down by drag\n");
    await core.put(`${sharedPath}/tb-down.txt`, "down by toolbar\n");
    await core.put(`${sharedPath}/clash.txt`, "OLD shared\n");
    await page.reload();
    await hooked(page);
    await connected(page);

    await enterPc(page, pc.name);
    await drag(page, row(page, "up.txt"), sideRow(page, "shared", shared));
    await expect.poll(async () => core.stat(`${sharedPath}/up.txt`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/up.txt`)).toBe("up by drag\n");
    expect(existsSync(join(pc.abs, "up.txt"))).toBe(true);
    await selectRow(page, "tb-up.txt");
    await toolbarTransfer(page, "Copy", () => enterShared(page, shared));
    await expect.poll(async () => core.stat(`${sharedPath}/tb-up.txt`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/tb-up.txt`)).toBe("up by toolbar\n");

    // back down
    await drag(page, row(page, "down.txt"), sideRow(page, "pc", pc.name));
    await expect.poll(() => existsSync(join(pc.abs, "down.txt"))).toBe(true);
    expect(readFileSync(join(pc.abs, "down.txt"), "utf8")).toBe("down by drag\n");
    await selectRow(page, "tb-down.txt");
    await toolbarTransfer(page, "Copy", () => enterPc(page, pc.name));
    await expect.poll(() => existsSync(join(pc.abs, "tb-down.txt"))).toBe(true);
    expect(readFileSync(join(pc.abs, "tb-down.txt"), "utf8")).toBe("down by toolbar\n");

    // Shift+drag moves and asks first
    await drag(page, row(page, "mv.txt"), sideRow(page, "shared", shared), { shift: true });
    await expect(moveDialog(page)).toBeVisible();
    expect(existsSync(join(pc.abs, "mv.txt"))).toBe(true);
    expect(await core.stat(`${sharedPath}/mv.txt`)).toBeNull();
    await moveDialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/mv.txt`).then((i) => i !== null)).toBe(true);
    await expect.poll(() => existsSync(join(pc.abs, "mv.txt"))).toBe(false);

    // name clash: Keep both, then (a second file) Skip
    await drag(page, row(page, "clash.txt"), sideRow(page, "shared", shared));
    await expect(clashDialog(page)).toContainText("clash.txt");
    await clashDialog(page).getByRole("button", { name: "Keep both", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/clash (2).txt`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/clash.txt`)).toBe("OLD shared\n");
    expect(await core.text(`${sharedPath}/clash (2).txt`)).toBe("NEW pc\n");
    await drag(page, row(page, "clash.txt"), sideRow(page, "shared", shared));
    await clashDialog(page).getByRole("button", { name: "Skip", exact: true }).click();
    await settle(page);
    expect(await core.text(`${sharedPath}/clash.txt`)).toBe("OLD shared\n");
    await drag(page, row(page, "clash.txt"), sideRow(page, "shared", shared));
    await clashDialog(page).getByRole("button", { name: "Replace", exact: true }).click();
    await expect.poll(async () => core.text(`${sharedPath}/clash.txt`)).toBe("NEW pc\n");
  } finally {
    await close();
  }
});

test("key-file warning: Copy anyway copies, Cancel copies nothing, the log has the pattern and no name or content (page and main process)", async () => {
  const { app, page, core, sharedPath, shared, pc, close } = await start();
  try {
    pc.write(".env", FAKE_SECRET);
    pc.write("deploy.pem", FAKE_SECRET);
    pc.write("notes.txt", "plain\n");
    await page.reload();
    await hooked(page);
    await connected(page);
    await enterPc(page, pc.name);

    // drag, Cancel
    await drag(page, row(page, ".env"), sideRow(page, "shared", shared));
    await expect(keyDialog(page)).toBeVisible();
    await expect(keyDialog(page)).toContainText(".env");
    expect(await core.names(sharedPath)).toEqual([]);
    await keyDialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
    await settle(page);
    expect(await core.names(sharedPath)).toEqual([]);
    // drag, Copy anyway
    await drag(page, row(page, ".env"), sideRow(page, "shared", shared));
    await keyDialog(page).getByRole("button", { name: "Copy anyway", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/.env`).then((i) => i !== null)).toBe(true);
    expect(await core.text(`${sharedPath}/.env`)).toBe(FAKE_SECRET);
    // toolbar: Copy then Paste warns as well; a plain file does not
    await selectRow(page, "deploy.pem");
    await toolbarTransfer(page, "Copy", () => enterShared(page, shared));
    await expect(keyDialog(page)).toBeVisible();
    await keyDialog(page).getByRole("button", { name: "Copy anyway", exact: true }).click();
    await expect.poll(async () => core.stat(`${sharedPath}/deploy.pem`).then((i) => i !== null)).toBe(true);
    await enterPc(page, pc.name);
    await drag(page, row(page, "notes.txt"), sideRow(page, "shared", shared));
    await expect.poll(async () => core.stat(`${sharedPath}/notes.txt`).then((i) => i !== null)).toBe(true);
    await expect(keyDialog(page)).toHaveCount(0);

    const expected = [
      [".env", "warned"],
      [".env", "cancelled"],
      [".env", "warned"],
      [".env", "copy-anyway"],
      ["*.pem", "warned"],
      ["*.pem", "copy-anyway"],
    ];
    const pageLog = await keyfileLog(page);
    expect(pageLog.map((e) => [e.pattern, e.action])).toEqual(expected);
    const mainLog = await app.evaluate(() => (globalThis as unknown as { __joltMain: Main }).__joltMain.keyfileLog());
    expect(mainLog.map((e) => [e.pattern, e.action])).toEqual(expected);
    for (const log of [pageLog, mainLog]) {
      for (const e of log) expect(Object.keys(e).sort()).toEqual(["action", "at", "pattern"]);
      const json = JSON.stringify(log);
      expect(json).not.toContain("KEYFILE-CONTENT-MARKER");
      expect(json).not.toContain("deploy");
      expect(json).not.toContain(pc.name);
    }
  } finally {
    await close();
  }
});

test("offline: with the core stopped This PC still lists, opens and renames; Shared and Other devices are greyed", async () => {
  const { app, page, core, sharedPath, shared, pc, close } = await start();
  try {
    pc.write("keep.txt", "kept on this pc\n");
    pc.write("old-name.txt", "x\n");
    await core.put(`${sharedPath}/known.txt`, "known\n");
    await page.reload();
    await hooked(page);
    await connected(page);
    await enterShared(page, shared);
    await enterPc(page, pc.name);
    await app.evaluate(() => (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes.core.stop());
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable", { timeout: 8000 });
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "true");
    await expect(page.getByTestId("sidebar-pc")).toHaveAttribute("data-offline", "false");
    expect(await page.getByTestId("sidebar-shared").evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(1);
    await expect(files(page)).toHaveAttribute("data-stale", "false");
    expect((await names(page)).sort()).toEqual(["keep.txt", "old-name.txt"]);
    await selectRow(page, "keep.txt");
    await expect(page.getByTestId("col-open")).toContainText("kept on this pc");
    // UPDATED T4 (Planner: one item for Rename, as T3)
    await cell(row(page, "old-name.txt"), "name").click();
    await toolbarButton(page, "Rename").click();
    await page.getByRole("textbox", { name: "Name", exact: true }).fill("new-name.txt");
    await page.getByRole("textbox", { name: "Name", exact: true }).press("Enter");
    await expect.poll(() => existsSync(join(pc.abs, "new-name.txt"))).toBe(true);
    expect(existsSync(join(pc.abs, "old-name.txt"))).toBe(false);
    // dragging onto greyed Shared is refused with a message
    await drag(page, row(page, "keep.txt"), sideRow(page, "shared", shared));
    await expect(page.getByRole("alert")).toContainText(/offline/i);
    await app.evaluate(() => (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes.core.start());
    await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 8000 });
    await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "false");
    expect(await core.stat(`${sharedPath}/keep.txt`)).toBeNull();
  } finally {
    await close();
  }
});
