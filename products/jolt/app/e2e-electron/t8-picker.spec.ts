// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { coreClient, uniq } from "../e2e/fakes-control";
import { PNG_BYTES, agentCall, callLog, clipOpenIn, liveMode, pendingRequests, r2state, reqAccepts, reqBar, reqCancel, reqName, reqOpen, reqReason, reqSave, rowOf, settled, stillWaiting, tabOf } from "../e2e/t8-helpers";
import { blockedStub, maskedStub, mkClip } from "../e2e/t6-helpers";
import { createReferenceHost } from "../test/reference-host/host";
import { JoltForbidden, JoltUnauthorized, createJoltClient } from "../../client/src/index";
import { launch } from "./launch";

// R2-2 acceptance (Lydia, written before the app; Grant-approved change, tickets/T13.md, not a weakening): a pick request opens a tab
// in the one main window (no picker window); R2-3 does the same for a save request ("Save here", test/R2-3-CONTRACT.md); the approval
// prompt, grants and put stay T8's.
// Contract: test/R2-2-CONTRACT.md. (was: the Picker in Electron with the in-process fakes (`xvfb-run -a pnpm e2e:electron`).
// Contract: test/T8-CONTRACT.md. The host runs in this Node process (reference host + client kit) and talks to the fake Agent
// over HTTP; Jolt opens a separate always-on-top BrowserWindow per request. No new main-process hook is needed: windows are found
// through Electron's own BrowserWindow API and Playwright's `app.windows()`.

type Main = { fakes: { core: { url: string }; agent: { url: string; capture(clip: unknown, blob?: Uint8Array): unknown; localRoot: string } } };
const GRANTS = [{ scope: "shared" as const, folder: "/T8" }];

const hooked = (page: Page) => page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
const connected = (page: Page) => expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });

async function start(env: Record<string, string> = { JOLT_FAKES: "1" }) {
  const l = await launch({ env });
  const page = await l.app.firstWindow();
  await hooked(page);
  await connected(page);
  return { ...l, page };
}
async function startWithFakes() {
  const s = await start();
  const urls = await s.app.evaluate(() => {
    const f = (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes;
    return { core: f.core.url, agent: f.agent.url, localRoot: f.agent.localRoot };
  });
  await liveMode(urls.agent);
  return { ...s, urls, core: coreClient(urls.core) };
}
async function capture(app: ElectronApplication, clip: unknown, blob?: Uint8Array): Promise<void> {
  await app.evaluate(async (_e, a) => {
    const m = (globalThis as unknown as { __joltMain: Main }).__joltMain;
    await m.fakes.agent.capture(a.clip, a.b64 === undefined ? undefined : new Uint8Array(Buffer.from(a.b64, "base64")));
  }, { clip, b64: blob === undefined ? undefined : Buffer.from(blob).toString("base64") });
}

/** The one main window's request tab: waits for the request to be in front. */
const inFront = (page: Page, id: string) => expect.poll(async () => (await r2state(page)).request?.id, { timeout: 10_000 }).toBe(id);
const windowCount = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
const mainWindowState = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]!;
    return { visible: w.isVisible(), minimized: w.isMinimized(), title: w.getTitle(), count: BrowserWindow.getAllWindows().length };
  });
const pickerUrls = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.getURL()).filter((u) => u.includes("picker=")));

test("a pick request opens a tab in the one main window with the bar; hidden or minimized, the window comes back; no picker window", async () => {
  const { app, page, urls, close } = await startWithFakes();
  try {
    const dir = uniq("t8");
    const frag = createReferenceHost("frag", { agentUrl: urls.agent, grants: GRANTS });
    await frag.register();
    const png = `${dir}.png`;
    await frag.client.put({ blob: PNG_BYTES, name: png, scope: "shared", folder: `/T8/${dir}` });
    await frag.client.put({ blob: "# note", name: `${dir}.md`, scope: "shared", folder: `/T8/${dir}` });
    const before = await windowCount(app);
    const tabs0 = (await r2state(page)).tabs.length;
    // hide the window (as the tray does), then ask
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide());
    const run = frag.addPhoto({ start: `/T8/${dir}` });
    await inFront(page, run.requestId);
    expect(await windowCount(app)).toBe(before);
    expect(await pickerUrls(app)).toEqual([]);
    expect((await mainWindowState(app)).visible).toBe(true);
    const st = await r2state(page);
    expect(st.tabs).toHaveLength(tabs0 + 1);
    expect(st.request).toEqual({ id: run.requestId, host: "frag", mode: "pick", accepts: ["image/*"] });
    expect(st.activePath).toBe(`netting://shared/T8/${dir}`);
    await expect(reqBar(page)).toContainText("Opened from Frag");
    await expect(reqAccepts(page)).toHaveText("Accepts: image/* · select one, then Open in Frag");
    await expect(rowOf(page, `${dir}.md`)).toHaveAttribute("data-accepted", "false");
    await expect(rowOf(page, png)).toHaveAttribute("data-accepted", "true");
    await reqCancel(page).click();
    await settled(run.result);
    // minimized
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.minimize());
    const run2 = frag.addPhoto();
    await inFront(page, run2.requestId);
    expect((await mainWindowState(app)).minimized).toBe(false);
    expect((await mainWindowState(app)).count).toBe(before);
    await reqCancel(page).click();
    await settled(run2.result);
  } finally {
    await close();
  }
});

test("a Shared file comes back in 2 clicks with a localPath that can be read; the tab closes; the log has app, action and item id", async () => {
  const { app, page, urls, close } = await startWithFakes();
  try {
    const dir = uniq("t8");
    const frag = createReferenceHost("frag", { agentUrl: urls.agent, grants: GRANTS });
    await frag.register();
    const name = `${dir}.png`;
    const item = await frag.client.put({ blob: PNG_BYTES, name, scope: "shared", folder: `/T8/${dir}` });
    const tabs0 = (await r2state(page)).tabs.length;
    const run = frag.addPhoto({ start: `/T8/${dir}` });
    await inFront(page, run.requestId);
    await rowOf(page, name).locator("td").first().click();
    await expect(reqOpen(page)).toBeEnabled();
    await reqOpen(page).click();
    const res = await settled(run.result);
    expect(res.status).toBe("ok");
    expect(res.items![0]).toMatchObject({ kind: "item", item: { id: item.id, name, scope: "shared" } });
    expect(existsSync(res.localPath!)).toBe(true);
    expect(new Uint8Array(readFileSync(res.localPath!))).toEqual(PNG_BYTES);
    await expect(reqBar(page)).toHaveCount(0);
    expect((await r2state(page)).tabs).toHaveLength(tabs0);
    expect(await windowCount(app)).toBe(1);
    expect((await callLog(urls.agent)).find((e) => e.action === "pick")).toMatchObject({ app: "frag", itemId: item.id, outcome: "ok" });
  } finally {
    await close();
  }
});

test("a file the host does not accept cannot be sent; a folder cannot either", async () => {
  const { page, urls, close } = await startWithFakes();
  try {
    const dir = uniq("t8");
    const frag = createReferenceHost("frag", { agentUrl: urls.agent, grants: GRANTS });
    await frag.register();
    await frag.client.put({ blob: "# note", name: `${dir}.md`, scope: "shared", folder: `/T8/${dir}/sub` });
    await frag.client.put({ blob: "# note", name: `${dir}.md`, scope: "shared", folder: `/T8/${dir}` });
    const run = frag.addPhoto({ start: `/T8/${dir}` });
    await inFront(page, run.requestId);
    await rowOf(page, `${dir}.md`).locator("td").first().click();
    await expect(reqOpen(page)).toBeDisabled();
    await reqOpen(page).dispatchEvent("click");
    await rowOf(page, "sub").locator("td").first().click({ modifiers: ["Control"] });
    await expect(reqOpen(page)).toBeDisabled();
    await reqOpen(page).dispatchEvent("click");
    expect(await stillWaiting(run.result)).toBe(true);
    await reqCancel(page).click();
    await settled(run.result);
  } finally {
    await close();
  }
});

test("clips: a clean accepted clip comes back from the Clipboard column (text in the clip, image with a readable localPath); masked and blocked stubs never get Open in and are never returned", async () => {
  const { app, page, urls, close } = await startWithFakes();
  try {
    const shatter = createReferenceHost("shatter", { agentUrl: urls.agent });
    await shatter.register();
    const text = mkClip({ content: `${uniq("clip")} synthetic`, ageMin: 1 });
    const img = mkClip({ type: "image", ageMin: 2 });
    const masked = maskedStub({ ageMin: 3 });
    const blocked = blockedStub("app-denylist", { ageMin: 4 });
    await capture(app, text);
    await capture(app, img, PNG_BYTES);
    await capture(app, masked);
    await capture(app, blocked);
    const clip = (id: string) => page.locator(`[data-testid="clip-row"][data-clip-id="${id}"]`);
    await expect(clip(blocked.id)).toBeVisible();
    const run = shatter.openFile();
    await inFront(page, run.requestId);
    for (const id of [masked.id, blocked.id]) {
      await clip(id).click();
      await expect(clipOpenIn(page)).toHaveCount(0);
    }
    await clip(text.id).click();
    await expect(clipOpenIn(page)).toHaveText("Open in Shatter");
    await clipOpenIn(page).click();
    const res = await settled(run.result);
    expect(res.items![0]).toMatchObject({ kind: "clip", clip: { id: text.id, content: text.content } });
    expect(JSON.stringify(res)).not.toMatch(new RegExp(`${masked.id}|${blocked.id}`));

    const run2 = shatter.openFile();
    await inFront(page, run2.requestId);
    await clip(img.id).click();
    await clipOpenIn(page).click();
    const res2 = await settled(run2.result);
    expect(res2.items![0]).toMatchObject({ kind: "clip", clip: { id: img.id } });
    expect(new Uint8Array(readFileSync(res2.localPath!))).toEqual(PNG_BYTES);
    // a forged answer with a stub is refused by the Agent and the request stays
    const run3 = shatter.openFile();
    await inFront(page, run3.requestId);
    const forged = await agentCall(urls.agent, "POST", `/v1/jolt/requests/${run3.requestId}/result`, { requestId: run3.requestId, status: "ok", items: [{ kind: "clip", clip: masked }] });
    expect(forged.status).toBe(403);
    expect(await stillWaiting(run3.result)).toBe(true);
    await reqCancel(page).click();
    await settled(run3.result);
    const listed = await shatter.client.list({ type: "clip" });
    expect(listed.some((c) => (c as { id: string }).id === masked.id || (c as { id: string }).id === blocked.id)).toBe(false);
  } finally {
    await close();
  }
});

test("Cancel and the tab's ✕ answer cancelled and close the tab; a request closed by the host closes its tab", async () => {
  const { app, page, urls, close } = await startWithFakes();
  try {
    const frag = createReferenceHost("frag", { agentUrl: urls.agent, grants: GRANTS });
    await frag.register();
    const tabs0 = (await r2state(page)).tabs.length;
    const a = frag.addPhoto();
    await inFront(page, a.requestId);
    await reqCancel(page).click();
    expect(await settled(a.result)).toEqual({ requestId: a.requestId, status: "cancelled" });
    const b = frag.addPhoto();
    await inFront(page, b.requestId);
    await tabOf(page, b.requestId).getByRole("button", { name: "Close tab" }).click();
    expect(await settled(b.result)).toEqual({ requestId: b.requestId, status: "cancelled" });
    expect((await r2state(page)).tabs).toHaveLength(tabs0);
    const c = frag.addPhoto();
    await inFront(page, c.requestId);
    await agentCall(urls.agent, "POST", "/v1/jolt/test/reset", {});
    await expect(tabOf(page, c.requestId)).toHaveCount(0);
    expect((await settled(c.result)).status).toBe("cancelled");
    expect((await r2state(page)).tabs).toHaveLength(tabs0);
    expect(await pendingRequests(urls.agent)).toEqual([]);
    expect(await windowCount(app)).toBe(1);
  } finally {
    await close();
  }
});

test("several requests: a tab and a bar each in the same window", async () => {
  const { app, page, urls, close } = await startWithFakes();
  try {
    const frag = createReferenceHost("frag", { agentUrl: urls.agent, grants: GRANTS });
    const shatter = createReferenceHost("shatter", { agentUrl: urls.agent });
    await frag.register();
    await shatter.register();
    const a = frag.addPhoto();
    await inFront(page, a.requestId);
    const b = shatter.openFile();
    await inFront(page, b.requestId);
    await expect(reqBar(page)).toContainText("Opened from Shatter");
    await tabOf(page, a.requestId).click();
    await expect(reqBar(page)).toContainText("Opened from Frag");
    expect(await windowCount(app)).toBe(1);
    await reqCancel(page).click();
    await settled(a.result);
    await inFront(page, b.requestId);
    await reqCancel(page).click();
    await settled(b.result);
  } finally {
    await close();
  }
});

test("an unregistered app is 401, no tab and no window opens; a registered one gets a tab", async () => {
  const { app, page, urls, close } = await startWithFakes();
  try {
    const before = await windowCount(app);
    const tabs0 = (await r2state(page)).tabs.length;
    const stranger = createReferenceHost("frag", { agentUrl: urls.agent });
    await expect(stranger.startPick().result).rejects.toBeInstanceOf(JoltUnauthorized);
    const forged = createJoltClient({ baseUrl: urls.agent, token: "f".repeat(32), app: "frag", backoffMs: 1 });
    await expect(forged.pick({ purpose: "Add photo", accept: ["image/*"], sources: ["recent"] })).rejects.toBeInstanceOf(JoltUnauthorized);
    await new Promise((r) => setTimeout(r, 600));
    expect(await windowCount(app)).toBe(before);
    expect((await r2state(page)).tabs).toHaveLength(tabs0);
    expect(await pendingRequests(urls.agent)).toEqual([]);
    await stranger.register();
    const run = stranger.startPick();
    await inFront(page, run.requestId);
    expect(await windowCount(app)).toBe(before);
    await reqCancel(page).click();
    await settled(run.result);
  } finally {
    await close();
  }
});

test("Jolt not running: the Agent keeps the request; when Jolt starts, its tab opens in the main window", async () => {
  const { start: startCore } = await import("../test/fakes/fakeCore");
  const { start: startAgent } = await import("../test/fakes/fakeAgent");
  const fcore = await startCore({});
  const fagent = await startAgent({ coreUrl: fcore.url });
  let l: Awaited<ReturnType<typeof launch>> | undefined;
  try {
    await liveMode(fagent.url);
    const frag = createReferenceHost("frag", { agentUrl: fagent.url, grants: GRANTS });
    await frag.register();
    const run = frag.addPhoto();
    await expect.poll(async () => (await pendingRequests(fagent.url)).map((r) => r.requestId)).toEqual([run.requestId]);
    l = await launch({ env: { JOLT_AGENT_URL: fagent.url } });
    const page = await l.app.firstWindow();
    await hooked(page);
    await inFront(page, run.requestId);
    await expect(reqBar(page)).toContainText("Opened from Frag");
    expect(await windowCount(l.app)).toBe(1);
    expect(await pickerUrls(l.app)).toEqual([]);
    await reqCancel(page).click();
    expect((await settled(run.result)).status).toBe("cancelled");
  } finally {
    await l?.close();
    await fagent.stop();
    await fcore.stop();
  }
});

// ---- R2-3: Save here (no Save picker window) and T8 parts that stay: approval prompt, put grants, open ----

test("registration needs approval in the main window (Allow / Deny); the token is issued only after Allow", async () => {
  const { page, urls, close } = await startWithFakes();
  try {
    await liveMode(urls.agent, "prompt");
    const frag = createReferenceHost("frag", { agentUrl: urls.agent, grants: GRANTS });
    const reg = frag.register();
    const prompt = page.getByTestId("approval-prompt");
    await expect(prompt).toBeVisible();
    await expect(prompt).toHaveAccessibleName("Allow Frag to use Jolt?");
    await expect(page.getByTestId("approval-grants")).toContainText("/T8");
    expect(frag.client.token).toBeUndefined();
    await page.getByTestId("approval-allow").click();
    expect((await settled(reg)).app).toBe("frag");
    expect(frag.client.token).toBeTruthy();
    const shatter = createReferenceHost("shatter", { agentUrl: urls.agent });
    const denied = shatter.register();
    denied.catch(() => undefined);
    await expect(prompt).toHaveAttribute("data-app", "shatter");
    await page.getByTestId("approval-deny").click();
    await expect(denied).rejects.toBeInstanceOf(JoltForbidden);
    expect(shatter.client.token).toBeUndefined();
  } finally {
    await close();
  }
});


test("a save request opens a tab in the one main window (hidden: shown again); Save here in /Inbox writes the host's bytes and returns the Item; no picker window, no picker bridge", async () => {
  const { app, page, urls, core, close } = await startWithFakes();
  try {
    const collide = createReferenceHost("collide", { agentUrl: urls.agent, grants: GRANTS });
    await collide.register();
    const before = await windowCount(app);
    const tabs0 = (await r2state(page)).tabs.length;
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide());
    const name = `${uniq("snip")}.png`;
    const run = collide.saveSnip({ name, bytes: PNG_BYTES });
    await inFront(page, run.requestId);
    expect(await windowCount(app)).toBe(before);
    expect(await pickerUrls(app)).toEqual([]);
    expect((await mainWindowState(app)).visible).toBe(true);
    const st = await r2state(page);
    expect(st.tabs).toHaveLength(tabs0 + 1);
    expect(st.request).toEqual({ id: run.requestId, host: "collide", mode: "save", accepts: [] });
    expect(st.activePath).toBe("netting://shared/Inbox");
    await expect(reqBar(page)).toHaveAttribute("data-mode", "save");
    await expect(reqBar(page)).toContainText("Save from Collide");
    await expect(reqName(page)).toHaveValue(name);
    await expect(reqOpen(page)).toHaveCount(0);
    // the retired bridge: no window.jolt.picker, no picker page
    expect(await page.evaluate(() => Object.keys((window as unknown as { jolt: object }).jolt))).not.toContain("picker");
    await reqSave(page).click();
    const res = await settled(run.result);
    expect(res.status).toBe("ok");
    expect(res.items![0]).toMatchObject({ kind: "item", item: { scope: "shared", name, path: `/Inbox/${name}`, sourceApp: "collide" } });
    expect(await core.bytes(`/Inbox/${name}`)).toEqual(PNG_BYTES);
    await expect(reqBar(page)).toHaveCount(0);
    expect((await r2state(page)).tabs).toHaveLength(tabs0);
    expect(await windowCount(app)).toBe(1);
    expect((await callLog(urls.agent)).find((e) => e.action === "save")).toMatchObject({ app: "collide", outcome: "ok" });
  } finally {
    await close();
  }
});

test("Save here into a Shared subfolder and into a This PC folder; a taken name gets ' (2)'; the typed name wins", async () => {
  const { page, urls, core, close } = await startWithFakes();
  try {
    const collide = createReferenceHost("collide", { agentUrl: urls.agent, grants: GRANTS });
    await collide.register();
    const dir = uniq("t8");
    await core.mkdirp(`/T8/${dir}/sub`);
    const a = collide.saveSnip({ name: "suggested.png", bytes: PNG_BYTES }, { start: `/T8/${dir}` });
    await inFront(page, a.requestId);
    await rowOf(page, "sub").locator("td").first().click();
    await expect.poll(async () => (await r2state(page)).activePath).toBe(`netting://shared/T8/${dir}/sub`);
    const typed = `${uniq("typed")}.png`;
    await reqName(page).fill(typed);
    await reqSave(page).click();
    expect((await settled(a.result)).items![0]).toMatchObject({ item: { scope: "shared", path: `/T8/${dir}/sub/${typed}` } });
    expect(await core.bytes(`/T8/${dir}/sub/${typed}`)).toEqual(PNG_BYTES);
    // This PC
    const pcDir = uniq("r23pc");
    mkdirSync(join(urls.localRoot, pcDir), { recursive: true });
    writeFileSync(join(urls.localRoot, pcDir, "same.png"), "keep me");
    const b = collide.saveSnip({ name: "same.png", bytes: PNG_BYTES }, { start: `pc-1:/${pcDir}` });
    await inFront(page, b.requestId);
    await expect.poll(async () => (await r2state(page)).activePath).toBe(`pc-1:/${pcDir}`);
    await reqSave(page).click();
    const res = await settled(b.result);
    const item = (res.items![0] as { item: { scope: string; path: string } }).item;
    expect(item).toMatchObject({ scope: "local", path: join(urls.localRoot, pcDir, "same (2).png") });
    expect(new Uint8Array(readFileSync(item.path))).toEqual(PNG_BYTES);
    expect(readFileSync(join(urls.localRoot, pcDir, "same.png"), "utf8")).toBe("keep me");
  } finally {
    await close();
  }
});

test("Save here is disabled on Other devices and for an unsafe name; Cancel and the tab's ✕ answer cancelled and write nothing", async () => {
  const { page, urls, core, close } = await startWithFakes();
  try {
    const collide = createReferenceHost("collide", { agentUrl: urls.agent, grants: GRANTS });
    await collide.register();
    const dir = uniq("t8");
    await core.mkdirp(`/T8/${dir}`);
    const run = collide.saveSnip({ name: "x.png", bytes: PNG_BYTES }, { start: `/T8/${dir}` });
    await inFront(page, run.requestId);
    await page.locator('[data-testid="side-row"][data-section="devices"][data-name="pc-2"]').click();
    await expect.poll(async () => (await r2state(page)).activePath).toBe("pc-2:/");
    await expect(reqSave(page)).toBeDisabled();
    await expect(reqReason(page)).toHaveText(/another device/i);
    await reqName(page).press("Enter");
    for (const nm of ["", "a/b.png", "..", "con.txt", "a."]) {
      await reqName(page).fill(nm);
      await expect(reqSave(page)).toBeDisabled();
    }
    expect(await stillWaiting(run.result)).toBe(true);
    await reqCancel(page).click();
    expect(await settled(run.result)).toEqual({ requestId: run.requestId, status: "cancelled" });
    const run2 = collide.saveSnip({ name: "y.png", bytes: PNG_BYTES }, { start: `/T8/${dir}` });
    await inFront(page, run2.requestId);
    await tabOf(page, run2.requestId).getByRole("button", { name: "Close tab" }).click();
    expect((await settled(run2.result)).status).toBe("cancelled");
    expect(await core.names(`/T8/${dir}`)).toEqual([]);
  } finally {
    await close();
  }
});

test("security: the page may only name a name and a place; the main process refuses forged answers and writes nothing, and the request stays open", async () => {
  const { page, urls, core, close } = await startWithFakes();
  try {
    const collide = createReferenceHost("collide", { agentUrl: urls.agent, grants: GRANTS });
    await collide.register();
    const dir = uniq("t8");
    await core.mkdirp(`/T8/${dir}`);
    const run = collide.saveSnip({ name: "x.png", bytes: PNG_BYTES }, { start: `/T8/${dir}` });
    await inFront(page, run.requestId);
    const answer = (id: string, a: unknown) =>
      page.evaluate(async ([i, v]) => {
        try {
          await (window as unknown as { jolt: { hostApps: { answerRequest(id: string, a: unknown): Promise<void> } } }).jolt.hostApps.answerRequest(i as string, v);
          return "answered";
        } catch (e) {
          return `refused: ${e instanceof Error ? e.message : String(e)}`;
        }
      }, [id, a] as const);
    const forged: unknown[] = [
      { name: "../escape.png", loc: `/T8/${dir}` },
      { name: "con.txt", loc: `/T8/${dir}` },
      { name: "ok.png", loc: "/T8/../Elsewhere" },
      { name: "ok.png", loc: urls.localRoot },
      { name: "ok.png", loc: "pc-2:/Documents" },
      { name: "ok.png", loc: `/T8/${dir}/pack.jolt/content` },
      { name: "ok.png", loc: `/T8/no-such-${dir}` },
      { name: "ok.png", loc: `/T8/${dir}`, folder: "/Elsewhere" },
      [{ kind: "clip", id: "c1" }],
      "pc-1:/x",
    ];
    for (const f of forged) expect(await answer(run.requestId, f), JSON.stringify(f)).toMatch(/^refused/);
    expect(await answer("someone-else", { name: "ok.png", loc: `/T8/${dir}` })).toMatch(/^refused/);
    expect(await stillWaiting(run.result)).toBe(true);
    expect(await core.names(`/T8/${dir}`)).toEqual([]);
    expect(await core.stat("/Elsewhere/ok.png")).toBeNull();
    expect(existsSync(join(urls.localRoot, "ok.png"))).toBe(false);
    // the same call with a good answer works once
    expect(await answer(run.requestId, { name: "ok.png", loc: `/T8/${dir}` })).toBe("answered");
    expect((await settled(run.result)).status).toBe("ok");
    expect(await core.names(`/T8/${dir}`)).toEqual(["ok.png"]);
  } finally {
    await close();
  }
});

test("Jolt not running: a save kept by the Agent opens its tab in the main window when Jolt starts; Save here answers it", async () => {
  const { start: startCore } = await import("../test/fakes/fakeCore");
  const { start: startAgent } = await import("../test/fakes/fakeAgent");
  const fcore = await startCore({});
  const fagent = await startAgent({ coreUrl: fcore.url });
  let l: Awaited<ReturnType<typeof launch>> | undefined;
  try {
    await liveMode(fagent.url);
    const collide = createReferenceHost("collide", { agentUrl: fagent.url, grants: GRANTS });
    await collide.register();
    const run = collide.saveSnip({ name: "later.png", bytes: PNG_BYTES });
    await expect.poll(async () => (await pendingRequests(fagent.url)).map((r) => r.requestId)).toEqual([run.requestId]);
    l = await launch({ env: { JOLT_AGENT_URL: fagent.url } });
    const page = await l.app.firstWindow();
    await hooked(page);
    await inFront(page, run.requestId);
    await expect(reqBar(page)).toContainText("Save from Collide");
    expect(await windowCount(l.app)).toBe(1);
    expect(await pickerUrls(l.app)).toEqual([]);
    await expect(reqName(page)).toHaveValue("later.png");
    await reqSave(page).click();
    const res = await settled(run.result);
    expect(res.status).toBe("ok");
    expect(res.items![0]).toMatchObject({ item: { name: "later.png", path: "/Inbox/later.png" } });
  } finally {
    await l?.close();
    await fagent.stop();
    await fcore.stop();
  }
});

test("put with no UI works only inside what was granted; elsewhere it is refused and no window opens", async () => {
  const { app, urls, core, close } = await startWithFakes();
  try {
    const collide = createReferenceHost("collide", { agentUrl: urls.agent, grants: GRANTS });
    await collide.register();
    const before = await windowCount(app);
    const dir = uniq("t8");
    const ok = await collide.client.put({ blob: "# auto", name: "auto.md", scope: "shared", folder: `/T8/${dir}` });
    expect(ok.path).toBe(`/T8/${dir}/auto.md`);
    expect(await core.text(ok.path)).toBe("# auto");
    for (const folder of ["/Elsewhere", "/T8x", "/T8/../Elsewhere"]) {
      const e = await collide.client.put({ blob: "x", name: "no.md", scope: "shared", folder }).then(() => null, (x: unknown) => x);
      expect(e, folder).toBeInstanceOf(Error);
    }
    const e = await collide.client.put({ blob: "x", name: "no.md", scope: "shared", folder: "/Elsewhere" }).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(JoltForbidden);
    expect(await core.stat("/Elsewhere/no.md")).toBeNull();
    await expect(collide.client.put({ blob: "x", name: "no.md", scope: "local" })).rejects.toBeInstanceOf(JoltForbidden);
    expect(await windowCount(app)).toBe(before);
  } finally {
    await close();
  }
});


test("open brings the item to the main window: its folder is shown and it is selected", async () => {
  const { page, urls, close } = await startWithFakes();
  try {
    const collide = createReferenceHost("collide", { agentUrl: urls.agent, grants: GRANTS });
    await collide.register();
    const dir = uniq("t8");
    const name = `${uniq("open")}.md`;
    const item = await collide.client.put({ blob: "# open me", name, scope: "shared", folder: `/T8/${dir}` });
    await collide.client.open({ itemId: item.id });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __jolt: { state(): { activePath: string; selection: string[] } } }).__jolt.state())).toMatchObject({
      activePath: `netting://shared/T8/${dir}`,
      selection: [name],
    });
    expect((await callLog(urls.agent)).find((e) => e.action === "open")).toMatchObject({ app: "collide", itemId: item.id });
  } finally {
    await close();
  }
});

