// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { fake4, installFakeBridge4 } from "../test/t4-fake-bridge";
import { bodyOf } from "../test/t5-fixtures";
import { installT10 } from "../test/t10-fake-bridge";
import { installT16, t16, type T16Options } from "../test/t16-fake-bridge";
import { installR1, r1 } from "../test/t16-r1-hooks";
import { AUDIO_NAME, OLD_NOTE, SHARED, SHARED_NOTE, assetsOf, t16Seed } from "../test/t16-fixtures";
import { editor, noteRow, openNote, state as baseState } from "../test/t6-ui";

// T16 review r1 acceptance (Lydia, before the fixes): the microphone is released and never left on without a control (must-fix 1), a recording is never lost (must-fix 2), the job poll
// backs off (should-fix 1) and the player does not re-read the file on a redraw (should-fix 2). Browser build on the T4 fake bridge, Chromium's fake audio device, hooks in
// test/t16-r1-hooks.ts. Contract: test/T16-CONTRACT.md "Review r1". The caps are [cap] placeholders for Grant (ISSUES 99): the cap tests fast-forward a fake clock past the largest cap
// the Vitest tests allow (4 hours).
test.describe.configure({ timeout: 90_000 });
const preinstalled = "/opt/pw-browsers/chromium";
test.use({
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"], ...(existsSync(preinstalled) ? { executablePath: preinstalled } : {}) },
  permissions: ["microphone"],
  actionTimeout: 10_000,
});

interface AudioState { available: boolean; recording: boolean; seconds: number; job: string | null; transcribe: boolean }
type S = Awaited<ReturnType<typeof baseState>> & { audio: AudioState };
const state = (page: Page) => baseState(page) as Promise<S>;
const mic = (page: Page) => page.getByTestId("editor-toolbar").getByRole("button", { name: "Record audio", exact: true });
const tabs = (page: Page) => page.getByTestId("tab");
const text = async (f: ReturnType<typeof fake4>, p: string) => (await f.text(SHARED.id, p)) ?? "";
const audioFiles = async (f: ReturnType<typeof fake4>) => (await f.paths(SHARED.id)).filter((p) => p.startsWith(`${assetsOf(SHARED_NOTE)}/`) && AUDIO_NAME.test(p.split("/").pop()!)).sort();

async function boot(page: Page, o: T16Options = { host: true, model: "parakeet-tdt-0.6b-v3" }, clock = false) {
  if (clock) await page.clock.install();
  await page.addInitScript(installFakeBridge4, t16Seed());
  await page.addInitScript(installT10, { status: { host: o.host, claude: false } });
  await page.addInitScript(installT16, o);
  await page.addInitScript(installR1);
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
  await expect(noteRow(page, SHARED.id, SHARED_NOTE)).toBeVisible();
  await openNote(page, SHARED.id, SHARED_NOTE);
  return { f: fake4(page), h: t16(page), r: r1(page) };
}
async function startRecording(page: Page, ms = 800) {
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await mic(page).click();
  await expect(page.getByTestId("rec-bar")).toBeVisible();
  await page.waitForTimeout(ms);
}
async function stop(page: Page) {
  await page.getByTestId("rec-stop").click();
  await expect(page.getByTestId("rec-bar")).toHaveCount(0);
}
const allEnded = async (r: ReturnType<typeof r1>) => {
  const s = await r.states();
  return s.length > 0 && s.every((x) => x === "ended");
};
async function released(page: Page, r: ReturnType<typeof r1>, ms = 5000) {
  await expect.poll(() => allEnded(r), { timeout: ms, message: "every audio track is ended" }).toBe(true);
  expect((await state(page)).audio.recording).toBe(false);
  await expect(page.getByTestId("rec-bar")).toHaveCount(0);
}

// ---------------------------------------------------------------------------------------------------------------------
test.describe("the microphone is released (review r1 must-fix 1)", () => {
  test("[1a] the recording's tab is closed while another tab stays: tracks ended, no recording, no bar; what was recorded is kept in the note's .assets", async ({ page }) => {
    const { f, r } = await boot(page);
    await openNote(page, SHARED.id, OLD_NOTE);
    await openNote(page, SHARED.id, SHARED_NOTE);
    await startRecording(page);
    await tabs(page).filter({ hasText: "Handbook" }).getByTestId("tab-close").click();
    await released(page, r);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000, message: "the recording is kept" }).toBe(1);
  });

  test("[1a] the last tab is closed while recording: no editor is left, and the microphone is off all the same", async ({ page }) => {
    const { f, r } = await boot(page);
    await startRecording(page);
    await tabs(page).first().getByTestId("tab-close").click();
    await expect(tabs(page)).toHaveCount(0);
    await released(page, r);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(1);
  });

  test("[1b] pagehide: the tracks end, nothing is left recording, the recording is kept and embedded", async ({ page }) => {
    const { f, r } = await boot(page);
    const before = bodyOf(await text(f, SHARED_NOTE));
    await startRecording(page);
    await r.pagehide();
    await released(page, r);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(1);
    const name = (await audioFiles(f))[0]!.split("/").pop()!;
    await expect.poll(async () => bodyOf(await text(f, SHARED_NOTE)), { timeout: 10_000 }).toContain(`![[${name}]]`);
    expect(bodyOf(await text(f, SHARED_NOTE)).replace(`![[${name}]]`, "")).toBe(before);
  });

  test("[1b] DESKTOP: the page is hidden (switching windows, visibilitychange to hidden): the recording goes on, the tracks stay live; pagehide then ends it and keeps it (review r2 item 2)", async ({ page }) => {
    const { f, r } = await boot(page); // the default viewport is 1280 wide: the desktop layout
    await startRecording(page);
    await r.hide();
    await page.waitForTimeout(1200);
    expect((await state(page)).audio.recording, "still recording on a desktop").toBe(true);
    await expect(page.getByTestId("rec-bar")).toBeVisible();
    expect(await r.states()).toEqual(["live"]);
    expect(await audioFiles(f)).toEqual([]);
    await r.pagehide();
    await released(page, r);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(1);
  });

  test("[1c] a track ends (the headset is unplugged): no longer recording, no stuck bar, the tracks end, the recording is kept (saved as a file)", async ({ page }) => {
    const { f, r } = await boot(page);
    await startRecording(page);
    await r.endTrack();
    await released(page, r);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000, message: "the recording is kept: a file in .assets" }).toBe(1);
  });

  test("[1c] the recorder reports an error: the same, the recording is kept (saved as a file)", async ({ page }) => {
    const { f, r } = await boot(page);
    await startRecording(page);
    await r.recorderError();
    await released(page, r);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000, message: "the recording is kept: a file in .assets" }).toBe(1);
  });

  test("[1c] the recorder stopped by itself, then Stop is pressed: Stop does not hang (the bar goes), and the recording is kept (saved as a file)", async ({ page }) => {
    const { f, r } = await boot(page);
    await startRecording(page);
    await r.recorderStops();
    await page.waitForTimeout(300);
    if (await page.getByTestId("rec-stop").count()) await page.getByTestId("rec-stop").click();
    await expect(page.getByTestId("rec-bar")).toHaveCount(0, { timeout: 5000 });
    await released(page, r);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000, message: "the recording is kept: a file in .assets" }).toBe(1);
  });
});

test.describe("a recording is never lost (review r1 must-fix 2)", () => {
  test("[2a] a failed upload keeps the recording: a message and a Retry, no embed, no file; Retry saves it and embeds it", async ({ page }) => {
    const { f, r } = await boot(page);
    const before = bodyOf(await text(f, SHARED_NOTE));
    await r.failCreates(1);
    await startRecording(page);
    await stop(page);
    await expect(page.getByTestId("rec-error")).toBeVisible();
    await expect(page.getByTestId("rec-error")).toContainText(/not saved|could not be saved/i);
    await expect(page.getByTestId("rec-retry")).toBeVisible();
    await expect(page.getByTestId("rec-download")).toHaveCount(0);
    expect(await audioFiles(f)).toEqual([]);
    expect(bodyOf(await text(f, SHARED_NOTE))).toBe(before);
    await page.getByTestId("rec-retry").click();
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(1);
    const name = (await audioFiles(f))[0]!.split("/").pop()!;
    await expect.poll(async () => bodyOf(await text(f, SHARED_NOTE)), { timeout: 10_000 }).toContain(`![[${name}]]`);
    await expect(page.getByTestId("rec-retry")).toHaveCount(0);
    await expect(page.getByTestId("rec-error")).toHaveCount(0);
    expect((await r.failedCreates()).length).toBe(1);
  });

  test("[2a] when the retry fails too, a download of the file is offered (a blob link with the recording's name and its bytes); a later retry still works", async ({ page }) => {
    const { f, r } = await boot(page);
    await r.failCreates(2);
    await startRecording(page);
    await stop(page);
    await expect(page.getByTestId("rec-retry")).toBeVisible();
    await page.getByTestId("rec-retry").click();
    const dl = page.getByTestId("rec-download");
    await expect(dl).toBeVisible();
    expect(await dl.getAttribute("href")).toMatch(/^blob:/);
    expect(await dl.getAttribute("download")).toMatch(AUDIO_NAME);
    const size = await dl.evaluate(async (a) => (await (await fetch((a as HTMLAnchorElement).href)).blob()).size);
    expect(size, "the download is the recording").toBeGreaterThan(1000);
    expect(await audioFiles(f)).toEqual([]);
    await expect(page.getByTestId("rec-retry")).toBeVisible();
    await page.getByTestId("rec-retry").click();
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(1);
    await expect(page.getByTestId("rec-download")).toHaveCount(0);
  });

  test("[2c] a recording past the duration cap stops by itself with a clear message, and what was recorded is kept and embedded", async ({ page }) => {
    const { f, r } = await boot(page, { host: false, model: null }, true);
    await startRecording(page, 1500);
    await page.clock.fastForward("04:01:00"); // beyond any cap the Vitest tests allow
    await expect(page.getByTestId("rec-bar")).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId("rec-error")).toBeVisible();
    await expect(page.getByTestId("rec-error")).toContainText(/limit|longest|maximum/i);
    await expect(page.getByTestId("rec-error")).toContainText(/saved|kept/i);
    await released(page, r);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(1);
    const name = (await audioFiles(f))[0]!.split("/").pop()!;
    await expect.poll(async () => bodyOf(await text(f, SHARED_NOTE)), { timeout: 10_000 }).toContain(`![[${name}]]`);
  });
});

test.describe("a kept, unsaved recording survives (review r2 item 1)", () => {
  test("a failed save, then another recording is made and saved: the first is still there to Retry, and Retry saves it too", async ({ page }) => {
    const { f, r } = await boot(page);
    await r.failCreates(1);
    await startRecording(page);
    await stop(page);
    await expect(page.getByTestId("rec-retry")).toBeVisible();
    expect(await audioFiles(f)).toEqual([]);
    await startRecording(page, 1200); // a second recording while the first one waits
    await stop(page);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(1);
    await expect(page.getByTestId("rec-retry"), "the first recording is not dropped by the new one").toBeVisible();
    await page.getByTestId("rec-retry").click();
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(2);
    const names = (await audioFiles(f)).map((x) => x.split("/").pop()!);
    expect(new Set(names).size).toBe(2);
    await expect.poll(async () => bodyOf(await text(f, SHARED_NOTE)), { timeout: 10_000 }).toContain(`![[${names[0]}]]`);
    await expect.poll(async () => bodyOf(await text(f, SHARED_NOTE)), { timeout: 10_000 }).toContain(`![[${names[1]}]]`);
    await expect(page.getByTestId("rec-retry")).toHaveCount(0);
  });

  test("two saves fail in a row (two recordings): neither is lost, whatever the controls: Retry until none is offered ends with two files", async ({ page }) => {
    const { f, r } = await boot(page);
    await r.failCreates(2);
    await startRecording(page);
    await stop(page);
    await expect(page.getByTestId("rec-retry")).toBeVisible();
    await startRecording(page, 1200);
    await stop(page);
    for (let i = 0; i < 4 && (await page.getByTestId("rec-retry").count()); i++) {
      await page.getByTestId("rec-retry").first().click();
      await page.waitForTimeout(500);
    }
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(2);
    await expect(page.getByTestId("rec-retry")).toHaveCount(0);
  });

  test("the download of the kept recording is still offered after a new recording starts", async ({ page }) => {
    const { f, r } = await boot(page);
    await r.failCreates(2);
    await startRecording(page);
    await stop(page);
    await page.getByTestId("rec-retry").click();
    await expect(page.getByTestId("rec-download")).toBeVisible();
    await startRecording(page, 800);
    await stop(page);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(1);
    await expect(page.getByTestId("rec-download"), "the kept recording can still be downloaded").toBeVisible();
    const size = await page.getByTestId("rec-download").evaluate(async (a) => (await (await fetch((a as HTMLAnchorElement).href)).blob()).size);
    expect(size).toBeGreaterThan(1000);
  });

  test("rec-discard (A): the user can throw a kept recording away: Retry, Download and the message go, and nothing is written", async ({ page }) => {
    const { f, r } = await boot(page);
    await r.failCreates(1);
    await startRecording(page);
    await stop(page);
    await expect(page.getByTestId("rec-retry")).toBeVisible();
    await expect(page.getByTestId("rec-discard")).toBeVisible();
    await page.getByTestId("rec-discard").click();
    await expect(page.getByTestId("rec-retry")).toHaveCount(0);
    await expect(page.getByTestId("rec-download")).toHaveCount(0);
    await expect(page.getByTestId("rec-error")).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await audioFiles(f)).toEqual([]);
  });
});

test.describe("polling and the player (review r1 should-fix 1, 2)", () => {
  test("[S1] a 12 s job is asked about fewer than 30 times (it was about 80 at 150 ms), and the chip still shows each state", async ({ page }) => {
    const { h } = await boot(page, { host: true, model: "parakeet-tdt-0.6b-v3", stepMs: 6000 });
    await startRecording(page, 600);
    await stop(page);
    const seen: string[] = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 30_000) {
      const c = page.getByTestId("transcribe-chip");
      if (await c.count()) {
        const s = await c.getAttribute("data-state");
        if (s && seen.at(-1) !== s) seen.push(s);
        if (s === "done") break;
      }
      await page.waitForTimeout(100);
    }
    expect(seen).toEqual(["queued", "running", "done"]);
    const jobCalls = (await h.calls("job")).length;
    expect(jobCalls, "GET /jobs requests for one job").toBeGreaterThan(2);
    expect(jobCalls, "GET /jobs requests for one job").toBeLessThan(30);
  });

  test("[S1] a job whose tab is closed is no longer polled", async ({ page }) => {
    const { h } = await boot(page, { host: true, model: "parakeet-tdt-0.6b-v3", stepMs: 30_000 });
    await openNote(page, SHARED.id, OLD_NOTE);
    await openNote(page, SHARED.id, SHARED_NOTE);
    await startRecording(page, 600);
    await stop(page);
    await expect.poll(async () => (await h.calls("job")).length, { timeout: 10_000 }).toBeGreaterThan(0);
    await tabs(page).filter({ hasText: "Handbook" }).getByTestId("tab-close").click();
    await page.waitForTimeout(800);
    await h.clearCalls();
    await page.waitForTimeout(4000);
    expect(await h.calls("job"), "no request for a note that is not open").toEqual([]);
  });

  test("[S2] the player does not re-read the recording on a redraw: the audio file is read at most twice while a job runs to done and the status changes", async ({ page }) => {
    const { f, r } = await boot(page, { host: true, model: "parakeet-tdt-0.6b-v3", stepMs: 700 });
    await startRecording(page, 600);
    await stop(page);
    await expect.poll(async () => (await audioFiles(f)).length, { timeout: 10_000 }).toBe(1);
    const file = (await audioFiles(f))[0]!;
    await expect(page.getByTestId("transcribe-chip")).toHaveAttribute("data-state", "done", { timeout: 20_000 });
    await expect(editor(page).getByTestId("audio-player")).toBeVisible();
    await page.waitForTimeout(1500);
    const reads = (await r.reads())[file] ?? 0;
    expect(reads, `reads of ${file}`).toBeGreaterThan(0);
    expect(reads, `reads of ${file}`).toBeLessThanOrEqual(2);
  });
});
