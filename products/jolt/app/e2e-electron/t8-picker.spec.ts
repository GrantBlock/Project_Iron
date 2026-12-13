// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { coreClient, uniq } from "../e2e/fakes-control";
import { PNG_BYTES, agentCall, callLog, cancelBtn, cardNamed, cardNames, cards, countClicks, liveMode, pendingRequests, picker, pickerTitle, selectBtn, settled, tab, tabNames } from "../e2e/t8-helpers";
import { blockedStub, maskedStub, mkClip } from "../e2e/t6-helpers";
import { createReferenceHost } from "../test/reference-host/host";
import { JoltForbidden, JoltUnauthorized, createJoltClient } from "../../client/src/index";
import { launch } from "./launch";

// T8 acceptance (Lydia, written before the app): the Picker in Electron with the in-process fakes (`xvfb-run -a pnpm e2e:electron`).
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

/** The picker window of a request: the page whose address carries picker=<id>. */
async function pickerPage(app: ElectronApplication, requestId: string): Promise<Page> {
  let found: Page | undefined;
  await expect.poll(() => {
    found = app.windows().find((w) => w.url().includes(`picker=${encodeURIComponent(requestId)}`) || w.url().includes(`picker=${requestId}`));
    return found !== undefined;
  }, { timeout: 10_000 }).toBe(true);
  await expect(picker(found!)).toBeVisible();
  return found!;
}
/** Title and always-on-top of the BrowserWindow that shows the request. */
const windowInfo = (app: ElectronApplication, requestId: string) =>
  app.evaluate(({ BrowserWindow }, id) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(id));
    return w ? { title: w.getTitle(), alwaysOnTop: w.isAlwaysOnTop(), parentless: w.getParentWindow() === null } : null;
  }, requestId);
const windowCount = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

test("pick opens a separate always-on-top window titled for the host and purpose; tabs limited to sources; only images", async () => {
  const { app, urls, close } = await startWithFakes();
  try {
    const dir = uniq("t8");
    const frag = createReferenceHost("frag", { agentUrl: urls.agent, grants: GRANTS });
    await frag.register();
    const png = `${dir}.png`;
    const md = `${dir}.md`;
    await frag.client.put({ blob: PNG_BYTES, name: png, scope: "shared", folder: `/T8/${dir}` });
    await frag.client.put({ blob: "# note", name: md, scope: "shared", folder: `/T8/${dir}` });
    const before = await windowCount(app);
    const run = frag.addPhoto();
    const win = await pickerPage(app, run.requestId);
    expect(await windowCount(app)).toBe(before + 1);
    const info = await windowInfo(app, run.requestId);
    expect(info).toMatchObject({ title: "Jolt — choose for Frag: Add photo", alwaysOnTop: true });
    await expect(pickerTitle(win)).toHaveText("Jolt — choose for Frag: Add photo");
    expect(await tabNames(win)).toEqual(["Recent", "Clipboard", "Local", "Shared"]);
    await expect(cardNamed(win, png)).toBeVisible();
    await expect(cardNamed(win, md)).toHaveCount(0);
    expect((await cardNames(win)).every((n) => /\.(png|jpe?g)$/i.test(n))).toBe(true);
    await win.keyboard.press("Escape");
    await settled(run.result);

    const run2 = frag.addPhoto({ sources: ["clipboard", "shared"] });
    const win2 = await pickerPage(app, run2.requestId);
    expect(await tabNames(win2)).toEqual(["Clipboard", "Shared"]);
    // The Shared tab lists files under Shared, only images, with the PC and app.
    await tab(win2, "Shared").click();
    await expect(cardNamed(win2, png)).toBeVisible();
    for (const n of await cardNames(win2)) expect(n).not.toMatch(/\.md$/i);
    await win2.keyboard.press("Escape");
    await settled(run2.result);
  } finally {
    await close();
  }
});

test("a Shared file comes back in 2 clicks with a localPath that can be read; the log has app, action and item id", async () => {
  const { app, urls, close } = await startWithFakes();
  try {
    const dir = uniq("t8");
    const frag = createReferenceHost("frag", { agentUrl: urls.agent, grants: GRANTS });
    await frag.register();
    const name = `${dir}.png`;
    const item = await frag.client.put({ blob: PNG_BYTES, name, scope: "shared", folder: `/T8/${dir}` });
    const run = frag.addPhoto();
    const win = await pickerPage(app, run.requestId);
    const clicks_win = await countClicks(win);
    await cardNamed(win, name).click();
    await selectBtn(win).click();
    expect(clicks_win.count()).toBe(2);
    const res = await settled(run.result);
    expect(res.status).toBe("ok");
    expect(res.items![0]).toMatchObject({ kind: "item", item: { id: item.id, name, scope: "shared" } });
    expect(existsSync(res.localPath!)).toBe(true);
    expect(new Uint8Array(readFileSync(res.localPath!))).toEqual(PNG_BYTES);
    await expect.poll(() => windowInfo(app, run.requestId)).toBeNull(); // the window closed itself
    expect((await callLog(urls.agent)).find((e) => e.action === "pick")).toMatchObject({ app: "frag", itemId: item.id, outcome: "ok" });
  } finally {
    await close();
  }
});

test("a clip comes back in 2 clicks (text: in the clip; image: with a readable localPath); masked and blocked clips are never offered or returned", async () => {
  const { app, urls, close } = await startWithFakes();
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

    const run = shatter.openFile();
    const win = await pickerPage(app, run.requestId);
    await expect(tab(win, "Clipboard")).toHaveAttribute("aria-pressed", "true");
    await expect(cards(win)).toHaveCount(2);
    expect(await win.content()).not.toContain(masked.id);
    expect(await win.content()).not.toContain(blocked.id);
    const clicks_win = await countClicks(win);
    await cards(win).filter({ has: win.locator(`xpath=self::*[@data-item-id='${text.id}']`) }).click();
    await selectBtn(win).click();
    expect(clicks_win.count()).toBe(2);
    const res = await settled(run.result);
    expect(res.items![0]).toMatchObject({ kind: "clip", clip: { id: text.id, content: text.content } });
    expect(JSON.stringify(res)).not.toMatch(new RegExp(`${masked.id}|${blocked.id}`));

    const run2 = shatter.openFile();
    const win2 = await pickerPage(app, run2.requestId);
    const clicks_win2 = await countClicks(win2);
    await win2.locator(`[data-testid="picker-card"][data-item-id="${img.id}"]`).click();
    await selectBtn(win2).click();
    expect(clicks_win2.count()).toBe(2);
    const res2 = await settled(run2.result);
    expect(res2.items![0]).toMatchObject({ kind: "clip", clip: { id: img.id } });
    expect(new Uint8Array(readFileSync(res2.localPath!))).toEqual(PNG_BYTES);

    // list() never returns them either.
    const listed = await shatter.client.list({ type: "clip" });
    expect(listed.some((c) => (c as { id: string }).id === masked.id || (c as { id: string }).id === blocked.id)).toBe(false);
  } finally {
    await close();
  }
});

test("Esc cancels with {status:'cancelled'}; closing the window cancels too; the window goes away", async () => {
  const { app, urls, close } = await startWithFakes();
  try {
    const frag = createReferenceHost("frag", { agentUrl: urls.agent, grants: GRANTS });
    await frag.register();
    const a = frag.addPhoto();
    const wa = await pickerPage(app, a.requestId);
    await wa.keyboard.press("Escape");
    expect(await settled(a.result)).toEqual({ requestId: a.requestId, status: "cancelled" });
    await expect.poll(() => windowInfo(app, a.requestId)).toBeNull();
    const b = frag.addPhoto();
    const wb = await pickerPage(app, b.requestId);
    await cancelBtn(wb).click();
    expect(await settled(b.result)).toEqual({ requestId: b.requestId, status: "cancelled" });
    const c = frag.addPhoto();
    await pickerPage(app, c.requestId);
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(id))?.close(), c.requestId);
    expect(await settled(c.result)).toEqual({ requestId: c.requestId, status: "cancelled" });
    expect(await pendingRequests(urls.agent)).toEqual([]);
  } finally {
    await close();
  }
});

test("an unregistered app is 401 and no window opens; a registered one gets one", async () => {
  const { app, urls, close } = await startWithFakes();
  try {
    const before = await windowCount(app);
    const stranger = createReferenceHost("frag", { agentUrl: urls.agent });
    await expect(stranger.startPick().result).rejects.toBeInstanceOf(JoltUnauthorized);
    const forged = createJoltClient({ baseUrl: urls.agent, token: "f".repeat(32), app: "frag", backoffMs: 1 });
    await expect(forged.pick({ purpose: "Add photo", accept: ["image/*"], sources: ["recent"] })).rejects.toBeInstanceOf(JoltUnauthorized);
    await new Promise((r) => setTimeout(r, 600));
    expect(await windowCount(app)).toBe(before);
    expect(await pendingRequests(urls.agent)).toEqual([]);
    await stranger.register();
    const run = stranger.startPick();
    await pickerPage(app, run.requestId);
    expect(await windowCount(app)).toBe(before + 1);
    await agentCall(urls.agent, "POST", "/v1/jolt/test/reset", {});
    await settled(run.result);
  } finally {
    await close();
  }
});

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

test("Save picker writes to Shared and returns the Item; Local with another name works; core has the bytes", async () => {
  const { app, urls, core, close } = await startWithFakes();
  try {
    const collide = createReferenceHost("collide", { agentUrl: urls.agent, grants: GRANTS });
    await collide.register();
    const name = `${uniq("snip")}.png`;
    const run = collide.saveSnip({ name, bytes: PNG_BYTES });
    const win = await pickerPage(app, run.requestId);
    expect(await windowInfo(app, run.requestId)).toMatchObject({ title: "Jolt — save for Collide: Save snip", alwaysOnTop: true });
    await expect(win.getByTestId("picker-name")).toHaveValue(name);
    await selectBtn(win).click();
    const res = await settled(run.result);
    expect(res.status).toBe("ok");
    expect(res.items![0]).toMatchObject({ kind: "item", item: { scope: "shared", name, path: `/Inbox/${name}`, sourceApp: "collide" } });
    expect(await core.bytes(`/Inbox/${name}`)).toEqual(PNG_BYTES);

    const typed = `${uniq("local")}.png`;
    const run2 = collide.saveSnip({ name: "suggested.png", bytes: PNG_BYTES });
    const win2 = await pickerPage(app, run2.requestId);
    await win2.getByTestId("picker-dest").getByRole("button", { name: "Local", exact: true }).click();
    await win2.getByTestId("picker-name").fill(typed);
    await selectBtn(win2).click();
    const res2 = await settled(run2.result);
    const item = (res2.items![0] as { item: { scope: string; path: string } }).item;
    expect(item.scope).toBe("local");
    expect(item.path).toBe(join(urls.localRoot, "Jolt", typed));
    expect(new Uint8Array(readFileSync(item.path))).toEqual(PNG_BYTES);
  } finally {
    await close();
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

test("Jolt not running: the Agent keeps the request; when Jolt starts its picker window opens", async () => {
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
    const win = await pickerPage(l.app, run.requestId);
    await expect(pickerTitle(win)).toHaveText("Jolt — choose for Frag: Add photo");
    await win.keyboard.press("Escape");
    expect((await settled(run.result)).status).toBe("cancelled");
  } finally {
    await l?.close();
    await fagent.stop();
    await fcore.stop();
  }
});
