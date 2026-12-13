// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "../fixture";
import { SCHEME, backBtn, files, folderNames, openFolder, rows, sideRows, sidebar, stateT3, upOne } from "../t3-helpers";
import { addressPathParts, deviceFolders, deviceRoots, descendToFiles, ensureOfflineDevice, pcHeaderButton, sideRow, thisPcName, toggleOf } from "../t4-helpers";

// T4 reference spec (Lydia, written before the app): the This PC and Other devices sections of the prototype, on the prototype first,
// then on the app. Only what the prototype really does: the sections and their trees, the address bar for a This PC folder
// (`<pc>:/…`, suffix "this PC"), device rows with online marks, an offline device's last-known list, Share to Netting for a local
// file. The prototype has no drag, no clash prompt and no key-file warning: those are in e2e/t4-*.spec.ts (app only).
// Names differ between the targets (prototype grantsboxx / grant-xps / shop-pc, fakes pc-1 / pc-2 / pc-3), so the spec reads
// them from the page. Test ids and roles: test/T4-CONTRACT.md section 1; `Pictures` > `Screenshots` exists on both sides' This PC.

test("This PC: the header names this PC, its tree of folders expands and collapses, a click opens the folder", async ({ page, open }) => {
  await open();
  const pc = await thisPcName(page);
  const tops = sideRows(page, "pc").filter({ visible: true });
  expect(await tops.count()).toBeGreaterThan(0);
  for (const p of await tops.evaluateAll((els) => els.map((e) => e.getAttribute("data-path")))) expect(p).toMatch(new RegExp(`^${pc}:/[^/]+$`));

  const pictures = sideRow(page, "pc", "Pictures");
  await expect(pictures).toHaveAttribute("data-path", `${pc}:/Pictures`);
  const before = await sideRows(page, "pc").filter({ visible: true }).count();
  await toggleOf(pictures).click();
  await expect(toggleOf(pictures)).toHaveAttribute("aria-expanded", "true");
  const child = sideRow(page, "pc", "Screenshots");
  await expect(child).toHaveAttribute("data-path", `${pc}:/Pictures/Screenshots`);
  expect(await sideRows(page, "pc").filter({ visible: true }).count()).toBeGreaterThan(before);
  // the toggle only expands: the folder in front did not change
  expect((await stateT3(page)).activePath).toBe(SCHEME);

  await toggleOf(pictures).click();
  await expect(toggleOf(pictures)).toHaveAttribute("aria-expanded", "false");
  await expect(child).toHaveCount(0);
  expect(await sideRows(page, "pc").filter({ visible: true }).count()).toBe(before);

  // a click on the row opens the folder; the address bar shows <pc>:/… and the suffix says "this PC"
  await pictures.click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${pc}:/Pictures`);
  await expect(page.getByTestId("address-title")).toHaveText("Pictures");
  expect(await addressPathParts(page)).toEqual([`${pc}:/`, "Pictures"]);
  await expect(page.getByTestId("location-suffix")).toContainText("this PC");
  expect(await folderNames(page)).toContain("Screenshots");
});

test("This PC: a folder two levels down shows its path as <pc>:/a/b, its files are Local · this PC, Up goes back to the parent", async ({ page, open }) => {
  await open();
  const pc = await thisPcName(page);
  await sideRow(page, "pc", "Pictures").click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${pc}:/Pictures`);
  await openFolder(page, "Screenshots");
  expect((await stateT3(page)).activePath).toBe(`${pc}:/Pictures/Screenshots`);
  await expect(page.getByTestId("address-title")).toHaveText("Screenshots");
  expect(await addressPathParts(page)).toEqual([`${pc}:/`, "Pictures", "Screenshots"]);
  await expect(page.getByTestId("location-suffix")).toContainText("this PC");

  const fileRows = (await rows(page)).filter((r) => !/^File folder$/i.test(r.type));
  expect(fileRows.length).toBeGreaterThan(0);
  for (const r of fileRows) {
    expect(r.status, `${r.name}: Status`).toBe("Local · this PC");
    expect(r.from, `${r.name}: From`).toMatch(new RegExp(`^${pc} · \\S`));
  }

  await upOne(page).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${pc}:/Pictures`);
  await backBtn(page).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${pc}:/Pictures/Screenshots`);
});

test("This PC header opens the root: the PC's name as title, <pc>:/ as path, top-level folders in the list, Up is off", async ({ page, open }) => {
  await open();
  const pc = await thisPcName(page);
  await pcHeaderButton(page).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${pc}:/`);
  await expect(page.getByTestId("address-title")).toHaveText(pc);
  expect(await addressPathParts(page)).toEqual([`${pc}:/`]);
  await expect(page.getByTestId("location-suffix")).toContainText("this PC");
  await expect(upOne(page)).toBeDisabled();
  const names = await folderNames(page);
  expect(names).toEqual(expect.arrayContaining(["Pictures", "Documents"]));
  // the same folders the sidebar tree shows
  const tree = await sideRows(page, "pc").filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute("data-name")));
  for (const n of names) expect(tree).toContain(n);
});

test("Other devices: one row per other PC with an online mark; this PC is not among them", async ({ page, open, target }) => {
  await ensureOfflineDevice(target);
  await open();
  const pc = await thisPcName(page);
  const roots = deviceRoots(page);
  await expect(sidebar(page).locator('[data-testid="side-section"][data-section="devices"]')).toContainText("Other devices");
  expect(await roots.count()).toBeGreaterThanOrEqual(2);
  const info = await roots.evaluateAll((els) => els.map((e) => ({ name: e.getAttribute("data-name") ?? "", online: e.getAttribute("data-online"), text: (e.textContent ?? "").replace(/\s+/g, " ").trim() })));
  expect(info.map((i) => i.name)).not.toContain(pc);
  expect(info.some((i) => i.online === "true")).toBe(true);
  expect(info.some((i) => i.online === "false")).toBe(true);
  for (const i of info) {
    // a device row carries the device's name; an online device says so, an offline one does not
    expect(i.text).toContain(i.name);
    if (i.online === "true") expect(i.text).toMatch(/online\s*$/);
    else expect(i.text).not.toMatch(/online\s*$/);
  }
});

test("Other devices: an online device expands to its folders, a click opens one: <device>:/…, 'Local over VPN', its files are Local · <device>", async ({ page, open, target }) => {
  await ensureOfflineDevice(target);
  await open();
  const dev = deviceRoots(page).and(page.locator('[data-online="true"]')).first();
  const name = (await dev.getAttribute("data-name"))!;
  await expect(dev).toHaveAttribute("data-path", `${name}:/`);
  expect(await deviceFolders(page, name).count()).toBe(0);
  await toggleOf(dev).click();
  await expect(toggleOf(dev)).toHaveAttribute("aria-expanded", "true");
  const folders = deviceFolders(page, name);
  await expect(folders.first()).toBeVisible();
  expect(await folders.count()).toBeGreaterThan(0);
  const first = folders.first();
  const path = (await first.getAttribute("data-path"))!;
  expect(path).toMatch(new RegExp(`^${escapeName(name)}:/[^/]+$`));
  const folderName = (await first.getAttribute("data-name"))!;

  await first.click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(path);
  await expect(page.getByTestId("address-title")).toHaveText(folderName);
  expect((await addressPathParts(page))[0]).toBe(`${name}:/`);
  await expect(page.getByTestId("location-suffix")).toContainText("Local over VPN");
  await expect(page.getByTestId("stale-banner")).toHaveCount(0);
  await expect(files(page)).toHaveAttribute("data-stale", "false");

  const fileNames = await descendToFiles(page);
  expect(fileNames.length).toBeGreaterThan(0);
  for (const r of (await rows(page)).filter((x) => !/^File folder$/i.test(x.type))) {
    expect(r.status, `${r.name}: Status`).toBe(`Local · ${name}`);
    expect(r.from, `${r.name}: From`).toMatch(new RegExp(`^${escapeName(name)} · \\S`));
  }
});

test("Other devices: an offline device is marked, and still shows its last-known list with a banner and the suffix 'offline'", async ({ page, open, target }) => {
  await ensureOfflineDevice(target);
  await open();
  const dev = deviceRoots(page).and(page.locator('[data-online="false"]')).first();
  const name = (await dev.getAttribute("data-name"))!;
  await expect(dev).toHaveAttribute("data-offline", "true");

  await dev.click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${name}:/`);
  await expect(page.getByTestId("address-title")).toHaveText(name);
  await expect(page.getByTestId("location-suffix")).toHaveText(/^\s*·?\s*offline\s*$/);
  const banner = page.getByTestId("stale-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/offline/i);
  await expect(banner).toContainText(/last known/i);
  await expect(files(page)).toHaveAttribute("data-stale", "true");
  expect((await folderNames(page)).length).toBeGreaterThan(0);

  // deeper, the last-known files carry the device and say it is offline in their Status
  const fileNames = await descendToFiles(page);
  expect(fileNames.length).toBeGreaterThan(0);
  for (const r of (await rows(page)).filter((x) => !/^File folder$/i.test(x.type))) expect(r.status, `${r.name}: Status`).toBe(`Local · ${name} (offline)`);
  await expect(page.getByTestId("stale-banner")).toBeVisible();
});

test("Share to Netting on a This PC file puts it in Shared · Inbox and says so", async ({ page, open }) => {
  await open();
  const pc = await thisPcName(page);
  await sideRow(page, "pc", "Pictures").click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${pc}:/Pictures`);
  await openFolder(page, "Screenshots");
  const target = (await rows(page)).find((r) => !/^File folder$/i.test(r.type));
  expect(target, "Pictures/Screenshots holds a file").toBeDefined();
  await files(page).locator("tbody tr").filter({ has: page.locator("td:first-child", { hasText: target!.name }) }).locator("td").first().click();
  await expect.poll(async () => (await stateT3(page)).selection).toEqual([target!.name]);

  await files(page).getByRole("toolbar", { name: "File commands" }).getByRole("button", { name: "Share to Netting" }).click();
  await expect(page.getByRole("status").filter({ hasText: /shared to Netting/i })).toBeVisible();

  // Shared now has an Inbox folder with the file
  await expect(sideRow(page, "shared", "Inbox")).toBeVisible();
  await sideRow(page, "shared", "Inbox").click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${SCHEME}Inbox`);
  expect((await rows(page)).map((r) => r.name)).toContain(target!.name);
});

const escapeName = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
