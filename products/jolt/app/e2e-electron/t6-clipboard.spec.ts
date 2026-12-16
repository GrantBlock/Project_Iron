// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { coreClient, uniq } from "../e2e/fakes-control";
import { PNG_B64, act, blockedStub, clipRow, clipRows, clipsState, leaks, maskedStub, mkClip, rowIds, sectionHeader, selectClip, synthSecret } from "../e2e/t6-helpers";
import { launch } from "./launch";

// T6 acceptance (Lydia, written before the app): the Clipboard panel in Electron with the in-process fakes
// (`xvfb-run -a pnpm e2e:electron`). Contract: test/T6-CONTRACT.md sections 3 and 4. What the app must provide:
//
//   window.jolt.clipboard (preload, section 4)       list, onChanged, content, write, delete, clear
//   __joltMain.lastClipboardWrite()                  JOLT_E2E only (unpackaged): what the main process last handed to Electron's
//                                                    clipboard: null, { kind: "text", text } or { kind: "image", mime: "image/png", base64 }
//   __joltMain.clipboardIpcLog()                     JOLT_E2E only: a copy of the log of every reply and every message the main process
//                                                    sent to the page on a `jolt:clipboard-*` channel: { channel, json }[] (json is the
//                                                    JSON text of exactly what crossed). The test reads it to prove that nothing of a masked
//                                                    clip but its stub crossed.
//   __joltMain.fakes.agent.capture(clip, blob?)      T2: the fake Agent's own capture.

type Main = {
  fakes: { core: { url: string }; agent: { url: string; capture(clip: unknown, blob?: Uint8Array): unknown } };
  lastClipboardWrite(): { kind: string; text?: string; mime?: string; base64?: string } | null;
  clipboardIpcLog(): { channel: string; json: string }[];
};
type Bridge = { clipboard: { content(id: string): Promise<unknown> } };

const hooked = (page: Page) => page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
const connected = (page: Page) => expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });

async function start() {
  const l = await launch({ env: { JOLT_FAKES: "1" } });
  const page = await l.app.firstWindow();
  await hooked(page);
  await connected(page);
  const urls = await l.app.evaluate(() => {
    const f = (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes;
    return { core: f.core.url, agent: f.agent.url };
  });
  // T7: the in-process fake core's seed pin would show under Pinned (T7-CONTRACT.md section 8); these specs start without pins.
  await fetch(`${urls.core}/v1/pins/pin-seed-1`, { method: "DELETE" });
  return { ...l, page, urls };
}

/** The fake Agent's capture, called in the main process (the clip is plain JSON; an image's blob goes over as base64). */
async function capture(app: ElectronApplication, clip: unknown, blobBase64?: string): Promise<void> {
  await app.evaluate(
    async (_electron, arg) => {
      const m = (globalThis as unknown as { __joltMain: Main }).__joltMain;
      await m.fakes.agent.capture(arg.clip, arg.b64 === undefined ? undefined : new Uint8Array(Buffer.from(arg.b64, "base64")));
    },
    { clip, b64: blobBase64 },
  );
}
const lastWrite = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __joltMain: Main }).__joltMain.lastClipboardWrite());
const ipcLog = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __joltMain: Main }).__joltMain.clipboardIpcLog());
const agentList = async (agent: string) => ((await (await fetch(`${agent}/v1/clips`)).json()) as { clips: { id: string }[] }).clips;

test("a capture shows within 1 s, newest first, under This PC", async () => {
  const { app, page, close } = await start();
  try {
    await expect(clipRows(page)).toHaveCount(0);
    await expect(sectionHeader(page, "pinned")).toHaveText("Pinned · on Netting · 0");
    const first = mkClip({ ageMin: 2, content: "first capture" });
    await capture(app, first);
    await expect(clipRow(page, first.id)).toBeVisible({ timeout: 1000 });
    const second = mkClip({ content: "second capture" });
    await capture(app, second);
    await expect(clipRow(page, second.id)).toBeVisible({ timeout: 1000 });
    expect(await rowIds(page)).toEqual([second.id, first.id]);
    await expect(clipRow(page, second.id).getByTestId("clip-text")).toHaveText("second capture");
    await expect(clipRow(page, second.id).getByTestId("clip-meta")).toHaveText(/^pc-1 · Other app\s+now$/);
    expect(await clipsState(page)).toEqual({ count: 2, filter: "all" });
  } finally {
    await close();
  }
});

test("Copy reaches the OS clipboard through the bridge: the clip's whole text, and an image's PNG bytes", async () => {
  const { app, page, close } = await start();
  try {
    const long = `${uniq("body")} ${"word ".repeat(80)}`;
    const text = mkClip({ ageMin: 1, content: long });
    const img = mkClip({ type: "image" });
    await capture(app, text);
    await capture(app, img, PNG_B64);
    await expect(clipRows(page)).toHaveCount(2);
    expect(await lastWrite(app)).toBeNull();

    await act(page, text.id, "Copy");
    await expect.poll(() => lastWrite(app)).toEqual({ kind: "text", text: long });
    await act(page, img.id, "Copy");
    await expect.poll(() => lastWrite(app)).toEqual({ kind: "image", mime: "image/png", base64: PNG_B64 });
  } finally {
    await close();
  }
});

test("a masked or blocked clip's content never crosses the bridge: only its stub does", async () => {
  const { app, page, close } = await start();
  try {
    const secret = synthSecret();
    const clean = mkClip({ ageMin: 1, content: "an ordinary note" });
    const cleanImg = mkClip({ ageMin: 2, type: "image" });
    // the T2 schema forbids content and a blobRef on a masked clip, but lets a preview through: a buggy Agent's leak
    const leaky = maskedStub({ ageMin: 3, preview: `leak ${secret}` });
    const blocked = blockedStub("os-private", { ageMin: 4 });
    await capture(app, clean);
    await capture(app, cleanImg, PNG_B64);
    await capture(app, leaky);
    await capture(app, blocked);
    await expect(clipRows(page)).toHaveCount(4);
    for (const id of [leaky.id, blocked.id]) {
      const row = await selectClip(page, id);
      await expect(row.getByTestId("clip-stub")).toHaveText(id === leaky.id ? "Blocked: looks like a key" : "Blocked: private");
      await expect(row.getByTestId("clip-text")).toHaveCount(0);
    }
    // a live capture of a stub as well
    const live = maskedStub({ preview: `live leak ${secret}` });
    await capture(app, live);
    await expect(clipRow(page, live.id)).toBeVisible({ timeout: 1000 });

    const log = await ipcLog(app);
    expect(log.length, "the clipboard channels carried the list and the live capture").toBeGreaterThan(0);
    expect(log.every((e) => e.channel.startsWith("jolt:clipboard-"))).toBe(true);
    const everything = log.map((e) => e.json).join("\n");
    expect(everything).not.toContain(secret);
    expect(everything).not.toContain("leak");
    // the stub's metadata did cross (positive control), with no content, no blob reference and an empty preview
    const crossed: Record<string, unknown>[] = [];
    const visit = (v: unknown): void => {
      if (Array.isArray(v)) return v.forEach(visit);
      if (v && typeof v === "object") {
        const o = v as Record<string, unknown>;
        if (typeof o.id === "string" && typeof o.filter === "object") crossed.push(o);
        else Object.values(o).forEach(visit);
      }
    };
    for (const e of log) visit(JSON.parse(e.json));
    expect(crossed.some((c) => c.id === leaky.id)).toBe(true);
    expect(crossed.some((c) => c.id === live.id)).toBe(true);
    expect(leaks(crossed)).toEqual([]);

    // asking the bridge for a stub's content (or an unknown clip's) is refused; a clean clip's content is given
    const ask = (id: string) => page.evaluate((i) => (window as unknown as { jolt: Bridge }).jolt.clipboard.content(i).then((v) => ({ ok: v }), (e: unknown) => ({ error: String(e) })), id);
    for (const id of [leaky.id, blocked.id, live.id, "no-such-clip"]) expect(await ask(id), id).toHaveProperty("error");
    expect(await ask(clean.id)).toEqual({ ok: { text: "an ordinary note" } });
    expect(await ask(cleanImg.id)).toEqual({ ok: { mime: "image/png", base64: PNG_B64 } });

    const body = await page.evaluate(() => document.documentElement.outerHTML + document.body.innerText);
    expect(body).not.toContain(secret);
    expect(await lastWrite(app)).toBeNull();
  } finally {
    await close();
  }
});

test("Delete and Clear reach the Agent; Clear asks first", async () => {
  const { app, page, urls, close } = await start();
  try {
    const a = mkClip({ ageMin: 1, content: "keep" });
    const b = mkClip({ ageMin: 2, content: "delete" });
    const c = maskedStub({ ageMin: 3 });
    for (const clip of [a, b, c]) await capture(app, clip);
    await expect(clipRows(page)).toHaveCount(3);

    await act(page, b.id, "Delete");
    await expect(clipRow(page, b.id)).toHaveCount(0, { timeout: 1000 });
    expect((await agentList(urls.agent)).map((x) => x.id).sort()).toEqual([a.id, c.id].sort());

    await page.getByTestId("col-clipboard").getByRole("button", { name: "Clear", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Clear clipboard history" });
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(await agentList(urls.agent)).toHaveLength(2);
    await page.getByTestId("col-clipboard").getByRole("button", { name: "Clear", exact: true }).click();
    await dialog.getByRole("button", { name: "Clear all", exact: true }).click();
    await expect(clipRows(page)).toHaveCount(0, { timeout: 2000 });
    expect(await agentList(urls.agent)).toEqual([]);
  } finally {
    await close();
  }
});

test("Save to Shared writes the file in /Inbox through the main process; a masked clip has no Save", async () => {
  const { app, page, urls, close } = await start();
  try {
    const core = coreClient(urls.core);
    const title = uniq("Notes from the shop");
    const body = `${title}\nline two\n`;
    const text = mkClip({ ageMin: 1, content: body });
    const img = mkClip({ ageMin: 2, capturedAt: "2026-12-13T14:05:09.000Z", type: "image" });
    const masked = maskedStub({ ageMin: 3 });
    await capture(app, text);
    await capture(app, img, PNG_B64);
    await capture(app, masked);
    await expect(clipRows(page)).toHaveCount(3);

    await act(page, text.id, "Save to Shared");
    await expect.poll(() => core.stat(`/Inbox/${title}.txt`)).not.toBeNull();
    expect(await core.text(`/Inbox/${title}.txt`)).toBe(body);
    await act(page, img.id, "Save to Shared");
    await expect.poll(() => core.stat("/Inbox/clip-20261213-140509.png")).not.toBeNull();
    expect(Buffer.from(await core.bytes("/Inbox/clip-20261213-140509.png")).toString("base64")).toBe(PNG_B64);

    const row = await selectClip(page, masked.id);
    await expect(row.getByRole("button", { name: "Save to Shared" })).toHaveCount(0);
    expect(await core.names("/Inbox")).toHaveLength(2);
  } finally {
    await close();
  }
});
