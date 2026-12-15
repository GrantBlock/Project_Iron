// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test as base, type Frame, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeNetting, type FakeNetting } from "../test/fake-netting";
import { startHoardStub, type HoardStub } from "../test/hoard-stub/server";
import { SHARED_ROOT, sharedFiles, shopFiles } from "../test/t4-fixtures";
import { AUDIO_NAME, TRANSCRIPT_MARK } from "../test/t16-fixtures";

// T16 acceptance (Lydia, before the code): the audio recorder in the T13 web build on a phone-sized touch browser (`pnpm e2e`): the BUILT web build served by the Hoard stub under
// `/hoard/distill/`, against the fake Netting host (whose fake transcription runs: queued, running, done, the transcript file and `transcript.done` on the change feed), with
// Chromium's fake audio device. Distill's own page (the mount API) and the stub's frame. The microphone inside Hoard's frame is a question for Grant (ISSUES 96): the stub frame is
// given `allow="microphone"` with `?allow=microphone`; the frame as Hoard has it today (`allow=""`) must show a clear error and write nothing. Contract: test/T16-CONTRACT.md.
const preinstalled = "/opt/pw-browsers/chromium";
const appDir = fileURLToPath(new URL("..", import.meta.url));
const OUT = "dist-web-t16";
const dist = join(appDir, OUT);
const PLANT = "plant";
const NOTE = "Handbook.md";
const ASSETS = `${SHARED_ROOT}/Handbook.assets/`;
type Hooked = { __distill?: { state?: () => { web: { token: boolean }; audio: { recording: boolean; job: string | null; transcribe: boolean } } } };

interface Fx { host: FakeNetting; stub: HoardStub }
const test = base.extend<Fx>({
  // eslint-disable-next-line no-empty-pattern
  host: async ({}, use) => {
    const host = await startFakeNetting();
    for (const [p, v] of Object.entries(sharedFiles())) host.seed(`${SHARED_ROOT}/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
    for (const [p, v] of Object.entries(shopFiles())) host.seed(`Shared/Shop notes/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
    host.setJobStepMs(400);
    await use(host);
    await host.stop().catch(() => undefined);
  },
  stub: async ({ host }, use) => {
    const stub = await startHoardStub({ distDir: dist, netting: { url: host.url, token: host.token } });
    await use(stub);
    await stub.stop();
  },
});
test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"], ...(existsSync(preinstalled) ? { executablePath: preinstalled } : {}) },
  permissions: ["microphone"],
  actionTimeout: 15_000,
});
test.describe.configure({ timeout: 120_000 });
test.beforeAll(() => {
  test.setTimeout(300_000);
  execFileSync("pnpm", ["build:web", "--outDir", OUT], { cwd: appDir, stdio: "pipe", timeout: 280_000, shell: process.platform === "win32" });
});

const state = (ui: Page | Frame) => ui.evaluate(() => (window as unknown as Hooked).__distill!.state!());
const ready = (ui: Page | Frame) => ui.waitForFunction(() => typeof (window as unknown as Hooked).__distill?.state === "function", undefined, { timeout: 10_000 });
const byId = (ui: Page | Frame, id: string, attrs: Record<string, string> = {}) => ui.locator(`[data-testid="${id}"]${Object.entries(attrs).map(([k, v]) => `[data-${k}="${v}"]`).join("")}`);
const distillFrame = (page: Page): Frame => page.frames().find((f) => f.url().includes("/hoard/distill/")) ?? page.mainFrame();
async function openDistill(page: Page, stub: HoardStub, mode: "frame" | "mount", q = ""): Promise<Page | Frame> {
  await page.goto(`${stub.url}/hoard/${mode === "frame" ? "frame" : "mount"}.html${q}`);
  if (mode === "mount") {
    await ready(page);
    return page;
  }
  await expect.poll(() => distillFrame(page) !== page.mainFrame()).toBe(true);
  const f = distillFrame(page);
  await ready(f);
  return f;
}
async function openNote(ui: Page | Frame) {
  await expect.poll(async () => (await state(ui)).web.token).toBe(true);
  await byId(ui, "library-item", { library: PLANT }).first().tap();
  await byId(ui, "note-item", { path: NOTE }).first().tap();
  await expect(byId(ui, "pane-editor")).toBeVisible();
}
const mic = (ui: Page | Frame) => byId(ui, "editor-toolbar").getByRole("button", { name: "Record audio", exact: true });
const hostAudio = (host: FakeNetting) => host.list(ASSETS).filter((p) => AUDIO_NAME.test(p.split("/").pop()!));
const hostText = (host: FakeNetting, p: string) => Buffer.from(host.read(p) ?? new Uint8Array()).toString("utf8");
async function record(ui: Page | Frame, ms = 1500) {
  await mic(ui).scrollIntoViewIfNeeded();
  await mic(ui).tap();
  await expect(byId(ui, "rec-bar")).toBeVisible();
  await ui.waitForTimeout(ms);
  await byId(ui, "rec-stop").tap();
  await expect(byId(ui, "rec-bar")).toHaveCount(0);
}

test.describe("the web build on a phone (T16, T13)", () => {
  test("[T16-4] record in Distill's own page: the recording is written to the Shared library (the upload), the embed is in the note, the job runs queued, running, done, and the transcript lands in the AI notes sheet", async ({ page, stub, host }) => {
    const ui = await openDistill(page, stub, "mount");
    await openNote(ui);
    await expect(mic(ui)).toBeEnabled();
    await byId(ui, "editor").tap();
    await page.keyboard.press("Control+End");
    host.clearTranscribeRequests();
    await record(ui);
    await expect.poll(() => hostAudio(host).length, { timeout: 15_000 }).toBe(1);
    const file = hostAudio(host)[0]!;
    expect(host.read(file)!.length, "the recording reached the host").toBeGreaterThan(1000);
    const name = file.split("/").pop()!;
    await expect.poll(() => hostText(host, `${SHARED_ROOT}/${NOTE}`), { timeout: 15_000 }).toContain(`![[${name}]]`);
    await expect(byId(ui, "audio-player")).toBeVisible();
    const seen: string[] = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 15_000) {
      if (await byId(ui, "transcribe-chip").count()) {
        const s = await byId(ui, "transcribe-chip").getAttribute("data-state");
        if (s && seen.at(-1) !== s) seen.push(s);
        if (s === "done") break;
      }
      await ui.waitForTimeout(30);
    }
    expect(seen).toEqual(["queued", "running", "done"]);
    const posts = host.transcribeRequests().filter((r) => r.method === "POST" && r.route === "/transcribe");
    expect(posts.map((r) => r.body)).toEqual([{ path: file }]);
    expect(hostText(host, `${file}.transcript.md`)).toContain(TRANSCRIPT_MARK);
    await byId(ui, "ai-sheet-open").tap();
    await expect(byId(ui, "ai-sheet").locator('[data-testid="ai-entry"][data-action="transcript"]').first()).toBeVisible({ timeout: 10_000 });
    await expect(byId(ui, "ai-sheet").getByTestId("ai-entry-text").first()).toContainText(TRANSCRIPT_MARK);
    // The note body is the old one plus the embed line.
    expect(hostText(host, `${SHARED_ROOT}/${NOTE}`)).not.toContain(TRANSCRIPT_MARK);
  });

  test("[T16-2] a host with no transcription model: the recording is saved and embedded, no chip, no Transcribe button, no job requested", async ({ page, stub, host }) => {
    host.setTranscribeModel(null);
    const ui = await openDistill(page, stub, "mount");
    await openNote(ui);
    await byId(ui, "editor").tap();
    await page.keyboard.press("Control+End");
    host.clearTranscribeRequests();
    await record(ui, 1000);
    await expect.poll(() => hostAudio(host).length, { timeout: 15_000 }).toBe(1);
    await expect(byId(ui, "audio-player")).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(byId(ui, "transcribe-chip")).toHaveCount(0);
    await expect(byId(ui, "audio-transcribe")).toHaveCount(0);
    expect(host.transcribeRequests().filter((r) => r.method === "POST")).toEqual([]);
    expect((await state(ui)).audio).toMatchObject({ transcribe: false, job: null });
  });

  test("[T16-4] inside the Hoard stub's frame with allow=\"microphone\": the same, and the token never went to the frame's origin", async ({ page, stub, host }) => {
    const ui = (await openDistill(page, stub, "frame", "?allow=microphone")) as Frame;
    await openNote(ui);
    await byId(ui, "editor").tap();
    await page.keyboard.press("Control+End");
    await record(ui, 1000);
    await expect.poll(() => hostAudio(host).length, { timeout: 15_000 }).toBe(1);
    await expect.poll(async () => (await state(ui)).audio.job, { timeout: 15_000 }).not.toBeNull();
    for (const r of stub.requests()) expect(r.auth, r.url).toBe(false);
  });

  test("[T16 safety, ISSUES 96] inside Hoard's frame as it is today (allow=\"\"): the click shows a clear microphone message, nothing is written, no embed", async ({ page, stub, host }) => {
    const ui = (await openDistill(page, stub, "frame")) as Frame;
    await openNote(ui);
    const before = hostText(host, `${SHARED_ROOT}/${NOTE}`);
    host.clearWrites();
    await mic(ui).scrollIntoViewIfNeeded();
    await mic(ui).tap();
    await expect(byId(ui, "rec-error")).toBeVisible();
    await expect(byId(ui, "rec-error")).toContainText(/microphone/i);
    await expect(byId(ui, "rec-bar")).toHaveCount(0);
    await page.waitForTimeout(1500);
    expect(hostAudio(host)).toEqual([]);
    expect(hostText(host, `${SHARED_ROOT}/${NOTE}`)).toBe(before);
    expect(host.writes().filter((w) => w.method === "PUT" && w.path.includes("Handbook"))).toEqual([]);
    expect((await state(ui)).audio.recording).toBe(false);
  });
});
