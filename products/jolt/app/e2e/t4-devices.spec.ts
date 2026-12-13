// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { AGENT_URL, DEVICES, PEER_SEED, control, core, peer, setDeviceOnline, uniq } from "./fakes-control";
import { cell, files, names, openApp, row, selectRow } from "./t3-helpers";
import { alertBox, clashDialog, drag, enterPc, enterShared, localRootOf, makePcDir, moveDialog, settle, sideRow, stateT4, toolbarButton, toolbarTransfer } from "./t4-helpers";

// T4 acceptance (Lydia, written before the app): Other devices. Each device expands to its folders through core/peer (the endpoints the
// Coder adds to the fake core: test/T4-CONTRACT.md section 3, `GET /v1/peer/list?device&path` and `GET /v1/peer/file?device&path`,
// reached through the Agent's `/v1/core/*` relay), an offline device shows its last-known list greyed and marked offline, and a file
// of an online device copies to Shared or This PC by drag or Copy/Paste. Browser build, `pnpm e2e`.

let ROOT = "";
test.beforeAll(async () => {
  ROOT = await localRootOf(AGENT_URL);
});
test.afterEach(async () => {
  await control("core/start");
  await setDeviceOnline(DEVICES.second.id, true);
  await setDeviceOnline(DEVICES.third.id, true);
});
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 900 } });

const sortedNames = (xs: readonly string[]): string[] => [...xs].sort();
const rowOpacity = (loc: ReturnType<typeof sideRow>) => loc.evaluate((el) => Number(getComputedStyle(el).opacity));

async function sharedTarget(prefix: string) {
  const sharedPath = await core.mkdirp(`/${uniq(`T4-${prefix}`)}`);
  return { sharedPath, shared: sharedPath.slice(1) };
}

test("Other devices lists pc-2 and pc-3, online, and not this PC; a device expands to its folders (the core's peer list), nested too", async ({ page }) => {
  await openApp(page);
  for (const d of [DEVICES.second, DEVICES.third]) {
    const r = sideRow(page, "devices", d.name);
    await expect(r).toHaveAttribute("data-path", `${d.name}:/`);
    await expect(r).toHaveAttribute("data-online", "true");
    await expect(r).toHaveAttribute("data-offline", "false");
    await expect(r).toHaveText(/online\s*$/);
  }
  await expect(sideRow(page, "devices", DEVICES.self.name)).toHaveCount(0);
  await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "false");

  const pc2 = sideRow(page, "devices", "pc-2");
  await expect(sideRow(page, "devices", "Documents")).toHaveCount(0);
  await pc2.getByTestId("side-toggle").click();
  await expect(pc2.getByTestId("side-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(sideRow(page, "devices", "Documents")).toHaveAttribute("data-path", "pc-2:/Documents");
  await expect(sideRow(page, "devices", "Pictures")).toHaveAttribute("data-path", "pc-2:/Pictures");
  const topNames = await page.getByTestId("col-sidebar").locator('[data-testid="side-row"][data-section="devices"][data-path^="pc-2:/"]:not([data-path$=":/"])').evaluateAll((els) => els.map((e) => e.getAttribute("data-name")));
  expect(sortedNames(topNames as string[])).toEqual(sortedNames(await peer.names("dev-2", "/")).filter((n) => ["Documents", "Pictures"].includes(n)));
  // the toggle did not open anything
  expect((await stateT4(page)).activePath).toBe("netting://shared/");
  // nested: Documents has Reports (a folder), pc2-notes.md is a file and so not a tree row
  await sideRow(page, "devices", "Documents").getByTestId("side-toggle").click();
  await expect(sideRow(page, "devices", "Reports")).toHaveAttribute("data-path", "pc-2:/Documents/Reports");
  await expect(sideRow(page, "devices", "pc2-notes.md")).toHaveCount(0);

  // pc-3 has its own folders
  await sideRow(page, "devices", "pc-3").getByTestId("side-toggle").click();
  await expect(sideRow(page, "devices", "Desktop")).toHaveAttribute("data-path", "pc-3:/Desktop");
  await expect(sideRow(page, "devices", "Desktop")).toBeVisible();
});

test("a device folder opens in the file area: pc-2:/…, the suffix Local over VPN, its files are From and Local · that device", async ({ page }) => {
  await openApp(page);
  await sideRow(page, "devices", "pc-2").getByTestId("side-toggle").click();
  await sideRow(page, "devices", "Documents").click();
  await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-2:/Documents");
  await expect(page.getByTestId("address-title")).toHaveText("Documents");
  const parts = await page.getByTestId("address-path").getByRole("button").evaluateAll((bs) => bs.map((b) => (b.textContent ?? "").trim()));
  expect(parts).toEqual(["pc-2:/", "Documents"]);
  await expect(page.getByTestId("location-suffix")).toContainText("Local over VPN");
  await expect(page.getByTestId("stale-banner")).toHaveCount(0);
  await expect(files(page)).toHaveAttribute("data-stale", "false");
  expect(sortedNames(await names(page))).toEqual(sortedNames(PEER_SEED["dev-2"]["/Documents"]));
  await expect(cell(row(page, "Reports"), "type")).toHaveText("File folder");
  await expect(cell(row(page, "pc2-notes.md"), "status")).toHaveText("Local · pc-2");
  await expect(cell(row(page, "pc2-notes.md"), "from")).toHaveText(/^pc-2 · \S/);
  // a text file of a device opens in the Open column (read-only, through core/peer)
  await selectRow(page, "pc2-notes.md");
  await expect(page.getByTestId("col-open")).toContainText("pc-2 notes");
  await cell(row(page, "Reports"), "name").click();
  await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-2:/Documents/Reports");
  await expect(row(page, "weekly.txt")).toBeVisible();
  // and the device root lists its folders
  await sideRow(page, "devices", "pc-2").click();
  await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-2:/");
  await expect(page.getByTestId("address-title")).toHaveText("pc-2");
  expect(sortedNames(await names(page))).toEqual(sortedNames(PEER_SEED["dev-2"]["/"]));
});

test("a device set offline: marked, greyed, and its last-known list opens with a banner and the suffix offline; back online it is current again", async ({ page }) => {
  await openApp(page);
  const r3 = sideRow(page, "devices", "pc-3");
  await setDeviceOnline(DEVICES.third.id, false);
  await expect(r3).toHaveAttribute("data-online", "false", { timeout: 6000 });
  await expect(r3).toHaveAttribute("data-offline", "true");
  await expect(r3).not.toHaveText(/online\s*$/);
  expect(await rowOpacity(r3)).toBeLessThan(1);
  expect(await rowOpacity(sideRow(page, "devices", "pc-2"))).toBe(1);
  await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "false"); // the section is for Netting being unreachable (T2)

  // never opened before: the core still answers its last-known list
  await r3.click();
  await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-3:/");
  expect(sortedNames(await names(page))).toEqual(sortedNames(PEER_SEED["dev-3"]["/"]));
  const banner = page.getByTestId("stale-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/offline/i);
  await expect(banner).toContainText(/last known/i);
  await expect(files(page)).toHaveAttribute("data-stale", "true");
  await expect(page.getByTestId("location-suffix")).toHaveText(/^\s*offline\s*$/);
  await cell(row(page, "Desktop"), "name").click();
  await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-3:/Desktop");
  await expect(cell(row(page, "line3-layout.png"), "status")).toHaveText("Local · pc-3 (offline)");
  await expect(cell(row(page, "line3-layout.png"), "from")).toHaveText(/^pc-3 · \S/);
  await expect(banner).toBeVisible();
  // its folders in the tree are greyed too
  await r3.getByTestId("side-toggle").click();
  const child = sideRow(page, "devices", "Desktop");
  await expect(child).toHaveAttribute("data-offline", "true");
  expect(await rowOpacity(child)).toBeLessThan(1);

  // back online: current again within 5 s, no banner, the suffix is the online one
  await setDeviceOnline(DEVICES.third.id, true);
  await expect(r3).toHaveAttribute("data-online", "true", { timeout: 6000 });
  await expect(page.getByTestId("stale-banner")).toHaveCount(0, { timeout: 6000 });
  await expect(files(page)).toHaveAttribute("data-stale", "false");
  await expect(page.getByTestId("location-suffix")).toContainText("Local over VPN");
  await expect(cell(row(page, "line3-layout.png"), "status")).toHaveText("Local · pc-3");
  expect(await rowOpacity(r3)).toBe(1);
});

test("a device that goes offline while its folder is open keeps the list on screen and marks it not current", async ({ page }) => {
  await openApp(page);
  await sideRow(page, "devices", "pc-2").getByTestId("side-toggle").click();
  await sideRow(page, "devices", "Documents").click();
  await expect(row(page, "pc2-notes.md")).toBeVisible();
  await expect(files(page)).toHaveAttribute("data-stale", "false");
  const before = await names(page);
  await setDeviceOnline(DEVICES.second.id, false);
  await expect(files(page)).toHaveAttribute("data-stale", "true", { timeout: 6000 });
  await expect(page.getByTestId("stale-banner")).toContainText(/last known/i);
  expect(await names(page)).toEqual(before);
  await expect(sideRow(page, "devices", "pc-2")).toHaveAttribute("data-online", "false");
});

test("copy from an online device to Shared: drag and Copy/Paste, a file, a binary file and a folder; the bytes are the device's", async ({ page }) => {
  const { sharedPath, shared } = await sharedTarget("dev-up");
  await openApp(page);
  await sideRow(page, "devices", "pc-2").getByTestId("side-toggle").click();
  await sideRow(page, "devices", "Documents").click();
  await expect(row(page, "pc2-notes.md")).toBeVisible();
  const target = sideRow(page, "shared", shared);

  await drag(page, row(page, "pc2-notes.md"), target);
  await expect.poll(async () => core.stat(`${sharedPath}/pc2-notes.md`).then((i) => i !== null)).toBe(true);
  expect([...(await core.bytes(`${sharedPath}/pc2-notes.md`))]).toEqual([...(await peer.bytes("dev-2", "/Documents/pc2-notes.md"))]);
  await drag(page, row(page, "Reports"), target);
  await expect.poll(async () => core.stat(`${sharedPath}/Reports/weekly.txt`).then((i) => i !== null)).toBe(true);
  expect([...(await core.bytes(`${sharedPath}/Reports/weekly.txt`))]).toEqual([...(await peer.bytes("dev-2", "/Documents/Reports/weekly.txt"))]);
  await expect(moveDialog(page)).toHaveCount(0);

  // Copy then Paste (the toolbar), a PNG from Pictures/Screenshots
  await sideRow(page, "devices", "pc-2").click();
  await expect.poll(async () => (await stateT4(page)).activePath).toBe("pc-2:/");
  await cell(row(page, "Pictures"), "name").click();
  await cell(row(page, "Screenshots"), "name").click();
  await selectRow(page, "pc2-shot.png");
  await expect(toolbarButton(page, "Copy")).toBeEnabled();
  await toolbarTransfer(page, "Copy", () => enterShared(page, shared));
  await expect.poll(async () => core.stat(`${sharedPath}/pc2-shot.png`).then((i) => i !== null)).toBe(true);
  expect([...(await core.bytes(`${sharedPath}/pc2-shot.png`))]).toEqual([...(await peer.bytes("dev-2", "/Pictures/Screenshots/pc2-shot.png"))]);
});

test("copy from an online device to This PC by drag; a name that is already there asks (Keep both here)", async ({ page }) => {
  const root = ROOT;
  const pc = makePcDir(root, "dev-down");
  pc.write("pc2-notes.md", "an older local file\n");
  await openApp(page);
  await sideRow(page, "devices", "pc-2").getByTestId("side-toggle").click();
  await sideRow(page, "devices", "Documents").click();
  await expect(row(page, "pc2-notes.md")).toBeVisible();
  await drag(page, row(page, "Reports"), sideRow(page, "pc", pc.name));
  await expect.poll(() => existsSync(join(pc.abs, "Reports", "weekly.txt"))).toBe(true);
  expect([...readFileSync(join(pc.abs, "Reports", "weekly.txt"))]).toEqual([...(await peer.bytes("dev-2", "/Documents/Reports/weekly.txt"))]);
  await drag(page, row(page, "pc2-notes.md"), sideRow(page, "pc", pc.name));
  await expect(clashDialog(page)).toContainText("pc2-notes.md");
  await clashDialog(page).getByRole("button", { name: "Keep both", exact: true }).click();
  await expect.poll(() => existsSync(join(pc.abs, "pc2-notes (2).md"))).toBe(true);
  expect(readFileSync(join(pc.abs, "pc2-notes.md"), "utf8")).toBe("an older local file\n");
  expect([...readFileSync(join(pc.abs, "pc2-notes (2).md"))]).toEqual([...(await peer.bytes("dev-2", "/Documents/pc2-notes.md"))]);
  await enterPc(page, pc.name);
  expect(sortedNames(await names(page))).toEqual(["Reports", "pc2-notes (2).md", "pc2-notes.md"]);
});

test("other devices are read only: Shift+drag from one, a drop onto one, and the writing buttons are refused", async ({ page }) => {
  const { sharedPath, shared } = await sharedTarget("dev-ro");
  await core.put(`${sharedPath}/to-device.txt`, "no\n");
  const pc = makePcDir(ROOT, "dev-ro");
  pc.write("to-device-pc.txt", "no\n");
  await openApp(page);
  await sideRow(page, "devices", "pc-2").getByTestId("side-toggle").click();
  await sideRow(page, "devices", "Documents").click();
  await expect(row(page, "pc2-notes.md")).toBeVisible();

  // Shift+drag from a device: refused, with a message, nothing asked, nothing copied, the device's file untouched
  await drag(page, row(page, "pc2-notes.md"), sideRow(page, "shared", shared), { shift: true });
  await expect(alertBox(page)).toContainText(/read.only/i);
  await expect(moveDialog(page)).toHaveCount(0);
  await settle(page);
  expect(await core.names(sharedPath)).toEqual(["to-device.txt"]);
  expect(await peer.names("dev-2", "/Documents")).toContain("pc2-notes.md");

  // the toolbar: Copy is for a device's files, nothing that writes is
  await selectRow(page, "pc2-notes.md");
  await expect(toolbarButton(page, "Copy")).toBeEnabled();
  for (const b of ["Cut", "Rename", "Delete", "Add files", "Paste"]) await expect(toolbarButton(page, b), b).toBeDisabled();
  await expect(toolbarButton(page, /^New/)).toBeDisabled();

  // a drop onto a device folder (from Shared, from This PC): refused
  await enterShared(page, shared);
  await drag(page, row(page, "to-device.txt"), sideRow(page, "devices", "Documents"));
  await expect(alertBox(page)).toContainText(/read.only/i);
  await enterPc(page, pc.name);
  await drag(page, row(page, "to-device-pc.txt"), sideRow(page, "devices", "Documents"));
  await expect(alertBox(page)).toContainText(/read.only/i);
  await settle(page);
  expect(await peer.names("dev-2", "/Documents")).toEqual(expect.not.arrayContaining(["to-device.txt", "to-device-pc.txt"]));
  expect(existsSync(join(pc.abs, "to-device-pc.txt"))).toBe(true);
  expect(await core.stat(`${sharedPath}/to-device.txt`)).not.toBeNull();
});

test("a file of an offline device cannot be copied: the drag is refused with a message, nothing is written", async ({ page }) => {
  const { sharedPath, shared } = await sharedTarget("dev-off-copy");
  await openApp(page);
  await setDeviceOnline(DEVICES.third.id, false);
  await expect(sideRow(page, "devices", "pc-3")).toHaveAttribute("data-online", "false", { timeout: 6000 });
  await sideRow(page, "devices", "pc-3").getByTestId("side-toggle").click();
  await sideRow(page, "devices", "Desktop").click();
  await expect(row(page, "line3-layout.png")).toBeVisible();
  await drag(page, row(page, "line3-layout.png"), sideRow(page, "shared", shared));
  await expect(alertBox(page)).toContainText(/offline/i);
  await settle(page);
  expect(await core.names(sharedPath)).toEqual([]);
});

test("the core stopped: Other devices and Shared are greyed and offline, the device list opened before stays on screen as the last known", async ({ page }) => {
  await openApp(page);
  await sideRow(page, "devices", "pc-2").getByTestId("side-toggle").click();
  await sideRow(page, "devices", "Documents").click();
  await expect(row(page, "pc2-notes.md")).toBeVisible();
  const before = await names(page);
  await control("core/stop");
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "unreachable", { timeout: 6000 });
  await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "true");
  await expect(page.getByTestId("sidebar-shared")).toHaveAttribute("data-offline", "true");
  await expect(page.getByTestId("sidebar-pc")).toHaveAttribute("data-offline", "false");
  expect(await page.getByTestId("sidebar-devices").evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(1);
  await expect(files(page)).toHaveAttribute("data-stale", "true");
  await expect(page.getByTestId("stale-banner")).toContainText(/last known/i);
  await expect(page.getByTestId("location-suffix")).toHaveText(/^\s*offline\s*$/);
  expect(await names(page)).toEqual(before);
  // the device rows are marked offline too (nothing can reach them), the page does not claim they are online
  await expect(sideRow(page, "devices", "pc-2")).toHaveAttribute("data-offline", "true");
  await control("core/start");
  await expect(page.getByTestId("sidebar-devices")).toHaveAttribute("data-offline", "false", { timeout: 6000 });
  await expect(files(page)).toHaveAttribute("data-stale", "false", { timeout: 6000 });
  await expect(sideRow(page, "devices", "pc-2")).toHaveAttribute("data-online", "true");
});
