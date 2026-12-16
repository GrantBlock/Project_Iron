// SPDX-License-Identifier: AGPL-3.0-only
import { PROJECTS_DIR, expect, files, openFolders, openInHost, reqBar, reqCancel, reqName, reqOpen, reqReason, reqSave, reqSelection, stateR, test } from "../t8-helpers";

// Screen 3 "Open from another app" (R2-2, Lydia; replaces the T8 picker-window spec): on prototype v2 and on the app. A host app opens
// the full Jolt app in a new tab; an orange bar names the host and what it accepts; files it can't take are dimmed; Open in <Host>
// sits in the bar and at the foot of Open and is enabled only for an accepted file; Cancel closes the request. Not checked on both
// because the prototype differs (test/R2-2-CONTRACT.md section 6): its request is global (not per tab), Cancel keeps the tab, the tab's
// close button leaves the bar, and it has no host to answer; those are checked on the app only and the rest on both. Frag starts in
// /Snips; the sample trees differ in names (PROJECTS_DIR), never in kinds: Snips/Shatter holds an image, <Projects>/Frag a note.

test("Frag's Add photo opens a new tab in front, at Snips, and the hook reports the request", async ({ page, openRequest }) => {
  const started = await openRequest("frag");
  const st = await stateR(page);
  expect(st.request).toMatchObject({ host: "frag", mode: "pick" });
  expect(st.request!.id.length).toBeGreaterThan(0);
  expect(st.activeTab).toBe(st.tabs.length - 1);
  expect(st.activePath).toBe("netting://shared/Snips");
  expect((st.tabs as { title: string }[])[st.activeTab]!.title).toBe("Snips");
  if (started.result) await reqCancel(page).click();
});

test("the orange bar sits above the columns and names the host, what it accepts and the selection", async ({ page, openRequest }) => {
  await openRequest("frag");
  const bar = reqBar(page);
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("Opened from Frag");
  await expect(page.getByTestId("req-accepts")).toHaveText(/^Accepts: .+ · select one, then Open in Frag$/);
  await expect(reqSelection(page)).toHaveText("Nothing selected");
  await expect(reqCancel(page)).toHaveText("Cancel");
  await expect(reqOpen(page)).toHaveText("Open in Frag");
  await expect(reqOpen(page)).toBeDisabled();
  const b = (await bar.boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual((await files(page).boundingBox())!.y + 1);
  expect(b.y + b.height).toBeLessThanOrEqual((await page.getByTestId("col-open").boundingBox())!.y + 1);
  // the bar is above the title... below it: the title bar stays on top
  expect((await page.getByTestId("titlebar").boundingBox())!.y).toBeLessThan(b.y);
});

test("folders are never dimmed and still open in the request tab", async ({ page, openRequest }) => {
  await openRequest("frag");
  await expect(files(page).locator("tbody tr[data-accepted]")).toHaveCount(0); // Snips holds only folders
  await expect(files(page).locator('[data-accepted="false"]')).toHaveCount(0);
  await openFolders(page, "Shatter");
  await expect.poll(async () => (await stateR(page)).activePath).toBe("netting://shared/Snips/Shatter");
  expect((await stateR(page)).request?.host).toBe("frag");
});

test("an image is accepted by Frag: selecting it names it in the bar and enables Open in Frag in the bar and at the foot of Open", async ({ page, openRequest }) => {
  await openRequest("frag");
  await openFolders(page, "Shatter");
  const row = files(page).locator('tbody tr[data-accepted="true"]').first();
  await expect(row).toBeVisible();
  const name = ((await row.locator("td").first().textContent()) ?? "").trim();
  await row.locator("td").first().click();
  await expect(row).toHaveAttribute("aria-selected", "true");
  await expect(reqSelection(page)).toHaveText(name);
  await expect(reqOpen(page)).toBeEnabled();
  await expect(openInHost(page)).toHaveText("Open in Frag");
  await expect(openInHost(page)).toBeEnabled();
  await expect(page.getByTestId("col-open").getByRole("button", { name: "Open in Collide to edit" })).toHaveCount(0);
});

test("a note is dimmed for Frag but still selectable; Open in Frag stays disabled and the bar says Frag can't open it", async ({ page, target, openRequest }) => {
  await openRequest("frag");
  await page.getByRole("button", { name: "Up one level" }).click();
  await openFolders(page, PROJECTS_DIR[target], "Frag");
  const dim = files(page).locator('tbody tr[data-accepted="false"]').first();
  await expect(dim).toBeVisible();
  const name = ((await dim.locator("td").first().textContent()) ?? "").trim();
  expect(Number(await dim.locator("td").first().evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(0.6);
  await dim.locator("td").first().click();
  await expect(dim).toHaveAttribute("aria-selected", "true");
  await expect(reqSelection(page)).toHaveText(`${name} · Frag can't open this type`);
  await expect(reqOpen(page)).toBeDisabled();
  await expect(openInHost(page)).toBeDisabled();
  expect((await stateR(page)).selection).toEqual([name]);
  // the folders above it carry no dimming at all
  await page.getByRole("button", { name: "Up one level" }).click();
  await expect(files(page).locator('[data-accepted="false"]')).toHaveCount(0);
});

test("grid view dims the same files and leaves folder tiles alone", async ({ page, target, openRequest }) => {
  await openRequest("frag");
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await expect(page.getByTestId("grid-item").first()).toBeVisible();
  await expect(files(page).locator('[data-accepted="false"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Up one level" }).click();
  await page.getByTestId("grid-item").filter({ hasText: PROJECTS_DIR[target] }).click();
  await page.getByTestId("grid-item").filter({ hasText: /^Frag/ }).first().click();
  const tile = page.getByTestId("grid-item").and(page.locator('[data-accepted="false"]')).first();
  await expect(tile).toBeVisible();
  expect(Number(await tile.evaluate((el) => getComputedStyle(el).opacity))).toBeLessThan(0.6);
  await tile.click();
  await expect(reqOpen(page)).toBeDisabled();
});

test("Shatter accepts any file: the note that is dimmed for Frag is accepted and Open in Shatter is enabled", async ({ page, target, openRequest }) => {
  await openRequest("shatter");
  await expect(reqBar(page)).toContainText("Opened from Shatter");
  await expect(page.getByTestId("req-accepts")).toHaveText(/^Accepts: .+ · select one, then Open in Shatter$/);
  expect((await stateR(page)).request).toMatchObject({ host: "shatter", mode: "pick" });
  expect((await stateR(page)).activePath).toBe("netting://shared/");
  await openFolders(page, PROJECTS_DIR[target], "Frag");
  const ok = files(page).locator('tbody tr[data-accepted="true"]').first();
  await expect(ok).toBeVisible();
  await expect(files(page).locator('[data-accepted="false"]')).toHaveCount(0);
  await ok.locator("td").first().click();
  await expect(reqOpen(page)).toHaveText("Open in Shatter");
  await expect(reqOpen(page)).toBeEnabled();
  await expect(openInHost(page)).toHaveText("Open in Shatter");
});

test("Open in <Host> in the bar closes the request; the host gets the file (app)", async ({ page, target, openRequest }) => {
  const started = await openRequest("frag");
  const tabs = (await stateR(page)).tabs.length;
  await openFolders(page, "Shatter");
  const row = files(page).locator('tbody tr[data-accepted="true"]').first();
  const name = ((await row.locator("td").first().textContent()) ?? "").trim();
  await row.locator("td").first().click();
  await reqOpen(page).click();
  await expect(reqBar(page)).toBeHidden();
  expect((await stateR(page)).request).toBeNull();
  // (the prototype shows the host window at once and leaves its tab strip stale, so the tab count is the app's)
  if (target === "app") expect((await stateR(page)).tabs.length).toBe(tabs - 1);
  if (target === "app") {
    const res = await started.result!;
    expect(res.status).toBe(200);
    expect(res.json.status).toBe("ok");
    expect(res.json.items[0].item.name).toBe(name);
    expect(typeof res.json.localPath).toBe("string");
  }
});

test("Open in <Host> at the foot of Open does the same", async ({ page, target, openRequest }) => {
  await openRequest("frag");
  const tabs = (await stateR(page)).tabs.length;
  await openFolders(page, "Shatter");
  await files(page).locator('tbody tr[data-accepted="true"]').first().locator("td").first().click();
  await openInHost(page).click();
  await expect(reqBar(page)).toBeHidden();
  expect((await stateR(page)).request).toBeNull();
  if (target === "app") expect((await stateR(page)).tabs.length).toBe(tabs - 1);
});

test("Cancel ends the request: the bar goes and the hook says no request; the app also closes the tab and answers cancelled", async ({ page, target, openRequest }) => {
  const started = await openRequest("frag");
  const tabs = (await stateR(page)).tabs.length;
  await reqCancel(page).click();
  await expect(reqBar(page)).toBeHidden();
  expect((await stateR(page)).request).toBeNull();
  if (target === "app") {
    expect((await stateR(page)).tabs.length).toBe(tabs - 1);
    const res = await started.result!;
    expect(res.json.status).toBe("cancelled");
  }
});

test("app: closing the request tab with its close button also answers cancelled", async ({ page, target, openRequest }) => {
  test.skip(target === "prototype", "prototype v2 leaves the bar when the tab is closed (R2-2 contract section 6)");
  const started = await openRequest("frag");
  const tabs = (await stateR(page)).tabs.length;
  await page.getByTestId("titlebar").getByRole("tab").nth(tabs - 1).getByRole("button", { name: "Close tab" }).click();
  await expect(reqBar(page)).toHaveCount(0);
  expect((await stateR(page)).request).toBeNull();
  expect((await started.result!).json.status).toBe("cancelled");
});

test("without a request there is no bar, no Open in <Host> and no dimming", async ({ page, target, targetUrl }) => {
  if (target === "prototype") {
    await page.addInitScript({ path: new URL("../proto-shim.js", import.meta.url).pathname });
    await page.addInitScript({ path: new URL("../proto-shim-t8.js", import.meta.url).pathname });
  }
  await page.goto(targetUrl);
  await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
  await expect(reqBar(page)).toBeHidden();
  expect((await stateR(page)).request).toBeNull();
  await openFolders(page, "Snips", "Shatter");
  await files(page).locator("tbody tr").first().locator("td").first().click();
  await expect(openInHost(page)).toHaveCount(0);
  await expect(files(page).locator("[data-accepted]")).toHaveCount(0);
});

// ---- R2-3: Save to Jolt with a Save here bar (test/R2-3-CONTRACT.md). App only: prototype v2 has no Save bar (its only request bar is
// "Opened from <Host>"), so these tests skip on the prototype; the e2e and Electron specs hold the full set. ----

const NO_SAVE_BAR = "prototype v2 has no Save bar (R2-3 contract: the save spec is app-only)";

test("a Save request opens a tab in front at Shared /Inbox with the bar: Save from <Host>, the name, Save here, Cancel (app only)", async ({ page, target, openSave }) => {
  test.skip(target === "prototype", NO_SAVE_BAR);
  await openSave("ref-snip.png");
  const st = await stateR(page);
  expect(st.request).toMatchObject({ host: "collide", mode: "save" });
  expect(st.activeTab).toBe(st.tabs.length - 1);
  expect(st.activePath).toBe("netting://shared/Inbox");
  await expect(reqBar(page)).toContainText("Save from Collide");
  await expect(reqBar(page)).not.toContainText("Opened from");
  await expect(reqName(page)).toHaveValue("ref-snip.png");
  await expect(reqSave(page)).toHaveText("Save here");
  await expect(reqSave(page)).toBeEnabled();
  await expect(reqCancel(page)).toHaveText("Cancel");
  await expect(reqOpen(page)).toHaveCount(0);
  await expect(openInHost(page)).toHaveCount(0);
  const b = (await reqBar(page).boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual((await files(page).boundingBox())!.y + 1);
  await reqCancel(page).click();
  await expect(reqBar(page)).toHaveCount(0);
});

test("Save here writes the host's content into the folder on screen, closes the tab and answers with the new Item; Cancel answers cancelled (app only)", async ({ page, target, openSave }) => {
  test.skip(target === "prototype", NO_SAVE_BAR);
  const started = await openSave("ref-save.png");
  const tabs = (await stateR(page)).tabs.length;
  const name = `ref-${Date.now().toString(36)}.png`;
  await reqName(page).fill(name);
  await reqSave(page).click();
  const res = await started.result!;
  expect(res.status).toBe(200);
  expect(res.json.status).toBe("ok");
  expect(res.json.items[0].item).toMatchObject({ scope: "shared", name, path: `/Inbox/${name}`, sourceApp: "collide" });
  await expect(reqBar(page)).toHaveCount(0);
  expect((await stateR(page)).request).toBeNull();
  expect((await stateR(page)).tabs.length).toBe(tabs - 1);
  const second = await openSave("ref-cancel.png");
  await reqCancel(page).click();
  expect((await second.result!).json.status).toBe("cancelled");
});

test("Save here is disabled with a reason for an unsafe name (app only)", async ({ page, target, openSave }) => {
  test.skip(target === "prototype", NO_SAVE_BAR);
  const started = await openSave("ok.png");
  for (const nm of ["", "a/b.png", "con.txt"]) {
    await reqName(page).fill(nm);
    await expect(reqSave(page)).toBeDisabled();
    await expect(reqReason(page)).toHaveText(/name/i);
  }
  await reqName(page).fill("fine.png");
  await expect(reqSave(page)).toBeEnabled();
  await expect(reqReason(page)).toHaveCount(0);
  await reqCancel(page).click();
  expect((await started.result!).json.status).toBe("cancelled");
});
