// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { coreClient, uniq } from "../e2e/fakes-control";
import { button, cell, dialog, enter, files, names, row, selectRow, stateOf, SCHEME } from "../e2e/t3-helpers";
import { launch } from "./launch";

// T3 acceptance (Lydia, written before the app): the shared explorer in Electron with the in-process fakes
// (`xvfb-run -a pnpm e2e:electron`). Contract: test/T3-CONTRACT.md sections 9 and 10.
//
//   JOLT_FAKES=1            the main process starts the fake core and Agent (T2); __joltMain.fakes.{core,agent}.url are their addresses.
//   JOLT_AGENT_URL=<url>    unpackaged only (like JOLT_FAKES): the Agent client of this app talks to that Agent instead of the default
//                           (or of its own fakes: with JOLT_AGENT_URL set the app starts no fakes). This is how a SECOND Jolt
//                           instance joins the first one's fakes: launch instance 1 with JOLT_FAKES=1, read its
//                           `__joltMain.fakes.agent.url`, launch instance 2 with `JOLT_AGENT_URL` set to it.
//   window.jolt.files       the bridge to the main process for files on disk:
//                             upload({ paths: string[], folder: string }): Promise<{ uploaded: string[]; failed: { path: string; error: string }[] }>
//                             (reads each file from disk in the main process, PUTs it to the Shared `folder` through the Agent; `uploaded` are
//                             the Shared paths written)
//   Add files in Electron  asks the main process for the files (`dialog.showOpenDialog` there) and then does the same as `upload`.
//   __joltMain.setNextPick(paths: string[])   JOLT_E2E only: the next Add files uses these paths instead of showing the native dialog.
//   __joltMain.resolveConflict(request)       the main-process export of `resolveConflict` (section 8).

type Main = {
  fakes: { core: { url: string }; agent: { url: string } };
  setNextPick(paths: string[]): void;
  resolveConflict(req: unknown): Promise<string>;
};
const hooked = (page: Page) => page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
const connected = (page: Page) => expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
const urls = (app: ElectronApplication) => app.evaluate(() => {
  const f = (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes;
  return { core: f.core.url, agent: f.agent.url };
});

async function start(extraEnv: Record<string, string> = { JOLT_FAKES: "1" }, home?: string) {
  const l = await launch({ env: extraEnv, home });
  const page = await l.app.firstWindow();
  await hooked(page);
  await connected(page);
  return { ...l, page };
}

test("browse into a Shared folder, upload files from disk through the bridge and with Add files", async () => {
  const { app, page, home, close } = await start();
  try {
    const core = coreClient((await urls(app)).core);
    const dir = await core.mkdirp(`/${uniq("T3-el")}`);
    await core.put(`${dir}/already-there.txt`, "hello\n");
    // the shared list in Electron: the root, then into the folder
    await expect(files(page).getByRole("columnheader")).toHaveText([/Name/, /Date modified/, /Type/, /Size/, /From/, /Status/]);
    await enter(page, dir);
    await expect(row(page, "already-there.txt")).toBeVisible();
    await expect(cell(row(page, "already-there.txt"), "from")).toHaveText(/^pc-\d · \S/);

    mkdirSync(join(home, "to-upload"), { recursive: true });
    const setPick = (paths: string[]) => app.evaluate((_, p) => (globalThis as unknown as { __joltMain: Main }).__joltMain.setNextPick(p), paths);

    // the button: Add files with the native dialog replaced by the test's pick
    const picked = join(home, "to-upload", "picked.md");
    writeFileSync(picked, "# picked\n");
    await setPick([picked]);
    await button(page, "Add files").click();
    await expect(row(page, "picked.md")).toBeVisible({ timeout: 5000 });
    expect(await core.text(`${dir}/picked.md`)).toBe("# picked\n");

    // the bridge: only paths the user picked (here: set with setNextPick) may be uploaded
    const onDisk = join(home, "to-upload", "from-disk.txt");
    writeFileSync(onDisk, "bytes from the disk\n");
    await setPick([onDisk]);
    const result = await page.evaluate(
      ([p, folder]) => (window as unknown as { jolt: { files: { upload(a: { paths: string[]; folder: string }): Promise<{ uploaded: string[]; failed: unknown[] }> } } }).jolt.files.upload({ paths: [p!], folder: folder! }),
      [onDisk, dir],
    );
    expect(result).toEqual({ uploaded: [`${dir}/from-disk.txt`], failed: [] });
    expect(await core.text(`${dir}/from-disk.txt`)).toBe("bytes from the disk\n");
    await expect(row(page, "from-disk.txt")).toBeVisible({ timeout: 5000 }); // the open folder refreshes
    await expect(cell(row(page, "from-disk.txt"), "from")).toHaveText("pc-1 · Jolt");
    expect((await stateOf(page)).activePath).toBe(`${SCHEME}${dir.slice(1)}`);
  } finally {
    await close();
  }
});

test("pins and history are kept across a restart (they live in the user-data folder)", async () => {
  const first = await start();
  const { page } = first;
  try {
    await enter(page, "/Projects");
    await cell(row(page, "Jolt"), "name").click();
    await expect.poll(async () => (await stateOf(page)).activePath).toBe(`${SCHEME}Projects/Jolt`);
    const treeRow = page.getByTestId("col-sidebar").locator('[data-testid="side-row"][data-section="shared"][data-name="Projects"]');
    await treeRow.hover();
    await treeRow.getByRole("button", { name: "Pin to Frequent" }).click();
    await expect.poll(async () => (await stateOf(page)).frequent.map((f) => [f.name, f.pinned])).toContainEqual(["Projects", true]);
    expect((await stateOf(page)).history.map((h) => h.name).slice(0, 2)).toEqual(["Jolt", "Projects"]);
    await page.waitForTimeout(1500); // the app writes its memory within 1 s of a change
  } catch (e) {
    await first.close();
    throw e;
  }
  await first.close({ keep: true });

  const second = await start({ JOLT_FAKES: "1" }, first.home);
  try {
    const s = await stateOf(second.page);
    expect(s.frequent.find((f) => f.name === "Projects")).toEqual({ name: "Projects", path: `${SCHEME}Projects`, pinned: true });
    expect(s.history.map((h) => h.name).slice(0, 2)).toEqual(["Jolt", "Projects"]);
    await second.page.getByRole("button", { name: "Expand History" }).click();
    const rowsInHistory = second.page.getByTestId("col-sidebar").locator('[data-testid="side-row"][data-section="history"]');
    await expect(rowsInHistory.first()).toHaveAttribute("data-name", "Jolt");
    // the folder tabs are not remembered (A): a new start is one tab on the Shared root
    expect(s.tabs).toHaveLength(1);
    expect(s.activePath).toBe(SCHEME);
  } finally {
    await second.close();
  }
});

test("a second Jolt instance on the same fakes: a change made in one shows in the other within 5 s", async () => {
  const one = await start();
  let two: Awaited<ReturnType<typeof start>> | undefined;
  try {
    const u = await urls(one.app);
    const core = coreClient(u.core);
    const dir = await core.mkdirp(`/${uniq("T3-two")}`);
    two = await start({ JOLT_AGENT_URL: u.agent });
    // the second instance has no fakes of its own
    expect(await two.app.evaluate(() => typeof (globalThis as unknown as { __joltMain: { fakes?: unknown } }).__joltMain.fakes)).toBe("undefined");
    for (const p of [one.page, two.page]) await enter(p, dir);

    await button(two.page, /^New/).click();
    await two.page.getByRole("menuitem", { name: "Folder" }).click();
    const box = two.page.getByRole("textbox", { name: "Name", exact: true });
    await box.fill("made-in-two");
    await box.press("Enter");
    await expect(row(one.page, "made-in-two")).toBeVisible({ timeout: 5000 });

    await selectRow(one.page, "made-in-two");
    await button(one.page, "Rename").click();
    const box1 = one.page.getByRole("textbox", { name: "Name", exact: true });
    await box1.fill("renamed-in-one");
    await box1.press("Enter");
    await expect(row(two.page, "renamed-in-one")).toBeVisible({ timeout: 5000 });
    await expect(row(two.page, "made-in-two")).toHaveCount(0, { timeout: 5000 });
    expect(await names(one.page)).toEqual(await names(two.page));
  } finally {
    await two?.close();
    await one.close();
  }
});

test.describe("resolveConflict (the main-process export the Agent calls later)", () => {
  async function setup() {
    const l = await start();
    const core = coreClient((await urls(l.app)).core);
    const dir = await core.mkdirp(`/${uniq("T3-rc")}`);
    const path = `${dir}/note.md`;
    await core.put(path, "base\n"); // v1
    const theirsItem = await core.put(path, "theirs v2\n", 1); // v2, made by another PC
    await enter(l.page, dir);
    const mineText = "mine v1+\n";
    const req = {
      path,
      baseRev: 1,
      mine: {
        name: "note.md",
        size: Buffer.byteLength(mineText),
        modifiedAt: "2026-12-13T08:00:00.000Z",
        sourceDevice: "pc-1",
        sourceApp: "jolt",
        contentBase64: Buffer.from(mineText).toString("base64"),
      },
      theirs: { name: "note.md", size: theirsItem.size, modifiedAt: theirsItem.modifiedAt, sourceDevice: "pc-2", sourceApp: "claude-code" },
    };
    // start it without waiting: it resolves when the user has chosen in the window
    await l.app.evaluate((_, r) => {
      (globalThis as unknown as { __t3: Promise<string> }).__t3 = (globalThis as unknown as { __joltMain: Main }).__joltMain.resolveConflict(r);
    }, req);
    const win = dialog(l.page, "Conflict");
    await expect(win).toBeVisible();
    const result = () => l.app.evaluate(() => (globalThis as unknown as { __t3: Promise<string> }).__t3);
    return { ...l, core, dir, path, win, req, result, mineText };
  }

  test("the window shows what the caller passed; Save as a copy returns 'copy' and writes name (pc-1).ext", async () => {
    const t = await setup();
    try {
      await expect(t.win.locator('[data-testid="conflict-mine"] [data-field="from"]')).toHaveText("pc-1 · Jolt");
      await expect(t.win.locator('[data-testid="conflict-theirs"] [data-field="from"]')).toHaveText("pc-2 · Claude Code");
      await expect(t.win.locator('[data-testid="conflict-mine"] [data-field="size"]')).toHaveAttribute("data-bytes", String(t.req.mine.size));
      await expect(t.win.locator('[data-testid="conflict-theirs"] [data-field="size"]')).toHaveAttribute("data-bytes", String(t.req.theirs.size));
      await t.win.getByRole("button", { name: "Save as a copy", exact: true }).click();
      expect(await t.result()).toBe("copy");
      await expect(t.win).toHaveCount(0);
      expect(await t.core.text(`${t.dir}/note (pc-1).md`)).toBe(t.mineText);
      expect(await t.core.text(t.path)).toBe("theirs v2\n");
    } finally {
      await t.close();
    }
  });

  test("Overwrite returns 'overwrite' and Cancel returns 'cancel'", async () => {
    const t = await setup();
    try {
      await t.win.getByRole("button", { name: "Cancel", exact: true }).click();
      expect(await t.result()).toBe("cancel");
      expect(await t.core.text(t.path)).toBe("theirs v2\n");
      await expect(t.win).toHaveCount(0);
    } finally {
      await t.close();
    }
    // a second call, answered with Overwrite
    const u = await setup();
    try {
      await u.win.getByRole("button", { name: "Overwrite", exact: true }).click();
      expect(await u.result()).toBe("overwrite");
      expect(await u.core.text(u.path)).toBe(u.mineText);
    } finally {
      await u.close();
    }
  });
});
