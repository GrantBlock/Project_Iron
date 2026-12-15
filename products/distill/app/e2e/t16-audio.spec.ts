// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { fake4, installFakeBridge4 } from "../test/t4-fake-bridge";
import { bodyOf } from "../test/t5-fixtures";
import { installT10 } from "../test/t10-fake-bridge";
import { installT16, t16, type T16Options } from "../test/t16-fake-bridge";
import { AUDIO_NAME, LOCAL_NOTE, OLD_NOTE, SHARED, SHARED_AI_NOTE, SHARED_NOTE, TRANSCRIPT_MARK, assetsOf, t16Seed } from "../test/t16-fixtures";
import { editor, header, noteRow, openNote, right, state as baseState } from "../test/t6-ui";

// T16 acceptance (Lydia, before the code): the audio recorder in the browser build (`pnpm e2e`) on the T4 fake bridge plus the T16 members and the T10 AI member, with Chromium's
// fake audio device (a recorded tone: no real microphone). Contract: test/T16-CONTRACT.md. The recording is real MediaRecorder output; the host's transcription is simulated by the
// fake bridge (queued -> running -> done, then the transcript file appears through the store's watcher event, the change feed's part).
test.describe.configure({ timeout: 90_000 });
const preinstalled = "/opt/pw-browsers/chromium";
test.use({
  launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"], ...(existsSync(preinstalled) ? { executablePath: preinstalled } : {}) },
  permissions: ["microphone"],
  actionTimeout: 10_000, // a missing feature fails in seconds, not at the test's limit
});

interface AudioState { available: boolean; recording: boolean; seconds: number; job: string | null; transcribe: boolean }
type S = Awaited<ReturnType<typeof baseState>> & { audio: AudioState };
const state = (page: Page) => baseState(page) as Promise<S>;
const bar = (page: Page) => page.getByTestId("editor-toolbar");
const mic = (page: Page) => bar(page).getByRole("button", { name: "Record audio", exact: true });
const chip = (page: Page) => page.getByTestId("transcribe-chip");
const player = (page: Page) => editor(page).getByTestId("audio-player");
const entries = (page: Page) => right(page).locator('[data-testid="ai-entry"][data-action="transcript"]');
const text = async (f: ReturnType<typeof fake4>, p: string) => (await f.text(SHARED.id, p)) ?? "";

async function boot(page: Page, o: T16Options & { t10?: boolean } = { host: true, model: "parakeet-tdt-0.6b-v3" }) {
  await page.addInitScript(installFakeBridge4, t16Seed());
  if (o.t10 !== false) await page.addInitScript(installT10, { status: { host: o.host, claude: false } });
  await page.addInitScript(installT16, o);
  await page.goto("/");
  await page.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
  await expect(noteRow(page, SHARED.id, SHARED_NOTE)).toBeVisible();
  return { f: fake4(page), h: t16(page) };
}
async function cursorBetween(page: Page, before: string, after: string) {
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(before + after);
  for (let i = 0; i < after.length; i++) await page.keyboard.press("ArrowLeft");
}
async function record(page: Page, ms = 1500) {
  await mic(page).click();
  await expect(page.getByTestId("rec-bar")).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByTestId("rec-stop").click();
  await expect(page.getByTestId("rec-bar")).toHaveCount(0);
}
const audioFiles = async (f: ReturnType<typeof fake4>, lib: string, note: string) => (await f.paths(lib)).filter((p) => p.startsWith(`${assetsOf(note)}/`) && AUDIO_NAME.test(p.split("/").pop()!)).sort();
/** The chip's states, in order, as the page shows them until it says done (or the time is up). */
async function chipStates(page: Page, ms = 12_000): Promise<{ states: string[]; texts: string[] }> {
  const states: string[] = [];
  const texts: string[] = [];
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await chip(page).count()) {
      const s = await chip(page).getAttribute("data-state");
      if (s && states.at(-1) !== s) {
        states.push(s);
        texts.push(((await chip(page).innerText().catch(() => "")) ?? "").trim());
      }
      if (s === "done" || s === "failed") break;
    }
    await page.waitForTimeout(25);
  }
  return { states, texts };
}

// ---------------------------------------------------------------------------------------------------------------------
test.describe("the mic button (Build 1)", () => {
  test("enabled with a bridge that declares audio and a saved note; the older fakes keep it disabled with a reason; a note with no file is disabled with another", async ({ page }) => {
    await boot(page);
    await openNote(page, SHARED.id, SHARED_NOTE);
    await expect(mic(page)).toBeEnabled();
    expect((await state(page)).audio).toMatchObject({ available: true, recording: false });
    await page.keyboard.press("Control+n");
    await expect(editor(page)).toBeFocused();
    await expect(mic(page)).toBeDisabled();
    await expect(mic(page)).toHaveAttribute("title", /save|no file|empty/i);
    const p2 = await page.context().newPage();
    await p2.addInitScript(installFakeBridge4, t16Seed()); // no audio member: T5's and T9's tests rely on a disabled button
    await p2.goto("/");
    await p2.waitForFunction(() => typeof (window as unknown as { __distill?: { state?: unknown } }).__distill?.state === "function");
    await openNote(p2, SHARED.id, SHARED_NOTE);
    await expect(mic(p2)).toBeDisabled();
    await expect(mic(p2)).toHaveAttribute("title", /audio|record|not available/i);
  });
});

test.describe("recording (T16-1)", () => {
  test("record, stop: audio-YYYY-MM-DD-HHMM.<ext> in .assets/ with bytes, the embed at the cursor and nowhere else, an inline player that plays", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, SHARED.id, SHARED_NOTE);
    const before = bodyOf(await text(f, SHARED_NOTE));
    await cursorBetween(page, "Start-", "-End");
    await mic(page).click();
    await expect(page.getByTestId("rec-bar")).toBeVisible();
    await expect(page.getByTestId("rec-bar")).toHaveAttribute("role", "status");
    expect((await state(page)).audio.recording).toBe(true);
    await expect.poll(async () => (await page.getByTestId("rec-time").innerText()).trim(), { timeout: 5000 }).toMatch(/^0:0[1-9]$/);
    await page.getByTestId("rec-stop").click();
    await expect(page.getByTestId("rec-bar")).toHaveCount(0);
    expect((await state(page)).audio.recording).toBe(false);
    await expect.poll(async () => (await audioFiles(f, SHARED.id, SHARED_NOTE)).length, { timeout: 8000 }).toBe(1);
    const file = (await audioFiles(f, SHARED.id, SHARED_NOTE))[0]!;
    const name = file.split("/").pop()!;
    expect(name).toMatch(AUDIO_NAME);
    expect(Buffer.from(await f.base64(SHARED.id, file) ?? "", "base64").length, "the recording has bytes").toBeGreaterThan(1000);
    await expect.poll(async () => bodyOf(await text(f, SHARED_NOTE)), { timeout: 8000 }).toBe(`${before}Start-![[${name}]]-End`);
    await expect(player(page)).toBeVisible();
    const audio = player(page).locator("audio");
    await expect(audio).toHaveCount(1);
    await audio.evaluate((a) => (a as HTMLAudioElement).play());
    await expect.poll(() => audio.evaluate((a) => (a as HTMLAudioElement).currentTime), { timeout: 5000 }).toBeGreaterThan(0.15);
    expect(await audio.evaluate((a) => (a as HTMLAudioElement).error)).toBeNull();
  });

  test("Cancel writes nothing and releases the microphone", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, SHARED.id, SHARED_NOTE);
    const before = await text(f, SHARED_NOTE);
    await f.clearOps();
    await mic(page).click();
    await expect(page.getByTestId("rec-bar")).toBeVisible();
    await page.waitForTimeout(600);
    await page.getByTestId("rec-cancel").click();
    await expect(page.getByTestId("rec-bar")).toHaveCount(0);
    await page.waitForTimeout(600);
    expect((await state(page)).audio.recording).toBe(false);
    expect((await f.ops()).filter((o) => ["create", "write"].includes(o.op))).toEqual([]);
    expect(await text(f, SHARED_NOTE)).toBe(before);
    expect(await audioFiles(f, SHARED.id, SHARED_NOTE)).toEqual([]);
  });

  test("a second recording in the same minute gets -2", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, SHARED.id, SHARED_NOTE);
    await cursorBetween(page, "", "");
    await record(page, 700);
    await expect.poll(async () => (await audioFiles(f, SHARED.id, SHARED_NOTE)).length, { timeout: 8000 }).toBe(1);
    await record(page, 700);
    await expect.poll(async () => (await audioFiles(f, SHARED.id, SHARED_NOTE)).length, { timeout: 8000 }).toBe(2);
    const names = (await audioFiles(f, SHARED.id, SHARED_NOTE)).map((p) => p.split("/").pop()!);
    expect(new Set(names).size).toBe(2);
  });
});

test.describe("transcribing (T16-1, T16-3)", () => {
  test("the chip shows the job's states in order, queued, running, done; the transcript lands in the AI sidebar within 2 s of the host's event; the manual note's body changes by the embed line only", async ({ page }) => {
    const { f, h } = await boot(page);
    await openNote(page, SHARED.id, SHARED_NOTE);
    const before = bodyOf(await text(f, SHARED_NOTE));
    await cursorBetween(page, "", "");
    await record(page, 1000);
    const { states, texts } = await chipStates(page);
    expect(states).toEqual(["queued", "running", "done"]);
    expect(texts).toEqual(["Transcribing… queued", "Transcribing…", "Transcript ready"]);
    expect((await state(page)).audio).toMatchObject({ transcribe: true });
    // The transcript is an entry of the AI notes of the note, newest first, service Netting core.
    await expect.poll(async () => (await h.doneAt()).length).toBe(1);
    const doneAt = (await h.doneAt())[0]!;
    let seenAt = 0;
    for (let i = 0; i < 160 && !seenAt; i++) {
      if (await entries(page).count()) seenAt = Date.now();
      else await page.waitForTimeout(25);
    }
    expect(seenAt, "an entry appeared").toBeGreaterThan(0);
    expect(seenAt - doneAt, "ms from the host's transcript.done to the entry").toBeLessThan(2000);
    await expect(header(page, "ai-notes")).toHaveAttribute("aria-expanded", "true");
    const e = entries(page).first();
    await expect(e.getByTestId("ai-entry-action")).toHaveText("Transcript");
    await expect(e.getByTestId("ai-entry-meta")).toContainText("Netting core");
    await expect(e.getByTestId("ai-entry-text")).toContainText(`[00:00] ${TRANSCRIPT_MARK}:`);
    await expect(e.getByTestId("ai-entry-text")).toContainText("[00:13]");
    // A manual note: Insert into note is not available, and the body is the old one plus the embed line.
    await expect(e.getByTestId("ai-insert")).toBeDisabled();
    const name = (await audioFiles(f, SHARED.id, SHARED_NOTE))[0]!.split("/").pop()!;
    await page.waitForTimeout(800);
    expect(bodyOf(await text(f, SHARED_NOTE))).toBe(`${before}![[${name}]]`);
    expect(await text(f, SHARED_NOTE)).not.toContain(TRANSCRIPT_MARK);
    // The chip goes away a few seconds after done.
    await expect(chip(page)).toHaveCount(0, { timeout: 8000 });
  });

  test("an AI-enabled note: the transcript is an entry too, and Insert into note adds the > [!ai] Transcript callout to the body", async ({ page }) => {
    const { f } = await boot(page);
    await openNote(page, SHARED.id, SHARED_AI_NOTE);
    await cursorBetween(page, "", "");
    await record(page, 1000);
    await expect(entries(page).first()).toBeVisible({ timeout: 20_000 });
    const name = (await audioFiles(f, SHARED.id, SHARED_AI_NOTE))[0]!.split("/").pop()!;
    await page.waitForTimeout(600);
    expect(await text(f, SHARED_AI_NOTE)).not.toContain(TRANSCRIPT_MARK); // nothing enters the body without the click
    await editor(page).click({ position: { x: 30, y: 12 } });
    await page.keyboard.press("Control+End");
    await expect(entries(page).first().getByTestId("ai-insert")).toBeEnabled();
    await entries(page).first().getByTestId("ai-insert").click();
    await expect.poll(async () => await text(f, SHARED_AI_NOTE), { timeout: 8000 }).toMatch(/> \[!ai\] Transcript · Netting core · \d{4}-\d\d-\d\d \d\d:\d\d\n> \[00:00\] FAKE-TRANSCRIPT:/);
    expect(await text(f, SHARED_AI_NOTE)).toContain(`![[${name}]]`);
  });

  test("a recording made earlier gets a Transcribe button; a click starts the job, the chip follows it, the transcript lands", async ({ page }) => {
    await boot(page);
    await openNote(page, SHARED.id, OLD_NOTE);
    await expect(player(page)).toBeVisible();
    await expect(page.getByTestId("audio-transcribe")).toBeVisible();
    expect((await page.getByTestId("audio-transcribe").boundingBox())!.height).toBeGreaterThan(10);
    await page.getByTestId("audio-transcribe").click();
    const { states } = await chipStates(page);
    expect(states).toEqual(["queued", "running", "done"]);
    await expect(entries(page).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("audio-transcribe"), "no button once there is a transcript").toHaveCount(0);
  });

  test("a failed job: the chip says so, no entry, nothing written to the note; the next try works", async ({ page }) => {
    const { f, h } = await boot(page);
    await openNote(page, SHARED.id, OLD_NOTE);
    const before = await text(f, OLD_NOTE);
    await h.failNextJob();
    await page.getByTestId("audio-transcribe").click();
    const { states, texts } = await chipStates(page);
    expect(states.at(-1)).toBe("failed");
    expect(texts.at(-1)).toBe("Transcription failed");
    await expect(entries(page)).toHaveCount(0);
    expect(await text(f, OLD_NOTE)).toBe(before);
    await page.getByTestId("audio-transcribe").click();
    await expect(entries(page).first()).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("no host, no model, a Local note (T16-2)", () => {
  async function recordAndCheck(page: Page, f: ReturnType<typeof fake4>, lib: string, note: string) {
    await openNote(page, lib, note);
    const before = bodyOf((await f.text(lib, note)) ?? "");
    await cursorBetween(page, "", "");
    await record(page, 900);
    await expect.poll(async () => (await audioFiles(f, lib, note)).length, { timeout: 8000 }).toBe(1);
    const name = (await audioFiles(f, lib, note))[0]!.split("/").pop()!;
    await expect.poll(async () => bodyOf((await f.text(lib, note)) ?? ""), { timeout: 8000 }).toBe(`${before}![[${name}]]`);
    await expect(player(page)).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(chip(page)).toHaveCount(0);
    await expect(page.getByTestId("audio-transcribe")).toHaveCount(0);
    expect((await state(page)).audio).toMatchObject({ transcribe: false, job: null });
  }
  test("no host: the recording saves, embeds and plays; no chip, no Transcribe button, no request to any host", async ({ page }) => {
    const outside: string[] = [];
    page.on("request", (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname) && !/(googleapis|gstatic)\.com$/.test(u.hostname)) outside.push(r.url()); });
    const { f, h } = await boot(page, { host: false, model: null });
    await recordAndCheck(page, f, SHARED.id, SHARED_NOTE);
    expect(await h.work(), "no job was started or asked about").toEqual([]);
    expect(outside).toEqual([]);
  });
  test("a host with model null: the same", async ({ page }) => {
    const { f, h } = await boot(page, { host: true, model: null });
    await recordAndCheck(page, f, SHARED.id, SHARED_NOTE);
    expect(await h.work()).toEqual([]);
  });
  test("a Local note, even with a host and a model: the recording saves, embeds and plays; it is never transcribed (A)", async ({ page }) => {
    const { f, h } = await boot(page);
    await recordAndCheck(page, f, "lib-local", LOCAL_NOTE);
    expect(await h.work()).toEqual([]);
  });
});

test.describe("a microphone that is refused or missing (T16 safety)", () => {
  for (const [name, why, message] of [["NotAllowedError", "denied", /microphone.*(denied|allow)|(denied|allow).*microphone/i], ["NotFoundError", "missing", /no microphone/i]] as const) {
    test(`${why}: rec-error says so in words, nothing is written, no embed, no recording state; a later try with the microphone back works`, async ({ page }) => {
      const { f, h } = await boot(page);
      await openNote(page, SHARED.id, SHARED_NOTE);
      const before = await text(f, SHARED_NOTE);
      await f.clearOps();
      await h.denyMic(name);
      await mic(page).click();
      await expect(page.getByTestId("rec-error")).toBeVisible();
      await expect(page.getByTestId("rec-error")).toHaveAttribute("role", "alert");
      await expect(page.getByTestId("rec-error")).toContainText(message);
      await expect(page.getByTestId("rec-error")).not.toContainText(name);
      await expect(page.getByTestId("rec-bar")).toHaveCount(0);
      await page.waitForTimeout(600);
      expect((await state(page)).audio.recording).toBe(false);
      expect((await f.ops()).filter((o) => ["create", "write"].includes(o.op))).toEqual([]);
      expect(await text(f, SHARED_NOTE)).toBe(before);
      expect(await audioFiles(f, SHARED.id, SHARED_NOTE)).toEqual([]);
      await h.denyMic(null);
      await cursorBetween(page, "", "");
      await record(page, 700);
      await expect.poll(async () => (await audioFiles(f, SHARED.id, SHARED_NOTE)).length, { timeout: 8000 }).toBe(1);
      await expect(page.getByTestId("rec-error")).toHaveCount(0);
    });
  }
});
