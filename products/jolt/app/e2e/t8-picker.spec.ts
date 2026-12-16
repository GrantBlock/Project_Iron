// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_URL, APP_PATH, agentClips, control, core, uniq } from "./fakes-control";
import {
  PNG_BYTES, agentCall, callLog, clipOpenIn, countClicks, expectRequestTab, expectSaveTab, liveMode, openInHost, pickerPath, picker, r2state, reqAccepts, reqBar, reqCancel, reqName, reqOpen, reqReason, reqSave,
  reqSelection, rowOf, settled, stillWaiting, stubMode, tabOf,
} from "./t8-helpers";
import { cell, row } from "./t3-helpers";
import { keyDialog, localRootOf, makePcDir, sideRow, stateT4 } from "./t4-helpers";
import { sessionFixture, zip } from "../../format/test/rawzip";
import { mkClip, maskedStub, blockedStub, seed } from "./t6-helpers";
import { createReferenceHost } from "../test/reference-host/host";
import { JoltForbidden, JoltUnauthorized } from "../../client/src/index";

// R2-2 acceptance (Lydia, written before the app; Grant-approved change, tickets/T13.md, not a weakening): a pick request opens a
// new folder tab in the main window with an orange bar and Open in <Host>; there is no picker window. Contract: test/R2-2-CONTRACT.md
// (the approval prompt, grants and put are still T8's). R2-3 (below, "Save here") replaced the Save picker window the same way,
// Grant-approved (tickets/T13.md): contract test/R2-3-CONTRACT.md. Browser build; the hosts run in this Node process
// through the client kit and talk to the fake Agent on :17811.

const GRANTS = [{ scope: "shared" as const, folder: "/T8" }];
const host = (app: "collide" | "shatter" | "frag", grants = GRANTS) => createReferenceHost(app, { agentUrl: AGENT_URL, grants });

test.beforeEach(async () => {
  await liveMode(AGENT_URL);
});
test.afterAll(async () => {
  await stubMode(AGENT_URL);
});

async function openMain(page: Page): Promise<void> {
  await page.goto(APP_PATH);
  await page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
}
/** A Shared folder with one image, one note and one subfolder. */
async function mixedFolder(frag: ReturnType<typeof host>) {
  const dir = uniq("t8");
  const folder = `/T8/${dir}`;
  const png = await frag.client.put({ blob: PNG_BYTES, name: `${dir}.png`, scope: "shared", folder });
  const png2 = await frag.client.put({ blob: PNG_BYTES, name: `${dir}-b.png`, scope: "shared", folder });
  const md = await frag.client.put({ blob: "# note", name: `${dir}.md`, scope: "shared", folder });
  await core.mkdirp(`${folder}/sub`);
  return { dir, folder, png, png2, md };
}

test("a pick request opens a new tab in the main window, in front, with the orange bar; no picker page or window", async ({ page, context }) => {
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const before = (await r2state(page)).tabs.length;
  expect((await r2state(page)).request).toBeNull();
  await expect(reqBar(page)).toHaveCount(0);
  const run = frag.addPhoto();
  await expectRequestTab(page, run.requestId);
  const st = await r2state(page);
  expect(st.tabs).toHaveLength(before + 1);
  expect(st.activeTab).toBe(before);
  expect(st.request).toEqual({ id: run.requestId, host: "frag", mode: "pick", accepts: ["image/*"] });
  expect(st.activePath).toBe("netting://shared/");
  expect(st.tabs[before]!.request).toBe(run.requestId);
  await expect(tabOf(page, run.requestId)).toHaveCount(1);
  await expect(reqBar(page)).toBeVisible();
  await expect(reqBar(page)).toContainText("Opened from Frag");
  await expect(reqBar(page)).toHaveAttribute("data-request-id", run.requestId);
  await expect(reqAccepts(page)).toHaveText("Accepts: image/* · select one, then Open in Frag");
  await expect(reqSelection(page)).toHaveText("Nothing selected");
  await expect(reqOpen(page)).toHaveText("Open in Frag");
  await expect(reqOpen(page)).toBeDisabled();
  await expect(reqCancel(page)).toHaveText("Cancel");
  // the bar sits above the columns
  const bar = (await reqBar(page).boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual((await page.getByTestId("col-files").boundingBox())!.y + 1);
  expect(bar.y + bar.height).toBeLessThanOrEqual((await page.getByTestId("col-open").boundingBox())!.y + 1);
  // no second page, no picker dialog, and the old picker URL for a pick request is the normal app
  expect(context.pages()).toHaveLength(1);
  await expect(picker(page)).toHaveCount(0);
  const other = await context.newPage();
  await other.goto(pickerPath(AGENT_URL, run.requestId));
  await expect(other.getByTestId("titlebar")).toBeVisible();
  await expect(other.getByTestId("picker")).toHaveCount(0);
  await expect(other.getByTestId("picker-done")).toHaveCount(0);
  await expect(other.getByTestId("picker-gone")).toHaveCount(0);
  await other.close();
  await reqCancel(page).click();
  expect(await settled(run.result)).toEqual({ requestId: run.requestId, status: "cancelled" });
});

test("the bar names what each host accepts; Collide lists its globs, Shatter says any file", async ({ page }) => {
  await openMain(page);
  const collide = host("collide");
  const shatter = host("shatter");
  await collide.register();
  await shatter.register();
  const a = collide.openFromJolt();
  await expectRequestTab(page, a.requestId);
  await expect(reqAccepts(page)).toHaveText("Accepts: text/markdown, image/png · select one, then Open in Collide");
  await expect(reqBar(page)).toContainText("Opened from Collide");
  const b = shatter.openFile();
  await expectRequestTab(page, b.requestId);
  await expect(reqAccepts(page)).toHaveText("Accepts: any file · select one, then Open in Shatter");
  await expect(reqBar(page)).toContainText("Opened from Shatter");
  await reqCancel(page).click();
  await expectRequestTab(page, a.requestId);
  await reqCancel(page).click();
  await settled(a.result);
  await settled(b.result);
});

test("PickRequest.start opens the tab at a Shared path or a This PC folder; no start is the Shared root", async ({ page }) => {
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const dir = uniq("t8");
  await core.mkdirp(`/T8/${dir}`);
  const a = frag.addPhoto({ start: `/T8/${dir}` });
  await expectRequestTab(page, a.requestId);
  await expect.poll(async () => (await r2state(page)).activePath).toBe(`netting://shared/T8/${dir}`);
  const b = frag.addPhoto({ start: "pc-1:/Documents" });
  await expectRequestTab(page, b.requestId);
  await expect.poll(async () => (await r2state(page)).activePath).toBe("pc-1:/Documents");
  const c = frag.addPhoto();
  await expectRequestTab(page, c.requestId);
  await expect.poll(async () => (await r2state(page)).activePath).toBe("netting://shared/");
  const d = frag.addPhoto({ start: "/T8/no-such-folder-" + dir });
  await expectRequestTab(page, d.requestId);
  await expect.poll(async () => (await r2state(page)).activePath).toBe("netting://shared/");
  for (const r of [a, b, c, d]) await agentCall(AGENT_URL, "POST", `/v1/jolt/requests/${r.requestId}/result`, { requestId: r.requestId, status: "cancelled" });
});

test("a request already in the queue when Jolt opens gets its tab", async ({ page }) => {
  const frag = host("frag");
  await frag.register();
  const run = frag.addPhoto();
  await expect.poll(async () => ((await agentCall(AGENT_URL, "GET", "/v1/jolt/requests")).json.requests as unknown[]).length).toBe(1);
  await openMain(page);
  await expectRequestTab(page, run.requestId);
  await expect(reqBar(page)).toContainText("Opened from Frag");
  await reqCancel(page).click();
  await settled(run.result);
});

test("files the host does not accept are dimmed but selectable, folders never; Open in stays disabled for them (list and grid)", async ({ page }) => {
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const f = await mixedFolder(frag);
  const run = frag.addPhoto({ start: f.folder });
  await expectRequestTab(page, run.requestId);
  await expect(rowOf(page, f.md.name)).toHaveAttribute("data-accepted", "false");
  await expect(rowOf(page, f.png.name)).toHaveAttribute("data-accepted", "true");
  await expect(rowOf(page, "sub")).not.toHaveAttribute("data-accepted", "false");
  expect(await rowOf(page, f.md.name).evaluate((el) => Number(getComputedStyle(el.querySelector("td")!).opacity))).toBeLessThan(0.6);
  expect(await rowOf(page, f.png.name).evaluate((el) => Number(getComputedStyle(el.querySelector("td")!).opacity))).toBe(1);
  // dimmed but selectable
  await rowOf(page, f.md.name).locator("td").first().click();
  await expect(rowOf(page, f.md.name)).toHaveAttribute("aria-selected", "true");
  await expect(reqSelection(page)).toHaveText(`${f.md.name} · Frag can't open this type`);
  await expect(reqOpen(page)).toBeDisabled();
  await expect(openInHost(page)).toBeDisabled();
  await reqOpen(page).dispatchEvent("click");
  expect(await stillWaiting(run.result)).toBe(true);
  // grid view
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  const tiles = page.getByTestId("grid-item");
  await expect(tiles.filter({ hasText: f.md.name })).toHaveAttribute("data-accepted", "false");
  await expect(tiles.filter({ hasText: f.png.name })).toHaveAttribute("data-accepted", "true");
  await expect(tiles.filter({ hasText: "sub" })).not.toHaveAttribute("data-accepted", "false");
  // a folder still opens in the request tab and the request stays
  await tiles.filter({ hasText: "sub" }).click();
  await expect.poll(async () => (await r2state(page)).activePath).toBe(`netting://shared/${f.folder.slice(1)}/sub`);
  expect((await r2state(page)).request?.id).toBe(run.requestId);
  await reqCancel(page).click();
  await settled(run.result);
});

test("an accepted file: 2 clicks (select, Open in Frag) return item + readable localPath, close the tab and log it", async ({ page }) => {
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const f = await mixedFolder(frag);
  const tabsBefore = (await r2state(page)).tabs.length;
  const run = frag.addPhoto({ start: f.folder });
  await expectRequestTab(page, run.requestId);
  const clicks = await countClicks(page);
  await rowOf(page, f.png.name).locator("td").first().click();
  await expect(reqSelection(page)).toHaveText(f.png.name);
  await expect(reqOpen(page)).toBeEnabled();
  // the Open pane: Open in Frag replaces "Open in Collide to edit"
  await expect(openInHost(page)).toHaveText("Open in Frag");
  await expect(openInHost(page)).toBeEnabled();
  await expect(page.getByRole("button", { name: "Open in Collide to edit" })).toHaveCount(0);
  await reqOpen(page).click();
  expect(clicks.count()).toBe(2);
  const res = await settled(run.result);
  expect(res.status).toBe("ok");
  expect(res.requestId).toBe(run.requestId);
  expect(res.items).toHaveLength(1);
  expect(res.items![0]).toMatchObject({ kind: "item", item: { id: f.png.id, name: f.png.name, scope: "shared", path: f.png.path } });
  expect(existsSync(res.localPath!)).toBe(true);
  expect(new Uint8Array(readFileSync(res.localPath!))).toEqual(PNG_BYTES);
  await expect(reqBar(page)).toHaveCount(0);
  expect((await r2state(page)).tabs).toHaveLength(tabsBefore);
  expect((await r2state(page)).request).toBeNull();
  expect((await callLog(AGENT_URL)).find((e) => e.action === "pick")).toMatchObject({ app: "frag", itemId: f.png.id, outcome: "ok" });
  // back in a plain tab: no Open in Frag anywhere, the editor button is back
  await expect(openInHost(page)).toHaveCount(0);
});

test("the foot button of Open answers too; a double press sends one answer and no page error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const f = await mixedFolder(frag);
  const run = frag.addPhoto({ start: f.folder });
  await expectRequestTab(page, run.requestId);
  await rowOf(page, f.png2.name).locator("td").first().click();
  await expect(openInHost(page)).toBeEnabled();
  await openInHost(page).dblclick();
  const res = await settled(run.result);
  expect(res.items![0]).toMatchObject({ kind: "item", item: { id: f.png2.id } });
  expect((await callLog(AGENT_URL)).filter((e) => e.action === "pick")).toHaveLength(1);
  await expect(reqBar(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("outside a request there is no Open in anywhere; Open in Collide to edit is back", async ({ page }) => {
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const f = await mixedFolder(frag);
  const run = frag.addPhoto({ start: f.folder });
  await expectRequestTab(page, run.requestId);
  // another tab of the same window has no request: no bar, no Open in, no dimming
  await page.getByRole("button", { name: "New tab" }).click();
  expect((await r2state(page)).request).toBeNull();
  await expect(reqBar(page)).toHaveCount(0);
  await expect(page.locator('[data-accepted]')).toHaveCount(0);
  await tabOf(page, run.requestId).click();
  await expect(reqBar(page)).toBeVisible();
  await expect(page.locator('tr[data-accepted="false"]')).toHaveCount(1);
  await reqCancel(page).click();
  await settled(run.result);
  // a plain tab: select the note, the editor button is there, Open in <Host> is not
  await page.goto(APP_PATH);
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
  await expect(reqBar(page)).toHaveCount(0);
  await expect(openInHost(page)).toHaveCount(0);
  expect((await r2state(page)).request).toBeNull();
});

test("Cancel and the tab's ✕ both answer cancelled and close the tab", async ({ page }) => {
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const base = (await r2state(page)).tabs.length;
  const a = frag.addPhoto();
  await expectRequestTab(page, a.requestId);
  await reqCancel(page).click();
  expect(await settled(a.result)).toEqual({ requestId: a.requestId, status: "cancelled" });
  await expect(tabOf(page, a.requestId)).toHaveCount(0);
  expect((await r2state(page)).tabs).toHaveLength(base);
  await expect(reqBar(page)).toHaveCount(0);
  const b = frag.addPhoto();
  await expectRequestTab(page, b.requestId);
  await tabOf(page, b.requestId).getByRole("button", { name: "Close tab" }).click();
  expect(await settled(b.result)).toEqual({ requestId: b.requestId, status: "cancelled" });
  expect((await r2state(page)).tabs).toHaveLength(base);
  expect((await r2state(page)).request).toBeNull();
  expect(((await agentCall(AGENT_URL, "GET", "/v1/jolt/requests")).json.requests as unknown[])).toEqual([]);
});

test("a request closed by the host (jolt.pick.closed) closes its tab", async ({ page }) => {
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const base = (await r2state(page)).tabs.length;
  const run = frag.addPhoto();
  await expectRequestTab(page, run.requestId);
  await agentCall(AGENT_URL, "POST", "/v1/jolt/test/reset", {});
  await expect(tabOf(page, run.requestId)).toHaveCount(0);
  await expect.poll(async () => (await r2state(page)).tabs.length).toBe(base);
  await expect(reqBar(page)).toHaveCount(0);
  expect((await settled(run.result)).status).toBe("cancelled");
});

test("several requests: one tab and bar each; switching tabs switches the bar; answering one leaves the other", async ({ page }) => {
  await openMain(page);
  const frag = host("frag");
  const collide = host("collide");
  await frag.register();
  await collide.register();
  const f = await mixedFolder(frag);
  const a = frag.addPhoto({ start: f.folder });
  await expectRequestTab(page, a.requestId);
  const b = collide.openFromJolt({ start: f.folder });
  await expectRequestTab(page, b.requestId);
  await expect(page.locator("[role=tab][data-request-id]")).toHaveCount(2);
  await expect(reqBar(page)).toContainText("Opened from Collide");
  await expect(reqBar(page)).toHaveAttribute("data-request-id", b.requestId);
  expect((await r2state(page)).request).toMatchObject({ id: b.requestId, host: "collide" });
  // Collide accepts markdown and PNG: the note is accepted here, dimmed for Frag
  await expect(rowOf(page, f.md.name)).toHaveAttribute("data-accepted", "true");
  await tabOf(page, a.requestId).click();
  await expect(reqBar(page)).toContainText("Opened from Frag");
  expect((await r2state(page)).request).toMatchObject({ id: a.requestId, host: "frag" });
  await expect(rowOf(page, f.md.name)).toHaveAttribute("data-accepted", "false");
  await rowOf(page, f.png.name).locator("td").first().click();
  await reqOpen(page).click();
  expect((await settled(a.result)).items![0]).toMatchObject({ item: { id: f.png.id } });
  await expect(tabOf(page, a.requestId)).toHaveCount(0);
  await expect(tabOf(page, b.requestId)).toHaveCount(1);
  expect(await stillWaiting(b.result)).toBe(true);
  await expectRequestTab(page, b.requestId);
  await reqCancel(page).click();
  expect((await settled(b.result)).status).toBe("cancelled");
});

test("multiple: Open in is enabled only when every selected file is accepted; all selected come back", async ({ page }) => {
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const f = await mixedFolder(frag);
  const run = frag.addPhoto({ start: f.folder, multiple: true });
  await expectRequestTab(page, run.requestId);
  await rowOf(page, f.png.name).locator("td").first().click();
  await rowOf(page, f.md.name).locator("td").first().click({ modifiers: ["Control"] });
  await expect(reqSelection(page)).toContainText("Frag can't open this type");
  await expect(reqOpen(page)).toBeDisabled();
  await rowOf(page, f.md.name).locator("td").first().click({ modifiers: ["Control"] });
  await rowOf(page, f.png2.name).locator("td").first().click({ modifiers: ["Control"] });
  await expect(reqOpen(page)).toBeEnabled();
  await reqOpen(page).click();
  const res = await settled(run.result);
  expect(res.status).toBe("ok");
  expect(res.items!.map((i) => (i as { item: { id: string } }).item.id).sort()).toEqual([f.png.id, f.png2.id].sort());
});

test("a folder cannot be sent: Open in stays disabled with a folder selected", async ({ page }) => {
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const f = await mixedFolder(frag);
  const run = frag.addPhoto({ start: f.folder });
  await expectRequestTab(page, run.requestId);
  await rowOf(page, "sub").locator("td").first().click({ modifiers: ["Control"] });
  await expect(reqOpen(page)).toBeDisabled();
  await reqOpen(page).dispatchEvent("click");
  expect(await stillWaiting(run.result)).toBe(true);
  await reqCancel(page).click();
  await settled(run.result);
});

test("clips: a clean accepted clip in the Clipboard column gets Open in <Host>; a stub, a type the host refuses, a request without the clipboard source never do", async ({ page }) => {
  await agentClips.clear();
  await openMain(page);
  const shatter = host("shatter");
  const frag = host("frag");
  const collide = host("collide");
  for (const h of [shatter, frag, collide]) await h.register();
  const text = mkClip({ content: `${uniq("clip")} synthetic text`, ageMin: 1 });
  const img = mkClip({ type: "image", ageMin: 2 });
  const md = mkClip({ type: "markdown", content: "# synthetic", ageMin: 3 });
  const masked = maskedStub({ ageMin: 4 });
  const blocked = blockedStub("os-private", { ageMin: 5 });
  await seed(text, img, md, masked, blocked);
  const clip = (id: string) => page.locator(`[data-testid="clip-row"][data-clip-id="${id}"]`);
  // no request: never
  await clip(text.id).click();
  await expect(clipOpenIn(page)).toHaveCount(0);
  // Shatter: any file, clipboard source
  const s = shatter.openFile();
  await expectRequestTab(page, s.requestId);
  await clip(masked.id).click();
  await expect(page.getByTestId("clip-action-delete")).toBeVisible();
  await expect(clipOpenIn(page)).toHaveCount(0);
  await clip(blocked.id).click();
  await expect(clipOpenIn(page)).toHaveCount(0);
  await clip(text.id).click();
  await expect(clipOpenIn(page)).toHaveText("Open in Shatter");
  await expect(clipOpenIn(page)).toBeEnabled();
  await clipOpenIn(page).click();
  const res = await settled(s.result);
  expect(res.items![0]).toMatchObject({ kind: "clip", clip: { id: text.id, content: text.content } });
  expect(JSON.stringify(res)).not.toMatch(new RegExp(`${masked.id}|${blocked.id}`));
  expect(res.localPath).toBeUndefined();
  await expect(reqBar(page)).toHaveCount(0);
  // Frag: images only; the text and markdown clips are not accepted, the image is
  const g = frag.addPhoto();
  await expectRequestTab(page, g.requestId);
  await clip(text.id).click();
  await expect(clipOpenIn(page)).toHaveCount(0);
  await clip(md.id).click();
  await expect(clipOpenIn(page)).toHaveCount(0);
  await clip(img.id).click();
  await expect(clipOpenIn(page)).toHaveText("Open in Frag");
  await clipOpenIn(page).click();
  const res2 = await settled(g.result);
  expect(res2.items![0]).toMatchObject({ kind: "clip", clip: { id: img.id } });
  expect(new Uint8Array(readFileSync(res2.localPath!))).toEqual(PNG_BYTES);
  // Collide: accepts markdown but its sources do not list the clipboard
  const c = collide.openFromJolt();
  await expectRequestTab(page, c.requestId);
  await clip(md.id).click();
  await expect(clipOpenIn(page)).toHaveCount(0);
  await reqCancel(page).click();
  await settled(c.result);
  await agentClips.clear();
});

test("a masked stub can never be returned: the Agent refuses it and the request stays open", async ({ page }) => {
  await agentClips.clear();
  await openMain(page);
  const shatter = host("shatter");
  await shatter.register();
  const masked = maskedStub({ ageMin: 1 });
  await seed(masked);
  const run = shatter.openFile();
  await expectRequestTab(page, run.requestId);
  const forged = await agentCall(AGENT_URL, "POST", `/v1/jolt/requests/${run.requestId}/result`, { requestId: run.requestId, status: "ok", items: [{ kind: "clip", clip: masked }] });
  expect(forged.status).toBe(403);
  expect(forged.json.error?.code ?? forged.json.code).toBe("clip_refused");
  expect(await stillWaiting(run.result)).toBe(true);
  await expect(reqBar(page)).toBeVisible();
  await reqCancel(page).click();
  await settled(run.result);
  await agentClips.clear();
});

test("an unregistered app is 401 and nothing is queued or opened; a registered one gets a tab", async ({ page }) => {
  await openMain(page);
  const base = (await r2state(page)).tabs.length;
  const stranger = createReferenceHost("frag", { agentUrl: AGENT_URL });
  await expect(stranger.startPick().result).rejects.toBeInstanceOf(JoltUnauthorized);
  expect((await agentCall(AGENT_URL, "GET", "/v1/jolt/requests")).json.requests).toEqual([]);
  await page.waitForTimeout(500);
  expect((await r2state(page)).tabs).toHaveLength(base);
  await stranger.register();
  const run = stranger.startPick();
  await expectRequestTab(page, run.requestId);
  await reqCancel(page).click();
  expect((await settled(run.result)).status).toBe("cancelled");
});

test("phone viewport: the bar fits 390 px with Open in and Cancel in reach, no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openMain(page);
  const frag = host("frag");
  await frag.register();
  const run = frag.addPhoto();
  await expectRequestTab(page, run.requestId);
  await expect(reqOpen(page)).toBeVisible();
  await expect(reqCancel(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await reqCancel(page).click();
  await settled(run.result);
});

// ---- what T8 kept: approval prompt, grants; then R2-3: Save here (the Save picker window is gone) ----

test("registration needs approval in the main window: Allow issues the token, Deny refuses", async ({ page }) => {
  await liveMode(AGENT_URL, "prompt");
  await page.goto(APP_PATH);
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });
  const frag = host("frag");
  const reg = frag.register();
  const prompt = page.getByTestId("approval-prompt");
  await expect(prompt).toBeVisible();
  await expect(prompt).toHaveAttribute("role", "dialog");
  await expect(prompt).toHaveAttribute("data-app", "frag");
  await expect(prompt).toHaveAccessibleName("Allow Frag to use Jolt?");
  await expect(page.getByTestId("approval-grants")).toContainText("/T8");
  await page.getByTestId("approval-allow").click();
  const r = await settled(reg);
  expect(r.app).toBe("frag");
  expect(r.token.length).toBeGreaterThanOrEqual(16);
  await expect(prompt).toHaveCount(0);

  const shatter = host("shatter");
  const denied = shatter.register();
  denied.catch(() => undefined);
  await expect(prompt).toHaveAttribute("data-app", "shatter");
  await page.getByTestId("approval-deny").click();
  const err = await denied.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(JoltForbidden);
  expect((err as JoltForbidden).code).toBe("registration_denied");
  await expect(prompt).toHaveCount(0);
});


// ---- R2-3: Save here (test/R2-3-CONTRACT.md). A save request opens a tab with the orange bar; no picker window or page. ----

const folderOf = async (dir: string) => {
  const folder = `/T8/${dir}`;
  await core.mkdirp(`${folder}/sub`);
  return folder;
};
const intoText = async (page: Page) => `Saving into ${(await page.getByTestId("address-title").innerText()).trim()}`;
const saveHost = async () => {
  const collide = host("collide");
  await collide.register();
  return collide;
};

test("a save request opens a tab in front with the Save here bar: host, name, Save here, Cancel; no picker page or window; the hook says save", async ({ page, context }) => {
  await openMain(page);
  const collide = await saveHost();
  const before = (await r2state(page)).tabs.length;
  const name = `${uniq("snip")}.png`;
  const run = collide.saveSnip({ name, bytes: PNG_BYTES });
  await expectSaveTab(page, run.requestId);
  const st = await r2state(page);
  expect(st.tabs).toHaveLength(before + 1);
  expect(st.activeTab).toBe(before);
  expect(st.request).toEqual({ id: run.requestId, host: "collide", mode: "save", accepts: [] });
  expect(st.tabs[before]!.request).toBe(run.requestId);
  await expect(tabOf(page, run.requestId)).toHaveCount(1);
  await expect(reqBar(page)).toContainText("Save from Collide");
  await expect(reqBar(page)).not.toContainText("Opened from");
  await expect(reqBar(page)).toHaveAttribute("data-request-id", run.requestId);
  await expect(reqBar(page)).toHaveAttribute("data-host", "collide");
  await expect(reqName(page)).toHaveValue(name);
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveCount(1);
  await expect(reqSave(page)).toHaveText("Save here");
  await expect(reqSave(page)).toBeEnabled();
  await expect(reqCancel(page)).toHaveText("Cancel");
  await expect(reqReason(page)).toHaveCount(0);
  await expect(page.getByTestId("req-selection")).toHaveText(await intoText(page));
  // no Open in <Host> of any kind, nothing dimmed
  await expect(reqOpen(page)).toHaveCount(0);
  await expect(openInHost(page)).toHaveCount(0);
  await expect(page.getByTestId("col-files").locator("[data-accepted]")).toHaveCount(0);
  // the bar sits above the columns
  const bar = (await reqBar(page).boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual((await page.getByTestId("col-files").boundingBox())!.y + 1);
  expect(bar.y + bar.height).toBeLessThanOrEqual((await page.getByTestId("col-open").boundingBox())!.y + 1);
  // no second page, no picker dialog; the old picker URL is the normal app
  expect(context.pages()).toHaveLength(1);
  await expect(picker(page)).toHaveCount(0);
  const other = await context.newPage();
  await other.goto(pickerPath(AGENT_URL, run.requestId));
  await expect(other.getByTestId("titlebar")).toBeVisible();
  for (const id of ["picker", "picker-done", "picker-gone", "picker-title", "picker-select"]) await expect(other.getByTestId(id)).toHaveCount(0);
  await other.close();
  await reqCancel(page).click();
  expect(await settled(run.result)).toEqual({ requestId: run.requestId, status: "cancelled" });
});

test("no start: the tab opens in Shared /Inbox (made when missing); one click on Save here saves there and returns the Item", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const name = `${uniq("snip")}.png`;
  const tabsBefore = (await r2state(page)).tabs.length;
  const run = collide.saveSnip({ name, bytes: PNG_BYTES });
  await expectSaveTab(page, run.requestId);
  await expect.poll(async () => (await r2state(page)).activePath).toBe("netting://shared/Inbox");
  expect(await core.stat("/Inbox")).not.toBeNull();
  await expect(page.getByTestId("req-selection")).toHaveText("Saving into Inbox");
  const clicks = await countClicks(page);
  await reqSave(page).click();
  expect(clicks.count()).toBe(1);
  const res = await settled(run.result);
  expect(res.status).toBe("ok");
  expect(res.requestId).toBe(run.requestId);
  expect(res.items).toHaveLength(1);
  expect(res.items![0]).toMatchObject({ kind: "item", item: { scope: "shared", name, path: `/Inbox/${name}`, sourceApp: "collide", size: PNG_BYTES.length } });
  expect(await core.bytes(`/Inbox/${name}`)).toEqual(PNG_BYTES);
  await expect(reqBar(page)).toHaveCount(0);
  expect((await r2state(page)).tabs).toHaveLength(tabsBefore);
  expect((await r2state(page)).request).toBeNull();
  expect((await callLog(AGENT_URL)).find((e) => e.action === "save")).toMatchObject({ app: "collide", outcome: "ok" });
});

test("start opens the tab at a Shared folder; browsing into a subfolder saves THERE (the folder on screen); the typed name wins; Enter in the name field saves", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const dir = uniq("t8");
  const folder = await folderOf(dir);
  const run = collide.saveSnip({ name: "suggested.png", bytes: PNG_BYTES }, { start: folder });
  await expectSaveTab(page, run.requestId);
  await expect.poll(async () => (await r2state(page)).activePath).toBe(`netting://shared/T8/${dir}`);
  await expect(page.getByTestId("req-selection")).toHaveText(await intoText(page));
  await cell(row(page, "sub"), "name").click();
  await expect.poll(async () => (await r2state(page)).activePath).toBe(`netting://shared/T8/${dir}/sub`);
  await expect(page.getByTestId("req-selection")).toHaveText("Saving into sub");
  await expect(reqSave(page)).toBeEnabled();
  const typed = `${uniq("typed")}.png`;
  await reqName(page).fill(typed);
  await reqName(page).press("Enter");
  const res = await settled(run.result);
  expect(res.items![0]).toMatchObject({ kind: "item", item: { scope: "shared", name: typed, path: `${folder}/sub/${typed}`, sourceApp: "collide" } });
  expect(await core.bytes(`${folder}/sub/${typed}`)).toEqual(PNG_BYTES);
  expect(await core.stat(`${folder}/suggested.png`)).toBeNull();
  expect(await core.stat(`${folder}/${typed}`)).toBeNull();
});

test("a start that does not exist opens the Shared root", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const run = collide.saveSnip({ name: "x.png", bytes: PNG_BYTES }, { start: `/T8/no-such-${uniq("f")}` });
  await expectSaveTab(page, run.requestId);
  await expect.poll(async () => (await r2state(page)).activePath).toBe("netting://shared/");
  await expect(page.getByTestId("req-selection")).toHaveText("Saving into Shared · Netting");
  await reqCancel(page).click();
  await settled(run.result);
});

test("This PC: a start of pc-1:/<folder> saves into that folder of this PC, with the host's bytes and the Item of the file", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const root = await localRootOf(AGENT_URL);
  const pc = makePcDir(root, "r23");
  pc.mkdir("inner");
  const run = collide.saveSnip({ name: "pc.png", bytes: PNG_BYTES }, { start: pc.shown() });
  await expectSaveTab(page, run.requestId);
  await expect.poll(async () => (await stateT4(page)).activePath).toBe(pc.shown());
  await expect(reqSave(page)).toBeEnabled();
  await cell(row(page, "inner"), "name").click();
  await expect.poll(async () => (await stateT4(page)).activePath).toBe(pc.shown("inner"));
  const typed = `${uniq("pc")}.png`;
  await reqName(page).fill(typed);
  await reqSave(page).click();
  const res = await settled(run.result);
  expect(res.status).toBe("ok");
  const item = (res.items![0] as { item: { scope: string; name: string; path: string; sourceApp: string } }).item;
  expect(item).toMatchObject({ scope: "local", name: typed, path: join(pc.abs, "inner", typed), sourceApp: "collide" });
  expect(new Uint8Array(readFileSync(item.path))).toEqual(PNG_BYTES);
  expect(existsSync(join(pc.abs, typed))).toBe(false);
});

test("a taken name gets ' (2)' then ' (3)'; nothing is overwritten (Shared and This PC)", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const dir = uniq("t8");
  const folder = await folderOf(dir);
  const name = `${uniq("dup")}.png`;
  await core.put(`${folder}/${name}`, "original bytes");
  const names: string[] = [];
  for (let i = 0; i < 2; i++) {
    const run = collide.saveSnip({ name, bytes: PNG_BYTES }, { start: folder });
    await expectSaveTab(page, run.requestId);
    await expect(reqName(page)).toHaveValue(name);
    await reqSave(page).click();
    const res = await settled(run.result);
    names.push((res.items![0] as { item: { name: string; path: string } }).item.name);
  }
  expect(names).toEqual([name.replace(/\.png$/, " (2).png"), name.replace(/\.png$/, " (3).png")]);
  expect(await core.text(`${folder}/${name}`)).toBe("original bytes");
  expect(await core.bytes(`${folder}/${names[0]}`)).toEqual(PNG_BYTES);
  // This PC
  const pc = makePcDir(await localRootOf(AGENT_URL), "r23dup");
  pc.write("same.png", "keep me");
  const run = collide.saveSnip({ name: "same.png", bytes: PNG_BYTES }, { start: pc.shown() });
  await expectSaveTab(page, run.requestId);
  await reqSave(page).click();
  const res = await settled(run.result);
  expect((res.items![0] as { item: { path: string } }).item.path).toBe(join(pc.abs, "same (2).png"));
  expect(readFileSync(join(pc.abs, "same.png"), "utf8")).toBe("keep me");
});

test("Save here is disabled, with a reason, on Other devices, inside a .jolt and a .zip, and while Shared is offline; it comes back when the folder allows it", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const dir = uniq("t8");
  const folder = await folderOf(dir);
  await core.put(`${folder}/pack.jolt`, sessionFixture() as Uint8Array);
  await core.put(`${folder}/plain.zip`, zip([{ path: "a.txt", data: "a" }]));
  const run = collide.saveSnip({ name: "x.png", bytes: PNG_BYTES }, { start: folder });
  await expectSaveTab(page, run.requestId);
  await expect(reqSave(page)).toBeEnabled();
  const disabledWith = async (re: RegExp) => {
    await expect(reqSave(page)).toBeDisabled();
    await expect(reqReason(page)).toBeVisible();
    await expect(reqReason(page)).toHaveText(re);
  };
  // inside a .jolt (and one level down) and a .zip
  await cell(row(page, "pack.jolt"), "name").click();
  await expect.poll(async () => (await r2state(page)).activePath).toBe(`netting://shared/T8/${dir}/pack.jolt`);
  await disabledWith(/\.jolt or \.zip/i);
  await reqName(page).press("Enter");
  expect(await stillWaiting(run.result)).toBe(true);
  await cell(row(page, "content"), "name").click();
  await disabledWith(/\.jolt or \.zip/i);
  await page.getByRole("button", { name: "Up one level" }).click();
  await page.getByRole("button", { name: "Up one level" }).click();
  await expect.poll(async () => (await r2state(page)).activePath).toBe(`netting://shared/T8/${dir}`);
  await expect(reqSave(page)).toBeEnabled();
  await expect(reqReason(page)).toHaveCount(0);
  await cell(row(page, "plain.zip"), "name").click();
  await expect.poll(async () => (await r2state(page)).activePath).toBe(`netting://shared/T8/${dir}/plain.zip`);
  await disabledWith(/\.jolt or \.zip/i);
  await page.getByRole("button", { name: "Up one level" }).click();
  await expect(reqSave(page)).toBeEnabled();
  // Other devices
  await sideRow(page, "devices", "pc-2").click();
  await expect.poll(async () => (await r2state(page)).activePath).toBe("pc-2:/");
  await disabledWith(/another device/i);
  await reqName(page).press("Enter");
  expect(await stillWaiting(run.result)).toBe(true);
  // back to Shared
  await sideRow(page, "shared", "T8").click();
  await expect(reqSave(page)).toBeEnabled();
  // Shared offline
  await sideRow(page, "shared", "T8").click();
  await control("core/stop");
  try {
    await expect(page.getByTestId("netting-pill")).not.toHaveAttribute("data-state", "connected", { timeout: 20_000 });
    await disabledWith(/offline/i);
    await reqName(page).press("Enter");
    expect(await stillWaiting(run.result)).toBe(true);
  } finally {
    await control("core/start");
  }
  await expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 20_000 });
  await expect(reqSave(page)).toBeEnabled({ timeout: 20_000 });
  await expect(reqReason(page)).toHaveCount(0);
  await reqCancel(page).click();
  expect((await settled(run.result)).status).toBe("cancelled");
});

test("an empty or unsafe name disables Save here with a reason and sends nothing; a safe one enables it (T8 safeFileName)", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const folder = await folderOf(uniq("t8"));
  const run = collide.saveSnip({ name: "ok.png", bytes: PNG_BYTES }, { start: folder });
  await expectSaveTab(page, run.requestId);
  const bad = ["", "   ", ".", "..", "a/b.png", "a\\b.png", "x:y.png", "a*b.png", 'a"b.png', "a<b.png", "a|b.png", "a?b.png", "name.", "name ", "con.txt", "NUL", "com1.log", "a\u0001b.png", "a​b.png", "a‮b.png"];
  for (const nm of bad) {
    await reqName(page).fill(nm);
    await expect(reqSave(page), JSON.stringify(nm)).toBeDisabled();
    await expect(reqReason(page), JSON.stringify(nm)).toHaveText(/name/i);
    await reqName(page).press("Enter");
  }
  expect(await stillWaiting(run.result)).toBe(true);
  expect(await core.names(folder)).toEqual(["sub"]);
  for (const nm of ["snip (2).png", "console.txt", "com10.txt", "a.b.txt", "Résumé.md"]) {
    await reqName(page).fill(nm);
    await expect(reqSave(page), nm).toBeEnabled();
    await expect(reqReason(page)).toHaveCount(0);
  }
  await reqName(page).fill("fine.png");
  await reqSave(page).click();
  expect((await settled(run.result)).status).toBe("ok");
  expect(await core.names(folder)).toContain("fine.png");
});

test("Cancel, the tab's ✕ and a host-side close all end the save; nothing is written; the window closing is not a cancel", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const folder = await folderOf(uniq("t8"));
  const base = (await r2state(page)).tabs.length;
  const a = collide.saveSnip({ name: "a.png", bytes: PNG_BYTES }, { start: folder });
  await expectSaveTab(page, a.requestId);
  await reqCancel(page).click();
  expect(await settled(a.result)).toEqual({ requestId: a.requestId, status: "cancelled" });
  await expect(tabOf(page, a.requestId)).toHaveCount(0);
  const b = collide.saveSnip({ name: "b.png", bytes: PNG_BYTES }, { start: folder });
  await expectSaveTab(page, b.requestId);
  await tabOf(page, b.requestId).getByRole("button", { name: "Close tab" }).click();
  expect(await settled(b.result)).toEqual({ requestId: b.requestId, status: "cancelled" });
  expect((await r2state(page)).request).toBeNull();
  const c = collide.saveSnip({ name: "c.png", bytes: PNG_BYTES }, { start: folder });
  await expectSaveTab(page, c.requestId);
  await agentCall(AGENT_URL, "POST", "/v1/jolt/test/reset", {});
  await expect(tabOf(page, c.requestId)).toHaveCount(0);
  expect((await settled(c.result)).status).toBe("cancelled");
  await expect.poll(async () => (await r2state(page)).tabs.length).toBe(base);
  await expect(reqBar(page)).toHaveCount(0);
  expect(await core.names(folder)).toEqual(["sub"]);
  expect((await callLog(AGENT_URL)).filter((e) => e.action === "save" && e.outcome === "ok")).toEqual([]);
});

test("a double press on Save here sends one answer: one file, no ' (2)', no page error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openMain(page);
  const collide = await saveHost();
  const folder = await folderOf(uniq("t8"));
  const run = collide.saveSnip({ name: "once.png", bytes: PNG_BYTES }, { start: folder });
  await expectSaveTab(page, run.requestId);
  await reqSave(page).dblclick().catch(() => undefined);
  expect((await settled(run.result)).status).toBe("ok");
  await page.waitForTimeout(500);
  expect([...(await core.names(folder))].sort()).toEqual(["once.png", "sub"]);
  expect(errors).toEqual([]);
  expect((await callLog(AGENT_URL)).filter((e) => e.action === "save")).toHaveLength(1);
});

test("a save and a pick side by side: one tab and bar each; switching tabs switches the bar, the hook and the buttons; answering one leaves the other", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const frag = host("frag");
  await frag.register();
  const folder = await folderOf(uniq("t8"));
  const s = collide.saveSnip({ name: "s.png", bytes: PNG_BYTES }, { start: folder });
  await expectSaveTab(page, s.requestId);
  const p = frag.addPhoto();
  await expectRequestTab(page, p.requestId);
  await expect(reqBar(page)).toContainText("Opened from Frag");
  expect((await r2state(page)).request).toMatchObject({ mode: "pick", host: "frag" });
  await expect(reqSave(page)).toHaveCount(0);
  await expect(reqName(page)).toHaveCount(0);
  await expect(reqOpen(page)).toBeVisible();
  await tabOf(page, s.requestId).click();
  await expect(reqBar(page)).toContainText("Save from Collide");
  expect((await r2state(page)).request).toMatchObject({ id: s.requestId, mode: "save", host: "collide" });
  await expect(reqOpen(page)).toHaveCount(0);
  await expect(openInHost(page)).toHaveCount(0);
  await reqSave(page).click();
  expect((await settled(s.result)).status).toBe("ok");
  await expectRequestTab(page, p.requestId);
  await expect(reqBar(page)).toContainText("Opened from Frag");
  await reqCancel(page).click();
  expect((await settled(p.result)).status).toBe("cancelled");
});

test("clips: a save tab never offers Open in <Host> on a clip", async ({ page }) => {
  await agentClips.clear();
  await openMain(page);
  const collide = await saveHost();
  const text = mkClip({ content: `${uniq("clip")} synthetic text`, ageMin: 1 });
  const img = mkClip({ type: "image", ageMin: 2 });
  await seed(text, img);
  const run = collide.saveSnip({ name: "c.png", bytes: PNG_BYTES });
  await expectSaveTab(page, run.requestId);
  for (const c of [text, img]) {
    await page.locator(`[data-testid="clip-row"][data-clip-id="${c.id}"]`).click();
    await expect(clipOpenIn(page)).toHaveCount(0);
  }
  await reqCancel(page).click();
  await settled(run.result);
  await agentClips.clear();
});

test("grants and J8 are unchanged: Save here works in a folder the host has no grant for and shows no key-file warning, whatever the name; put there is still refused", async ({ page }) => {
  await openMain(page);
  const collide = await saveHost();
  const folder = `/${uniq("R23-nogrant")}`;
  await core.mkdirp(folder);
  const before = (await stateT4(page)).keyfileLog.length;
  for (const name of [".env", "id_rsa", "server.pem", "backup.key"]) {
    const run = collide.saveSnip({ name, bytes: "synthetic placeholder, not a key", mime: "text/plain" }, { start: folder });
    await expectSaveTab(page, run.requestId);
    await expect(reqSave(page)).toBeEnabled();
    await reqSave(page).click();
    const res = await settled(run.result);
    expect(res.status).toBe("ok");
    expect((res.items![0] as { item: { path: string } }).item.path).toBe(`${folder}/${name}`);
    await expect(keyDialog(page)).toHaveCount(0);
  }
  expect((await stateT4(page)).keyfileLog).toHaveLength(before);
  const err = await collide.client.put({ blob: PNG_BYTES, name: "p.png", scope: "shared", folder }).then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(JoltForbidden);
});

test("a save already in the queue when Jolt opens gets its tab", async ({ page }) => {
  const collide = await saveHost();
  const folder = await folderOf(uniq("t8"));
  const run = collide.saveSnip({ name: "queued.png", bytes: PNG_BYTES }, { start: folder });
  await expect.poll(async () => ((await agentCall(AGENT_URL, "GET", "/v1/jolt/requests")).json.requests as unknown[]).length).toBe(1);
  await openMain(page);
  await expectSaveTab(page, run.requestId);
  await expect(reqName(page)).toHaveValue("queued.png");
  await reqSave(page).click();
  expect((await settled(run.result)).status).toBe("ok");
});

test("phone viewport: the save bar fits 390 px with the name, Save here and Cancel in reach, no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openMain(page);
  const collide = await saveHost();
  const run = collide.saveSnip({ name: "phone.png", bytes: PNG_BYTES });
  await expectSaveTab(page, run.requestId);
  await expect(reqName(page)).toBeVisible();
  await expect(reqSave(page)).toBeVisible();
  await expect(reqCancel(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const loc of [reqName(page), reqSave(page), reqCancel(page)]) {
    const b = (await loc.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(391);
  }
  await reqCancel(page).click();
  await settled(run.result);
});

test("put to a folder the app was not granted is refused and writes nothing", async () => {
  const frag = host("frag");
  await frag.register();
  const name = `${uniq("deny")}.png`;
  const err = await frag.client.put({ blob: PNG_BYTES, name, scope: "shared", folder: "/Elsewhere" }).then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(JoltForbidden);
  expect((err as JoltForbidden).code).toBe("not_granted");
  expect(await core.stat(`/Elsewhere/${name}`)).toBeNull();
  await expect(frag.client.put({ blob: "x", name: "a.txt", scope: "local" })).rejects.toBeInstanceOf(JoltForbidden);
});

