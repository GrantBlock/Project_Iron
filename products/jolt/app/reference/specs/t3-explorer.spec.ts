// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "../fixture";
import {
  SCHEME,
  backBtn,
  clickRow,
  drillTwice,
  files,
  folderNames,
  forwardBtn,
  isFolderRow,
  openFolder,
  rows,
  sideRows,
  sidebar,
  stateT3,
  upOne,
} from "../t3-helpers";

// T3 reference spec (Lydia, written before the app): the Explorer layout of the prototype, on the prototype first, then on the app.
// Uses only roles and accessible names the prototype already has, the test ids of reference/SPECS.md and test/T3-CONTRACT.md
// section 1 (the shim adds them to the prototype's DOM at runtime), and window.__jolt.state() (contract section 2). Where the
// prototype's sample data differs from the fakes' (Project Iron vs Projects, grantsboxx vs pc-1), it asserts structure, not names.

// ---- Tabs -------------------------------------------------------------------------------------------------------------------

test("tabs: + opens a tab on Shared root, each tab keeps its own Back and Forward, the close button removes it", async ({ page, open }) => {
  await open();
  const tabs = page.getByTestId("titlebar").getByRole("tab");
  const n0 = (await stateT3(page)).tabs.length;
  await expect(tabs).toHaveCount(n0);
  const firstTab = (await stateT3(page)).activeTab;

  // tab A (the one in front): one folder deeper, so it has a history of its own
  const [a] = await folderNames(page);
  await openFolder(page, a!);
  const pathA = (await stateT3(page)).activePath;
  await expect(backBtn(page)).toBeEnabled();

  // + opens a new tab on Shared root, in front, with no history
  await page.getByRole("button", { name: "New tab" }).click();
  await expect(tabs).toHaveCount(n0 + 1);
  let s = await stateT3(page);
  expect(s.tabs).toHaveLength(n0 + 1);
  expect(s.activeTab).toBe(s.tabs.length - 1);
  expect(s.activePath).toBe(SCHEME);
  await expect(backBtn(page)).toBeDisabled();
  await expect(forwardBtn(page)).toBeDisabled();

  // tab B: its own history
  const names = await folderNames(page);
  const b = names[names.length - 1]!;
  await openFolder(page, b);
  const pathB = (await stateT3(page)).activePath;
  await backBtn(page).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(SCHEME);
  await expect(forwardBtn(page)).toBeEnabled();
  await forwardBtn(page).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(pathB);

  // back to tab A: still where it was, with its own Back enabled and no Forward
  await tabs.nth(firstTab).click({ position: { x: 14, y: 12 } });
  await expect.poll(async () => (await stateT3(page)).activeTab).toBe(firstTab);
  expect((await stateT3(page)).activePath).toBe(pathA);
  await expect(backBtn(page)).toBeEnabled();
  await expect(forwardBtn(page)).toBeDisabled();
  await backBtn(page).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(SCHEME);
  await expect(forwardBtn(page)).toBeEnabled();

  // tab B kept its position and its (empty) forward list
  await tabs.nth(n0).click({ position: { x: 14, y: 12 } });
  await expect.poll(async () => (await stateT3(page)).activeTab).toBe(n0);
  expect((await stateT3(page)).activePath).toBe(pathB);
  await expect(forwardBtn(page)).toBeDisabled();

  // the close button of tab B removes it; a valid tab is in front
  await tabs.nth(n0).getByRole("button", { name: "Close tab" }).click();
  await expect(tabs).toHaveCount(n0);
  s = await stateT3(page);
  expect(s.tabs).toHaveLength(n0);
  expect(s.activeTab).toBeGreaterThanOrEqual(0);
  expect(s.activeTab).toBeLessThan(n0);
});

test("tabs: state().tabs follows the tabs on screen", async ({ page, open }) => {
  await open();
  const tabs = page.getByTestId("titlebar").getByRole("tab");
  const before = await stateT3(page);
  await page.getByRole("button", { name: "New tab" }).click();
  await expect(tabs).toHaveCount(before.tabs.length + 1);
  const s = await stateT3(page);
  expect(s.tabs).toHaveLength(before.tabs.length + 1);
  // exactly one tab is selected on screen and it is the one state() names
  await expect(page.getByTestId("titlebar").locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);
  expect(s.tabs[s.activeTab]).toBeDefined();
  await tabs.nth(s.tabs.length - 1).getByRole("button", { name: "Close tab" }).click();
  await expect(tabs).toHaveCount(before.tabs.length);
});

// ---- Address bar ------------------------------------------------------------------------------------------------------------

test("address bar: round Back, Forward, Up and Refresh, then the folder name over a path with clickable segments", async ({ page, open }) => {
  await open();
  // tab in front is on Shared root first (a new tab, so the test does not depend on what the prototype's first tab shows)
  await page.getByRole("button", { name: "New tab" }).click();
  expect((await stateT3(page)).activePath).toBe(SCHEME);
  for (const name of ["Back", "Forward", "Up one level", "Refresh"]) await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  // at the root nothing is behind, ahead or above
  await expect(backBtn(page)).toBeDisabled();
  await expect(forwardBtn(page)).toBeDisabled();
  await expect(upOne(page)).toBeDisabled();

  const { first, second, firstName, secondName } = await drillTwice(page);
  const path = page.getByTestId("address-path");
  const segs = path.getByRole("button");
  // the path's buttons: the scheme, then one per folder; only the last (the folder you are in) is disabled
  await expect(segs).toHaveText([SCHEME, firstName, secondName]);
  await expect(segs.nth(0)).toBeEnabled();
  await expect(segs.nth(1)).toBeEnabled();
  await expect(segs.nth(2)).toBeDisabled();
  expect(second).toBe(`${first}/${secondName}`);
  await expect(page.getByTestId("address-title")).toHaveText(secondName);
  await expect(page.getByTestId("address-path")).toHaveCSS("font-family", /mono|Consolas|Courier/i);
  await expect(page.getByTestId("location-suffix")).toContainText("Netting");

  // clicking a segment goes there
  await segs.nth(1).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(first);
  await expect(page.getByTestId("address-title")).toHaveText(firstName);
  await expect(page.getByTestId("address-path").getByRole("button")).toHaveText([SCHEME, firstName]);

  // Up goes one level, the scheme segment goes to the root
  await openFolder(page, secondName);
  await upOne(page).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(first);
  await page.getByTestId("address-path").getByRole("button").first().click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(SCHEME);
  await expect(upOne(page)).toBeDisabled();

  // Back returns to where we came from: the root was reached from `first`
  await backBtn(page).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(first);
  await expect(forwardBtn(page)).toBeEnabled();
});

// ---- Sidebar ----------------------------------------------------------------------------------------------------------------

test("sidebar: sections in order Frequent, History, Shared · Netting, This PC, Other devices", async ({ page, open }) => {
  await open();
  const heads = await sidebar(page).getByTestId("side-section").evaluateAll((els) => els.map((e) => ({ key: e.getAttribute("data-section"), text: (e.textContent ?? "").replace(/\s+/g, " ").trim() })));
  expect(heads.map((h) => h.key)).toEqual(["frequent", "history", "shared", "pc", "devices"]);
  expect(heads[0]!.text).toMatch(/^Frequent$/);
  expect(heads[1]!.text).toMatch(/^History$/);
  expect(heads[2]!.text).toMatch(/^Shared · Netting$/);
  expect(heads[3]!.text).toMatch(/^This PC/);
  expect(heads[4]!.text).toMatch(/^Other devices$/);
  // the section headers sit one under the other, in that order
  const ys = await sidebar(page).getByTestId("side-section").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().y));
  expect([...ys].sort((p, q) => p - q)).toEqual(ys);
});

test("sidebar: History is collapsed by default and lists the opened folders, newest first; files never enter it", async ({ page, open }) => {
  await open();
  await expect(page.getByRole("button", { name: "Expand History" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse Frequent" })).toBeVisible();
  await expect(sideRows(page, "history").filter({ visible: true })).toHaveCount(0);

  const { firstName, secondName } = await drillTwice(page);
  // a file is opened (selected) in a folder that has files: History does not change
  const beforeFile = (await stateT3(page)).history;
  const inner = await rows(page);
  const file = inner.find((r) => !isFolderRow(r));
  expect(file, "the folder drilled into has a file").toBeDefined();
  await clickRow(page, file!.name);
  await expect.poll(async () => (await stateT3(page)).selection).toEqual([file!.name]);
  expect((await stateT3(page)).history).toEqual(beforeFile);

  await page.getByRole("button", { name: "Expand History" }).click();
  await expect(page.getByRole("button", { name: "Collapse History" })).toBeVisible();
  const hist = sideRows(page, "history").filter({ visible: true });
  expect(await hist.count()).toBeGreaterThanOrEqual(2);
  // newest first: the folder we are in, then the one above it
  await expect(hist.nth(0)).toHaveAttribute("data-name", secondName);
  await expect(hist.nth(1)).toHaveAttribute("data-name", firstName);
  const s = await stateT3(page);
  expect(s.history.slice(0, 2).map((h) => h.name)).toEqual([secondName, firstName]);
  expect(s.history.length).toBeLessThanOrEqual(12);
  // folders only: every entry is a folder path, none is a file selected above
  expect(s.history.map((h) => h.name)).not.toContain(file!.name);

  await page.getByRole("button", { name: "Collapse History" }).click();
  await expect(sideRows(page, "history").filter({ visible: true })).toHaveCount(0);
});

test("sidebar: Shared · Netting lists the top-level folders and a click opens one", async ({ page, open }) => {
  await open();
  await page.getByRole("button", { name: "New tab" }).click();
  const tree = sideRows(page, "shared").filter({ visible: true });
  expect(await tree.count()).toBeGreaterThan(0);
  const names = await folderNames(page); // root folders in the file list
  const first = await tree.first().getAttribute("data-name");
  expect(names).toContain(first);
  await tree.first().click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${SCHEME}${first}`);
  // the section is Netting's: This PC and Other devices rows are not in it
  for (const section of ["pc", "devices"] as const) expect(await sideRows(page, section).filter({ visible: true }).evaluateAll((e) => e.every((x) => x.getAttribute("data-section") === "pc" || x.getAttribute("data-section") === "devices"))).toBe(true);
});

test("pinning: the pin shows on hover on a folder row, adds it to Frequent, and the pinned marker shows only in Frequent", async ({ page, open }) => {
  await open();
  await page.getByRole("button", { name: "New tab" }).click();
  // a tree row that is not pinned yet
  const treeRows = sideRows(page, "shared").filter({ visible: true });
  const count = await treeRows.count();
  let name = "";
  for (let i = 0; i < count; i++) {
    const row = treeRows.nth(i);
    if ((await row.getByRole("button", { name: "Pin to Frequent" }).count()) > 0) {
      name = (await row.getAttribute("data-name")) ?? "";
      break;
    }
  }
  expect(name, "a folder in the Shared tree that is not pinned").not.toBe("");
  const row = sideRows(page, "shared").filter({ visible: true }).and(page.locator(`[data-name="${name}"]`)).first();
  const pin = row.getByRole("button", { name: "Pin to Frequent" });

  // not hovered: the pin is invisible; hovered: visible
  await page.mouse.move(2, 2);
  await expect(pin).toHaveCSS("opacity", "0");
  await row.hover();
  await expect(pin).toHaveCSS("opacity", "1");
  expect((await stateT3(page)).frequent.map((f) => f.name)).not.toContain(name);

  await pin.click();
  await page.mouse.move(2, 2);
  // now it is in Frequent as a pinned folder, with its marker showing
  const inFrequent = sideRows(page, "frequent").filter({ visible: true }).and(page.locator(`[data-name="${name}"]`));
  await expect(inFrequent).toHaveCount(1);
  await expect(inFrequent.getByRole("button", { name: "Unpin" })).toHaveCSS("opacity", "1");
  const s = await stateT3(page);
  const entry = s.frequent.find((f) => f.name === name);
  expect(entry?.pinned).toBe(true);
  // pinned folders come before automatic ones
  const flags = s.frequent.map((f) => f.pinned);
  expect(flags.indexOf(false) === -1 || flags.lastIndexOf(true) < flags.indexOf(false)).toBe(true);

  // the marker shows only in Frequent: the folder's row in the Shared tree is not marked (its pin is hidden until hover)
  const treeRow = sideRows(page, "shared").filter({ visible: true }).and(page.locator(`[data-name="${name}"]`)).first();
  await expect(treeRow.getByRole("button", { name: /^(Unpin|Pin to Frequent)$/ })).toHaveCSS("opacity", "0");

  // unpinning removes it again (it was never opened, so it is not an automatic folder either)
  await inFrequent.getByRole("button", { name: "Unpin" }).click();
  await expect(sideRows(page, "frequent").filter({ visible: true }).and(page.locator(`[data-name="${name}"]`))).toHaveCount(0);
  expect((await stateT3(page)).frequent.map((f) => f.name)).not.toContain(name);
});

test("the pinned marker shows only in Frequent: a pinned folder's row in History carries none (README: Frequent only)", async ({ page, open }) => {
  // Known difference (ISSUES 13): the prototype also marks pinned folders in History, so this spec fails on the prototype project
  // until Grant answers; it is not skipped and not edited. The app follows the README and Grant's redline: Frequent only.
  await open();
  await page.getByRole("button", { name: "New tab" }).click();
  const treeRows = sideRows(page, "shared").filter({ visible: true });
  let name = "";
  for (let i = 0; i < (await treeRows.count()); i++) {
    if ((await treeRows.nth(i).getByRole("button", { name: "Pin to Frequent" }).count()) > 0) {
      name = (await treeRows.nth(i).getAttribute("data-name")) ?? "";
      break;
    }
  }
  expect(name).not.toBe("");
  const tree = sideRows(page, "shared").filter({ visible: true }).and(page.locator(`[data-name="${name}"]`)).first();
  await tree.hover();
  await tree.getByRole("button", { name: "Pin to Frequent" }).click();
  await tree.click(); // open it, so it is also in History
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(`${SCHEME}${name}`);
  await page.getByRole("button", { name: "Expand History" }).click();
  const inHistory = sideRows(page, "history").filter({ visible: true }).and(page.locator(`[data-name="${name}"]`));
  await expect(inHistory).toHaveCount(1);
  await page.mouse.move(2, 2);
  await expect(inHistory.getByRole("button", { name: /^(Unpin|Pin to Frequent)$/ })).toHaveCSS("opacity", "0");
  // while it still shows in Frequent
  await expect(sideRows(page, "frequent").filter({ visible: true }).and(page.locator(`[data-name="${name}"]`)).getByRole("button", { name: "Unpin" })).toHaveCSS("opacity", "1");
});

// ---- Files: toolbar, columns, folders first --------------------------------------------------------------------------------

test("toolbar: one line of buttons in the order New, Add files, Cut, Copy, Paste, Rename, Share to Netting, Delete, Sort, List, Grid, •••", async ({ page, open }) => {
  await open();
  const bar = files(page).getByRole("toolbar", { name: "File commands" });
  await expect(bar).toBeVisible();
  const names = await bar.getByRole("button").evaluateAll((els) => els.map((e) => (e.getAttribute("aria-label") ?? e.textContent ?? "").replace(/\s+/g, " ").trim()));
  expect(names).toHaveLength(12);
  expect(names[0]).toMatch(/^New/);
  expect(names.slice(1)).toEqual(["Add files", "Cut", "Copy", "Paste", "Rename", "Share to Netting", "Delete", "Sort", "List", "Grid", "See more"]);
  // one line: every button on the same row (top edges within a few px)
  const tops = await bar.getByRole("button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(8);
  // the ••• button is the one named "See more" and is the last one
  await expect(bar.getByRole("button").last()).toHaveAccessibleName("See more");
});

test("view: List and Grid switch the file area, state().view follows", async ({ page, open }) => {
  await open();
  await page.getByRole("button", { name: "New tab" }).click();
  const list = files(page).getByRole("button", { name: "List", exact: true });
  const grid = files(page).getByRole("button", { name: "Grid", exact: true });
  await expect(list).toHaveAttribute("aria-pressed", "true");
  expect((await stateT3(page)).view).toBe("list");
  await expect(files(page).getByRole("columnheader")).not.toHaveCount(0);

  await grid.click();
  await expect(grid).toHaveAttribute("aria-pressed", "true");
  await expect(list).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => (await stateT3(page)).view).toBe("grid");
  await expect(files(page).getByRole("columnheader")).toHaveCount(0);
  // the folders are still there, as tiles that open on click
  const tile = files(page).getByTestId("grid-item").first();
  await expect(tile).toBeVisible();
  const before = (await stateT3(page)).activePath;
  await tile.click();
  await expect.poll(async () => (await stateT3(page)).activePath).not.toBe(before);

  await list.click();
  await expect.poll(async () => (await stateT3(page)).view).toBe("list");
  await expect(files(page).getByRole("columnheader")).not.toHaveCount(0);
});

test("columns: Name, Date modified, Type, Size, From, Status in that order", async ({ page, open }) => {
  await open();
  const heads = await files(page).getByRole("columnheader").evaluateAll((els) => els.map((e) => (e.textContent ?? "").replace(/[▲▼]/g, "").replace(/\s+/g, " ").trim()));
  expect(heads).toEqual(["Name", "Date modified", "Type", "Size", "From", "Status"]);
  // every body row has one cell per column
  const cells = await files(page).locator("tbody tr").evaluateAll((trs) => trs.map((tr) => tr.querySelectorAll("td").length));
  expect(cells.length).toBeGreaterThan(0);
  expect(cells.every((n) => n === 6)).toBe(true);
});

test("files: folders are listed first, a click opens a folder, a click on a file selects it and shows it in Open", async ({ page, open }) => {
  await open();
  await page.getByRole("button", { name: "New tab" }).click();
  // in every folder we pass, no file row comes before a folder row
  const seen: string[] = [];
  const check = async () => {
    const list = await rows(page);
    const firstFile = list.findIndex((r) => !isFolderRow(r));
    if (firstFile >= 0) expect(list.slice(firstFile).some(isFolderRow), "a folder row after a file row").toBe(false);
    seen.push((await stateT3(page)).activePath);
    return list;
  };
  const list = await check();
  expect(list.length).toBeGreaterThan(0);
  expect(list.some(isFolderRow)).toBe(true);
  const { first } = await drillTwice(page);
  await check();
  await upOne(page).click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(first);
  const inFirst = await check();
  expect(seen.length).toBeGreaterThan(2);
  // a folder opens on a single click
  const f = inFirst.find(isFolderRow);
  if (f) {
    await openFolder(page, f.name);
    await check();
  }
  // a folder that has files: a click selects the file and Open shows its name
  await page.getByTestId("address-path").getByRole("button").first().click();
  await expect.poll(async () => (await stateT3(page)).activePath).toBe(SCHEME);
  await drillTwice(page);
  const some = (await rows(page)).find((r) => !isFolderRow(r));
  expect(some, "the folder drilled into has a file").toBeDefined();
  await clickRow(page, some!.name);
  await expect.poll(async () => (await stateT3(page)).selection).toEqual([some!.name]);
  await expect(page.getByTestId("col-open")).toContainText(some!.name);
  await expect(page.getByTestId("col-open").getByRole("button", { name: "Open in Collide to edit" })).toBeVisible();
});

test("files: every file row shows From as PC · app and a Status", async ({ page, open }) => {
  await open();
  await page.getByRole("button", { name: "New tab" }).click();
  await drillTwice(page);
  const list = await rows(page);
  const fileRows = list.filter((r) => !isFolderRow(r));
  expect(fileRows.length, "the folder drilled into has files").toBeGreaterThan(0);
  for (const r of fileRows) {
    expect(r.from, `From of ${r.name}`).toMatch(/^\S+ · \S.*$/);
    expect(r.status, `Status of ${r.name}`).not.toBe("");
    expect(r.modified, `Date modified of ${r.name}`).not.toBe("");
    expect(r.size, `Size of ${r.name}`).not.toBe("");
  }
});
