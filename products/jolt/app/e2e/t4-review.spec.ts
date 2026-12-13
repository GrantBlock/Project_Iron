// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { AGENT_URL, control, core, uniq } from "./fakes-control";
import { button, dialog, enter, moreItem, openApp, row } from "./t3-helpers";
import { FAKE_SECRET, clashDialog, drag, enterPc, keyDialog, keyfileLog, localRootOf, makePcDir, settle, sideRow } from "./t4-helpers";

// T4 review round 1 (Lydia, Farengar's changes 1 and 2): Add files into Shared warns for key files, and Replace in the name clash
// dialog keeps the old version in the Trash of its side and never overwrites a newer change silently. Contract: test/T4-CONTRACT.md
// sections 5 and 6 (updated). Browser build, `pnpm e2e`.

let ROOT = "";
test.beforeAll(async () => {
  ROOT = await localRootOf(AGENT_URL);
});
test.afterEach(async () => {
  await control("core/start");
});
test.use({ viewport: { width: 1440, height: 900 } });

const upload = async (page: Page, ...files: { name: string; text: string }[]) => {
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Add files").click();
  await (await chooser).setFiles(files.map((f) => ({ name: f.name, mimeType: "application/octet-stream", buffer: Buffer.from(f.text) })));
};

test("Add files into Shared warns for a key file: Cancel uploads nothing (the whole batch), Copy anyway uploads; the log has the pattern only", async ({ page }) => {
  const dir = await core.mkdirp(`/${uniq("T4-add")}`);
  await openApp(page);
  await enter(page, dir);
  expect(await keyfileLog(page)).toEqual([]);

  await upload(page, { name: ".env", text: FAKE_SECRET }, { name: "plain.txt", text: "plain\n" });
  await expect(keyDialog(page)).toBeVisible();
  await expect(keyDialog(page)).toContainText(".env");
  await expect(keyDialog(page)).not.toContainText("plain.txt");
  expect(await core.names(dir)).toEqual([]); // asked, not done
  await keyDialog(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await settle(page);
  expect(await core.names(dir)).toEqual([]);

  await upload(page, { name: "deploy.pem", text: FAKE_SECRET }, { name: "plain.txt", text: "plain\n" });
  await keyDialog(page).getByRole("button", { name: "Copy anyway", exact: true }).click();
  await expect.poll(async () => (await core.names(dir)).sort()).toEqual(["deploy.pem", "plain.txt"]);
  expect(await core.text(`${dir}/deploy.pem`)).toBe(FAKE_SECRET);

  // a plain file asks nothing
  await upload(page, { name: "second.txt", text: "two\n" });
  await expect.poll(async () => core.names(dir).then((n) => n.includes("second.txt"))).toBe(true);
  await expect(keyDialog(page)).toHaveCount(0);

  const log = await keyfileLog(page);
  expect(log.map((e) => [e.pattern, e.action])).toEqual([
    [".env", "warned"],
    [".env", "cancelled"],
    ["*.pem", "warned"],
    ["*.pem", "copy-anyway"],
  ]);
  for (const e of log) expect(Object.keys(e).sort()).toEqual(["action", "at", "pattern"]);
  const json = JSON.stringify(log);
  expect(json).not.toContain("KEYFILE-CONTENT-MARKER");
  expect(json).not.toContain("deploy");
  expect(json).not.toContain("plain");
});

test("Replace on This PC puts the old version in the Recycle Bin (the Agent's /v1/local/trash) before the new bytes are in place", async ({ page }) => {
  const OLD = `OLD-${uniq("bytes")}\n`;
  const sharedPath = await core.mkdirp(`/${uniq("T4-rep-pc")}`);
  const pc = makePcDir(ROOT, "rep-pc");
  pc.write("same.txt", OLD);
  await core.put(`${sharedPath}/same.txt`, "NEW from shared\n");
  await openApp(page);
  await enter(page, sharedPath);
  await drag(page, row(page, "same.txt"), sideRow(page, "pc", pc.name));
  await clashDialog(page).getByRole("button", { name: "Replace", exact: true }).click();
  await expect.poll(() => readFileSync(join(pc.abs, "same.txt"), "utf8")).toBe("NEW from shared\n");
  // the fake Agent's Recycle Bin is `<root>/AppData/Local/Netting Agent/Recycle Bin` (test/CONTRACT-TESTS.md): the old bytes are in it
  const bin = join(ROOT, "AppData", "Local", "Netting Agent", "Recycle Bin");
  const inBin = (): boolean => existsSync(bin) && readdirSync(bin).some((f) => statSync(join(bin, f)).isFile() && readFileSync(join(bin, f), "utf8") === OLD);
  await expect.poll(inBin).toBe(true);
  // nothing else of the replace is left lying around in the folder
  expect(readdirSync(pc.abs).sort()).toEqual(["same.txt"]);
});

test("Replace in Shared puts the old version in the core's Trash: it can be restored with its bytes", async ({ page }) => {
  const OLD = `OLD-${uniq("bytes")}\n`;
  const dir = await core.mkdirp(`/${uniq("T4-rep-sh")}`);
  const pc = makePcDir(ROOT, "rep-sh");
  pc.write("same.txt", "NEW from this pc\n");
  await core.put(`${dir}/same.txt`, OLD);
  await openApp(page);
  await enterPc(page, pc.name);
  await drag(page, row(page, "same.txt"), sideRow(page, "shared", dir.slice(1)));
  await clashDialog(page).getByRole("button", { name: "Replace", exact: true }).click();
  await expect.poll(async () => core.text(`${dir}/same.txt`)).toBe("NEW from this pc\n");

  // the Trash dialog (T3) lists what this app trashed; make room for a restore, restore every entry, and the old bytes are there
  await enter(page, dir).catch(async () => {
    await sideRow(page, "shared", dir.slice(1)).click();
  });
  await moreItem(page, "Restore from Trash");
  const entries = dialog(page, "Trash").locator("[data-trash-id]");
  await expect.poll(() => entries.count()).toBeGreaterThan(0);
  const ids = await entries.evaluateAll((els) => els.map((e) => e.getAttribute("data-trash-id")!));
  await page.keyboard.press("Escape");
  await core.move(`${dir}/same.txt`, `${dir}/new-copy.txt`);
  for (const id of ids) await core.restore(id); // 409 for a taken path is fine
  let found = false;
  for (const n of await core.names(dir)) if ((await core.text(`${dir}/${n}`)) === OLD) found = true;
  expect(found, "the old version is restorable from the Trash").toBe(true);
});

test("Replace in Shared sends the version it saw (ifVersion): a change made meanwhile by another PC opens the conflict window, not a silent overwrite", async ({ page }) => {
  const dir = await core.mkdirp(`/${uniq("T4-rep-cf")}`);
  const pc = makePcDir(ROOT, "rep-cf");
  pc.write("same.txt", "NEW from this pc\n");
  await core.put(`${dir}/same.txt`, "OLD\n");
  await openApp(page);
  await enterPc(page, pc.name);
  await drag(page, row(page, "same.txt"), sideRow(page, "shared", dir.slice(1)));
  await expect(clashDialog(page)).toBeVisible();
  // another PC writes while the question is open
  await core.put(`${dir}/same.txt`, "OTHER PC wrote this\n");
  await clashDialog(page).getByRole("button", { name: "Replace", exact: true }).click();
  await expect(dialog(page, "Conflict")).toBeVisible();
  await expect(dialog(page, "Conflict")).toContainText("same.txt");
  expect(await core.text(`${dir}/same.txt`)).toBe("OTHER PC wrote this\n");
  await dialog(page, "Conflict").getByRole("button", { name: "Cancel", exact: true }).click();
  await settle(page);
  expect(await core.text(`${dir}/same.txt`)).toBe("OTHER PC wrote this\n");
});
