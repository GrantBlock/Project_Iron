// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { AGENT_URL, APP_PATH, agentClips, core, uniq } from "./fakes-control";
import { PNG_BYTES, agentCall, callLog, cancelBtn, cardNamed, cardNames, cards, countClicks, liveMode, pickerPath, picker, pickerTitle, selectBtn, settled, stubMode, tab, tabNames } from "./t8-helpers";
import { mkClip, maskedStub, blockedStub, seed } from "./t6-helpers";
import { createReferenceHost } from "../test/reference-host/host";
import { JoltForbidden, JoltUnauthorized } from "../../client/src/index";

// T8 acceptance (Lydia, written before the app): the Picker and Save picker as a page of the browser build (`/?agent=…&picker=<id>`),
// the approval prompt in the main page. Contract: test/T8-CONTRACT.md. The same flows in the Electron window are in
// e2e-electron/t8-picker.spec.ts. Browser build only: the page talks to the fake Agent on :17811; the hosts run in this Node process.

const GRANTS = [{ scope: "shared" as const, folder: "/T8" }];
const host = (app: "collide" | "shatter" | "frag", grants = GRANTS) => createReferenceHost(app, { agentUrl: AGENT_URL, grants });

test.beforeEach(async () => {
  await liveMode(AGENT_URL);
});
test.afterAll(async () => {
  await stubMode(AGENT_URL);
});

async function openPicker(page: Page, requestId: string): Promise<void> {
  await page.goto(pickerPath(AGENT_URL, requestId));
  await expect(picker(page)).toBeVisible();
}

test("the title names the host and the purpose; tabs are exactly the allowed sources; only accepted types are shown", async ({ page }) => {
  const dir = uniq("t8");
  const frag = host("frag");
  await frag.register();
  const png = `${dir}.png`;
  const md = `${dir}.md`;
  await frag.client.put({ blob: PNG_BYTES, name: png, scope: "shared", folder: `/T8/${dir}` });
  await frag.client.put({ blob: "# note", name: md, scope: "shared", folder: `/T8/${dir}` });
  const run = frag.addPhoto();
  await openPicker(page, run.requestId);
  await expect(pickerTitle(page)).toHaveText("Jolt — choose for Frag: Add photo");
  await expect(page).toHaveTitle("Jolt — choose for Frag: Add photo");
  await expect(picker(page)).toHaveAttribute("role", "dialog");
  expect(await tabNames(page)).toEqual(["Recent", "Clipboard", "Local", "Shared"]);
  await expect(tab(page, "Recent")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("picker-accepts")).toContainText("image/*");
  // accept: image/* shows the picture and not the note
  await expect(cardNamed(page, png)).toBeVisible();
  await expect(cardNamed(page, md)).toHaveCount(0);
  await expect(cardNamed(page, png).getByTestId("picker-card-meta")).toHaveText(/^pc-1 · frag · .+$/);
  await page.keyboard.press("Escape");
  await settled(run.result);

  // sources limits the tabs
  const run2 = frag.addPhoto({ sources: ["clipboard", "shared"] });
  await openPicker(page, run2.requestId);
  expect(await tabNames(page)).toEqual(["Clipboard", "Shared"]);
  await expect(tab(page, "Clipboard")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await settled(run2.result);
});

test("a Shared file comes back in 2 clicks (item + Select) with a readable localPath; the call is logged without content", async ({ page }) => {
  const dir = uniq("t8");
  const frag = host("frag");
  await frag.register();
  const name = `${dir}.png`;
  const item = await frag.client.put({ blob: PNG_BYTES, name, scope: "shared", folder: `/T8/${dir}` });
  const run = frag.addPhoto();
  await openPicker(page, run.requestId);
  await expect(selectBtn(page)).toBeDisabled();
  await expect(page.getByTestId("picker-selection")).toHaveText("Nothing selected");
  const clicks_page = await countClicks(page);
  await cardNamed(page, name).click();
  await expect(cardNamed(page, name)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("picker-selection")).toHaveText(`${name} · Shared · from pc-1`);
  await expect(selectBtn(page)).toBeEnabled();
  await selectBtn(page).click();
  expect(clicks_page.count()).toBe(2);
  const res = await settled(run.result);
  expect(res.status).toBe("ok");
  expect(res.requestId).toBe(run.requestId);
  expect(res.items).toHaveLength(1);
  expect(res.items![0]).toMatchObject({ kind: "item", item: { id: item.id, name, scope: "shared", path: item.path } });
  expect(existsSync(res.localPath!)).toBe(true);
  expect(new Uint8Array(readFileSync(res.localPath!))).toEqual(PNG_BYTES);
  await expect(page.getByTestId("picker-done")).toHaveAttribute("data-status", "ok");
  await expect(picker(page)).toHaveCount(0);
  const entry = (await callLog(AGENT_URL)).find((e) => e.action === "pick");
  expect(entry).toMatchObject({ app: "frag", itemId: item.id, outcome: "ok" });
});

test("Enter selects the chosen item; a double-click selects at once", async ({ page }) => {
  const dir = uniq("t8");
  const frag = host("frag");
  await frag.register();
  const a = await frag.client.put({ blob: PNG_BYTES, name: `${dir}-a.png`, scope: "shared", folder: `/T8/${dir}` });
  const run = frag.addPhoto();
  await openPicker(page, run.requestId);
  await page.keyboard.press("Enter"); // nothing chosen: nothing happens
  await expect(picker(page)).toBeVisible();
  await cardNamed(page, a.name).click();
  await page.keyboard.press("Enter");
  expect(((await settled(run.result)).items![0] as { item: { id: string } }).item.id).toBe(a.id);

  const run2 = frag.addPhoto();
  await openPicker(page, run2.requestId);
  await cardNamed(page, a.name).dblclick();
  expect(((await settled(run2.result)).items![0] as { item: { id: string } }).item.id).toBe(a.id);
});

test("a clip comes back in 2 clicks; a masked or blocked clip never appears and is never returned", async ({ page }) => {
  await agentClips.clear();
  const shatter = host("shatter");
  await shatter.register();
  const text = mkClip({ content: `${uniq("clip")} synthetic text`, ageMin: 1 });
  const masked = maskedStub({ ageMin: 2 });
  const blocked = blockedStub("os-private", { ageMin: 3 });
  await seed(text, masked, blocked);
  const run = shatter.openFile();
  await openPicker(page, run.requestId);
  await expect(tab(page, "Clipboard")).toHaveAttribute("aria-pressed", "true");
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toHaveAttribute("data-item-id", text.id);
  await expect(cards(page).first()).toHaveAttribute("data-scope", "clip");
  expect(await page.content()).not.toContain(masked.id);
  expect(await page.content()).not.toContain(blocked.id);
  const clicks_page = await countClicks(page);
  await cards(page).first().click();
  await selectBtn(page).click();
  expect(clicks_page.count()).toBe(2);
  const res = await settled(run.result);
  expect(res.items![0]).toMatchObject({ kind: "clip", clip: { id: text.id, content: text.content } });
  expect(JSON.stringify(res)).not.toContain(masked.id);
  expect(res.localPath).toBeUndefined();
  await agentClips.clear();
});

test("an image clip: accept image/* shows it, a text clip is hidden; localPath holds the PNG", async ({ page }) => {
  await agentClips.clear();
  const frag = host("frag");
  await frag.register();
  const img = mkClip({ type: "image", ageMin: 1 });
  const txt = mkClip({ content: "synthetic text", ageMin: 2 });
  await seed(img, txt);
  const run = frag.addPhoto({ sources: ["clipboard"] });
  await openPicker(page, run.requestId);
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toHaveAttribute("data-item-id", img.id);
  await cards(page).first().click();
  await selectBtn(page).click();
  const res = await settled(run.result);
  expect(res.items![0]).toMatchObject({ kind: "clip", clip: { id: img.id } });
  expect(new Uint8Array(readFileSync(res.localPath!))).toEqual(PNG_BYTES);
  await agentClips.clear();
});

test("Esc and Cancel return {status:'cancelled'}; a request nobody holds any more says so", async ({ page }) => {
  const frag = host("frag");
  await frag.register();
  const a = frag.addPhoto();
  await openPicker(page, a.requestId);
  await page.keyboard.press("Escape");
  expect(await settled(a.result)).toEqual({ requestId: a.requestId, status: "cancelled" });
  await expect(page.getByTestId("picker-done")).toHaveAttribute("data-status", "cancelled");
  const b = frag.addPhoto();
  await openPicker(page, b.requestId);
  await cancelBtn(page).click();
  expect(await settled(b.result)).toEqual({ requestId: b.requestId, status: "cancelled" });
  await page.goto(pickerPath(AGENT_URL, "no-such-request"));
  await expect(page.getByTestId("picker-gone")).toBeVisible();
});

test("an unregistered app is 401 and nothing is queued; a registered one is accepted", async () => {
  const stranger = createReferenceHost("frag", { agentUrl: AGENT_URL });
  await expect(stranger.startPick().result).rejects.toBeInstanceOf(JoltUnauthorized);
  expect((await agentCall(AGENT_URL, "GET", "/v1/jolt/requests")).json.requests).toEqual([]);
  await stranger.register();
  const run = stranger.startPick();
  await expect.poll(async () => (await agentCall(AGENT_URL, "GET", "/v1/jolt/requests")).json.requests.length).toBe(1);
  await agentCall(AGENT_URL, "POST", "/v1/jolt/test/reset", {});
  expect((await settled(run.result)).status).toBe("cancelled");
});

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

test("Save picker: name field, Local / Shared destination, Save writes to Shared and returns the Item", async ({ page }) => {
  const collide = host("collide");
  await collide.register();
  const name = `${uniq("snip")}.png`;
  const run = collide.saveSnip({ name, bytes: PNG_BYTES });
  await openPicker(page, run.requestId);
  await expect(pickerTitle(page)).toHaveText("Jolt — save for Collide: Save snip");
  await expect(picker(page)).toHaveAttribute("data-mode", "save");
  await expect(page.getByTestId("picker-name")).toHaveValue(name);
  await expect(page.getByTestId("picker-sources")).toHaveCount(0);
  const dest = page.getByTestId("picker-dest");
  await expect(dest.getByRole("button", { name: "Shared", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dest.getByRole("button", { name: "Local", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(selectBtn(page)).toHaveText("Save");
  const clicks_page = await countClicks(page);
  await selectBtn(page).click();
  expect(clicks_page.count()).toBe(1);
  const res = await settled(run.result);
  expect(res.status).toBe("ok");
  const item = (res.items![0] as { kind: string; item: { scope: string; name: string; path: string; sourceApp: string; size: number } }).item;
  expect(item).toMatchObject({ scope: "shared", name, path: `/Inbox/${name}`, sourceApp: "collide", size: PNG_BYTES.length });
  expect(await core.bytes(`/Inbox/${name}`)).toEqual(PNG_BYTES);
});

test("Save picker: choose Local, rename, press Enter in the name field; Esc cancels", async ({ page }) => {
  const collide = host("collide");
  await collide.register();
  const root = ((await agentCall(AGENT_URL, "GET", "/v1/local/roots")).json.roots as { path: string }[])[0]!.path;
  const typed = `${uniq("typed")}.png`;
  const run = collide.saveSnip({ name: "suggested.png", bytes: PNG_BYTES });
  await openPicker(page, run.requestId);
  await page.getByTestId("picker-dest").getByRole("button", { name: "Local", exact: true }).click();
  await page.getByTestId("picker-name").fill(typed);
  await page.getByTestId("picker-name").press("Enter");
  const res = await settled(run.result);
  const item = (res.items![0] as { item: { scope: string; name: string; path: string } }).item;
  expect(item.scope).toBe("local");
  expect(item.name).toBe(typed);
  expect(item.path.startsWith(root)).toBe(true);
  expect(new Uint8Array(readFileSync(item.path))).toEqual(PNG_BYTES);

  const run2 = collide.saveSnip({ name: "never.png", bytes: PNG_BYTES });
  await openPicker(page, run2.requestId);
  await page.getByTestId("picker-name").fill("");
  await expect(selectBtn(page)).toBeDisabled();
  await page.keyboard.press("Escape");
  expect((await settled(run2.result)).status).toBe("cancelled");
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

test("phone viewport: the picker fits 390 px with Select and Cancel in reach, no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const dir = uniq("t8");
  const frag = host("frag");
  await frag.register();
  const it = await frag.client.put({ blob: PNG_BYTES, name: `${dir}.png`, scope: "shared", folder: `/T8/${dir}` });
  const run = frag.addPhoto();
  await openPicker(page, run.requestId);
  await expect(selectBtn(page)).toBeVisible();
  await expect(cancelBtn(page)).toBeVisible();
  await cardNamed(page, it.name).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await cancelBtn(page).click();
  await settled(run.result);
  expect(await cardNames(page)).toEqual([]);
});
