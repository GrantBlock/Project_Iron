// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { clipRow, clipRows, maskedStub, mkClip, sectionHeader, selectClip } from "../e2e/t6-helpers";
import { peerClip, peerRow, pinClip, pinClient, pinnedRow, pinsState, unpinClip } from "../e2e/t7-helpers";
import { launch } from "./launch";

// T7 acceptance (Lydia, written before the app): pins and peer pull in Electron, two Jolt instances on one set of fakes
// (instance 1 with JOLT_FAKES=1, instance 2 with JOLT_AGENT_URL as in the T3 and T8 specs). `xvfb-run -a pnpm e2e:electron`.
// Contract: test/T7-CONTRACT.md section 6. The in-process fake core has the seed pin and the seed peer clips; the test removes the
// seed pin first (section 8).

type Main = {
  fakes: { core: { url: string }; agent: { url: string; capture(clip: unknown, blob?: Uint8Array): unknown } };
  lastClipboardWrite(): { kind: string; text?: string } | null;
};
const hooked = (page: Page) => page.waitForFunction(() => typeof (window as unknown as { __jolt?: { state?: unknown } }).__jolt?.state === "function");
const connected = (page: Page) => expect(page.getByTestId("netting-pill")).toHaveAttribute("data-state", "connected", { timeout: 10_000 });

async function start(env: Record<string, string>) {
  const l = await launch({ env });
  const page = await l.app.firstWindow();
  await hooked(page);
  await connected(page);
  return { ...l, page };
}
async function two() {
  const one = await start({ JOLT_FAKES: "1" });
  const urls = await one.app.evaluate(() => {
    const f = (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes;
    return { core: f.core.url, agent: f.agent.url };
  });
  const core = pinClient(urls.core);
  await core.clear();
  const second = await start({ JOLT_AGENT_URL: urls.agent });
  return {
    a: one,
    b: second,
    urls,
    core,
    close: async () => {
      await core.cleanup().catch(() => undefined);
      await second.close();
      await one.close();
    },
  };
}
async function capture(app: ElectronApplication, clip: unknown): Promise<void> {
  await app.evaluate(async (_e, c) => void (await (globalThis as unknown as { __joltMain: Main }).__joltMain.fakes.agent.capture(c)), clip);
}
const lastWrite = (app: ElectronApplication) => app.evaluate(() => (globalThis as unknown as { __joltMain: Main }).__joltMain.lastClipboardWrite());

test("pin on instance A shows on instance B within 2 s, with its label; unpin removes it on both within 2 s", async () => {
  const { a, b, close } = await two();
  try {
    const clip = mkClip({ ageMin: 1, content: "electron pin body" });
    await capture(a.app, clip);
    for (const p of [a.page, b.page]) await expect(clipRow(p, clip.id)).toBeVisible({ timeout: 1000 });
    await pinClip(a.page, clip.id, "from A");
    await expect(pinnedRow(a.page, clip.id)).toBeVisible({ timeout: 2000 });
    await expect(pinnedRow(b.page, clip.id)).toBeVisible({ timeout: 2000 });
    await expect(pinnedRow(b.page, clip.id).getByTestId("clip-label")).toHaveText("from A");
    await expect(sectionHeader(b.page, "pinned")).toHaveText("Pinned · on Netting · 1");

    await unpinClip(b.page, clip.id);
    for (const p of [a.page, b.page]) {
      await expect(pinnedRow(p, clip.id)).toHaveCount(0, { timeout: 2000 });
      await expect(clipRow(p, clip.id)).toHaveAttribute("data-section", "recent");
    }
  } finally {
    await close();
  }
});

test("a masked clip cannot be pinned: no Pin button, and the core refuses it with 403", async () => {
  const { a, core, close } = await two();
  try {
    const stub = maskedStub({ ageMin: 1 });
    const ok = mkClip({ ageMin: 2, content: "clean neighbour" });
    await capture(a.app, stub);
    await capture(a.app, ok);
    await expect(clipRows(a.page)).toHaveCount(2, { timeout: 1000 });
    const row = await selectClip(a.page, stub.id);
    await expect(row.getByRole("button", { name: /^(Un)?[Pp]in$/ })).toHaveCount(0);
    expect((await core.add(stub)).status).toBe(403);
    expect(await core.list()).toEqual([]);
    await expect(sectionHeader(a.page, "pinned")).toHaveText("Pinned · on Netting · 0");
  } finally {
    await close();
  }
});

test("another PC's clip is listed without its content; Pull fetches it, Copy reaches the OS clipboard through the main process", async () => {
  const { a, b, core, close } = await two();
  try {
    const p = peerClip({ deviceId: "dev-2" });
    expect(await core.addPeer(p.clip)).toBe(200);
    for (const page of [a.page, b.page]) {
      await expect(peerRow(page, p.id)).toBeVisible({ timeout: 5000 });
      expect(await page.evaluate(() => document.documentElement.outerHTML + document.body.innerText)).not.toContain(p.marker);
      expect(JSON.stringify(await pinsState(page))).not.toContain(p.marker);
    }
    const row = peerRow(a.page, p.id);
    await row.getByTestId("peer-pull").click();
    await expect(row).toHaveAttribute("data-pulled", "true", { timeout: 2000 });
    await expect(row.getByTestId("peer-text")).toContainText(p.marker);
    // the other instance has not pulled: it still shows no content
    await expect(peerRow(b.page, p.id)).toHaveAttribute("data-pulled", "false");
    expect(await b.page.evaluate(() => document.documentElement.outerHTML + document.body.innerText)).not.toContain(p.marker);
    await row.getByRole("button", { name: "Copy", exact: true }).click();
    await expect.poll(() => lastWrite(a.app)).toEqual({ kind: "text", text: p.clip.content });
    expect(await core.list()).toEqual([]);
  } finally {
    await close();
  }
});
