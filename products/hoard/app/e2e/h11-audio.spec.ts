import { expect, test, type Page } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { checkConnection, fakeLog, openPaired, resetFake, setConnection } from "./helpers/pair"; // fakeLog: Planner, ISSUES 45
import { PC_LABEL, effects, fakeThread, items, openSession, setSessions } from "./helpers/frag";
import {
  fakeUploadFull, finishTranscribe, installFakeRecorder, isRecording, logCount, logIndex, recStats, setTranscribe, transcribeJobs,
  type RecorderMode,
} from "./helpers/audio";

// H11 acceptance (Stretch): audio notes in the Frag composer + transcription through the fake Netting core.
// Selectors and fake controls: TEST-CONTRACT.md, "H11 test contract". PLAN fold-in H11 + AI rule; VOICE.md "Transcription" row.
// No real microphone: a fake MediaRecorder is injected with page.addInitScript (helpers/audio.ts).

const SESSIONS = [
  { id: "sg", title: "Conveyor guard markup", updatedAt: "2026-12-13T21:20:00.000Z", items: [{ kind: "capture" as const, body: "Side-guide bracket layout.", fromDevice: PC_LABEL, createdAt: "2026-12-13T21:00:00.000Z" }] },
];
const TRANSCRIPT = "The guard bolts go on the upper T-slot, six hundred millimetres apart.";

test.beforeEach(async ({ request }) => {
  await resetFake(request);
  await setSessions(request, SESSIONS);
});
test.afterEach(async ({ request }) => resetFake(request));

/** Paired, in the thread of `sg`, in Note mode, with a fake recorder of the given kind. */
async function ready(page: Page, mode: RecorderMode = "ok") {
  await installFakeRecorder(page, mode);
  await openPaired(page, { reset: false });
  await openSession(page, "sg");
  await tid(page, "composer-mode-note").click();
  await expect(tid(page, "composer-mode-note")).toHaveAttribute("aria-pressed", "true");
}
/** Tap Record, wait for the indicator, tap Stop. Leaves the recording in the composer. */
async function recordClip(page: Page) {
  await tid(page, "composer-record").click();
  await expect(tid(page, "composer-recording")).toBeVisible();
  await tid(page, "composer-record-stop").click();
  await expect(tid(page, "composer-recording")).toHaveCount(0);
  await expect(tid(page, "composer-audio")).toHaveCount(1);
}
const audioNotes = (page: Page) => items(page, "note").filter({ has: page.getByTestId("frag-item-audio") });
const outboxPending = async (page: Page) => ((await hoardState(page)).outbox as { pending: number }).pending;
const noHScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test.describe("Record button and recording state (Note mode)", () => {
  test("Record shows in Note mode only, is a 44px+ tap, and the page does not scroll sideways", async ({ page }) => {
    await ready(page);
    await expect(tid(page, "composer-record")).toBeVisible();
    expect((await tid(page, "composer-record").boundingBox())!.height).toBeGreaterThanOrEqual(43);
    expect((await tid(page, "composer-record").boundingBox())!.width).toBeGreaterThanOrEqual(43);
    await expect(tid(page, "composer-recording")).toHaveCount(0);
    expect(await isRecording(page)).toBe(false);
    await tid(page, "composer-mode-ask").click();
    await expect(tid(page, "composer-record")).toHaveCount(0);
    await tid(page, "composer-mode-note").click();
    await expect(tid(page, "composer-record")).toBeVisible();
    await noHScroll(page);
  });

  test("tap starts, the indicator shows elapsed time, Stop ends it; the clip waits in the composer as an audio attachment", async ({ page, request }) => {
    await ready(page);
    await tid(page, "composer-record").click();
    await expect(tid(page, "composer-recording")).toBeVisible();
    await expect.poll(() => isRecording(page)).toBe(true);
    await expect(tid(page, "composer-recording-time")).toHaveText(/^\d+:\d\d$/);
    await expect(tid(page, "composer-recording-time")).toHaveText(/^0:0[1-9]$/, { timeout: 6000 }); // it counts up
    expect((await recStats(page)).starts).toBe(1);
    const stop = tid(page, "composer-record-stop");
    expect((await stop.boundingBox())!.height).toBeGreaterThanOrEqual(43);
    const vp = page.viewportSize()!;
    for (const id of ["composer-recording", "composer-record-stop"]) {
      const b = (await tid(page, id).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 1);
    }
    await noHScroll(page);
    await stop.click();
    await expect(tid(page, "composer-recording")).toHaveCount(0);
    expect(await isRecording(page)).toBe(false);
    expect((await recStats(page)).stops).toBe(1);
    await expect(tid(page, "composer-audio")).toHaveCount(1);
    await expect(tid(page, "composer-audio").locator("audio")).toHaveCount(1); // the player element
    await expect(tid(page, "composer-send")).toBeEnabled(); // audio alone is enough, like a photo
    await expect(tid(page, "composer-record")).toBeVisible(); // back to idle (one clip per note, A: Record may stay or be disabled)
    expect(await effects(request, "upload-complete"), "nothing is uploaded until Send").toHaveLength(0);
    expect(await effects(request, "note")).toHaveLength(0);
  });

  test("a recording can be removed before sending: nothing is uploaded or sent and Send is disabled again", async ({ page, request }) => {
    await ready(page);
    await recordClip(page);
    await tid(page, "composer-audio-remove").click();
    await expect(tid(page, "composer-audio")).toHaveCount(0);
    await expect(tid(page, "composer-send")).toBeDisabled();
    await expect(tid(page, "composer-record")).toBeEnabled();
    await page.waitForTimeout(500);
    expect(await logCount(request, "POST", "/api/v1/uploads")).toBe(0);
    expect(await effects(request, "note")).toHaveLength(0);
  });
});

test.describe("Send: one upload, one note, one transcription", () => {
  test("record, stop, send: one upload (bytes intact) and one note carrying that audio attachment", async ({ page, request }) => {
    await setTranscribe(request, { text: TRANSCRIPT, hold: true });
    await ready(page);
    await recordClip(page);
    await tid(page, "composer-send").click();
    const shown = audioNotes(page);
    await expect(shown).toHaveCount(1);
    await expect(shown.first().getByTestId("frag-item-who")).toContainText("from [phone-");
    await expect(shown.first().getByTestId("frag-item-audio").locator("audio")).toHaveCount(1);
    await expect(shown.first()).toHaveAttribute("data-state", "sent", { timeout: 10_000 });
    await expect(tid(page, "composer-audio")).toHaveCount(0); // composer cleared
    await expect(tid(page, "composer-send")).toBeDisabled();
    await page.waitForTimeout(1500); // no late duplicates
    // Planner, ISSUES 45: count only the upload create (not its /complete)
    expect((await fakeLog(request)).filter((e) => e.method === "POST" && e.url === "/api/v1/uploads").length, "one upload session").toBe(1);
    expect(await effects(request, "upload-complete")).toHaveLength(1);
    expect(await effects(request, "note")).toHaveLength(1);
    const notes = (await fakeThread(request, "sg")).items.filter((i) => i.kind === "note");
    expect(notes).toHaveLength(1);
    expect(notes[0].attachments).toHaveLength(1);
    const att = notes[0].attachments[0];
    expect(att.mime).toMatch(/^audio\/webm/);
    expect(att.name).toMatch(/\.webm$/);
    const up = await fakeUploadFull(request, att.id);
    const stats = await recStats(page);
    expect(up.complete).toBe(true);
    expect(up.size).toBe(stats.lastSize);
    expect(up.sha256).toBe(stats.lastSha);
    await expect(items(page, "note")).toHaveCount(1);
  });

  test("a typed text goes with the audio in the same note", async ({ page, request }) => {
    await setTranscribe(request, { text: TRANSCRIPT, hold: true });
    await ready(page);
    await tid(page, "composer-input").fill("Floor sketch, line 3");
    await recordClip(page);
    await tid(page, "composer-send").click();
    await expect.poll(async () => (await effects(request, "note")).length).toBe(1);
    const n = (await fakeThread(request, "sg")).items.find((i) => i.kind === "note")!;
    expect(n.body).toBe("Floor sketch, line 3");
    expect(n.attachments).toHaveLength(1);
    await expect(audioNotes(page).first()).toContainText("Floor sketch, line 3");
  });

  test("POST /transcribe is called once, with the uploaded file's path, after the note is stored", async ({ page, request }) => {
    await setTranscribe(request, { text: TRANSCRIPT, hold: true });
    await ready(page);
    await recordClip(page);
    await tid(page, "composer-send").click();
    await expect.poll(async () => (await transcribeJobs(request)).length, { timeout: 10_000 }).toBe(1);
    await page.waitForTimeout(1500); // no second call (retry, double enqueue, SSE echo)
    const jobs = await transcribeJobs(request);
    expect(jobs).toHaveLength(1);
    expect(await effects(request, "transcribe")).toHaveLength(1);
    expect(await logCount(request, "POST", "/api/v1/transcribe")).toBe(1);
    const note = (await fakeThread(request, "sg")).items.find((i) => i.kind === "note")!;
    const up = await fakeUploadFull(request, note.attachments[0].id);
    expect(up.path).toMatch(/^\/.+\.webm$/);
    expect(jobs[0].path).toBe(up.path);
    expect(jobs[0].language === null || jobs[0].language === "auto").toBe(true);
    expect(jobs[0].idempotencyKey, "the outbox idempotency key is sent").toBeTruthy();
    // order on the wire: upload complete, then the note, then the transcription
    const iComplete = await logIndex(request, "POST", "/uploads/", 0);
    const iNote = await logIndex(request, "POST", "/notes");
    const iTr = await logIndex(request, "POST", "/api/v1/transcribe");
    expect(iComplete).toBeGreaterThanOrEqual(0);
    expect(iNote).toBeGreaterThan(iComplete);
    expect(iTr).toBeGreaterThan(iNote);
  });
});

test.describe("Transcript under the audio", () => {
  test("shows Transcribing, then the transcript text under the player after transcript.done (and only then)", async ({ page, request }) => {
    await setTranscribe(request, { text: TRANSCRIPT, hold: true });
    await ready(page);
    await recordClip(page);
    await tid(page, "composer-send").click();
    const note = audioNotes(page).first();
    await expect(note).toBeVisible();
    await expect.poll(async () => (await transcribeJobs(request)).length, { timeout: 10_000 }).toBe(1);
    await expect(note.getByTestId("frag-transcribing")).toBeVisible();
    await expect(note.getByTestId("frag-transcript")).toHaveCount(0);
    await expect(note.getByTestId("frag-transcript-offline")).toHaveCount(0);
    await page.waitForTimeout(800);
    await expect(note.getByTestId("frag-transcript")).toHaveCount(0); // nothing before the event
    await finishTranscribe(request);
    await expect(note.getByTestId("frag-transcript")).toHaveText(TRANSCRIPT, { timeout: 8000 });
    await expect(note.getByTestId("frag-transcribing")).toHaveCount(0);
    await expect(items(page, "note")).toHaveCount(1); // the transcript is not a second note
    const audio = (await note.getByTestId("frag-item-audio").boundingBox())!;
    const tr = (await note.getByTestId("frag-transcript").boundingBox())!;
    expect(tr.y, "transcript sits under the audio").toBeGreaterThanOrEqual(audio.y + audio.height - 1);
    await noHScroll(page);
  });

  test("an automatic transcript.done a moment after the job (fake delay) fills in without any tap", async ({ page, request }) => {
    await setTranscribe(request, { text: TRANSCRIPT, delayMs: 1200 });
    await ready(page);
    await recordClip(page);
    await tid(page, "composer-send").click();
    await expect(audioNotes(page).first().getByTestId("frag-transcript")).toHaveText(TRANSCRIPT, { timeout: 10_000 });
    expect((await transcribeJobs(request)).filter((j) => j.state === "done")).toHaveLength(1);
  });

  test("transcript text is shown as text only (no HTML, no script)", async ({ page, request }) => {
    const evil = '<img src=x onerror="window.__pwned=1"> <b>bold?</b> and <script>window.__pwned=2</script>';
    await setTranscribe(request, { text: evil, hold: true });
    await ready(page);
    await recordClip(page);
    await tid(page, "composer-send").click();
    await expect.poll(async () => (await transcribeJobs(request)).length, { timeout: 10_000 }).toBe(1);
    await finishTranscribe(request);
    const t = audioNotes(page).first().getByTestId("frag-transcript");
    await expect(t).toHaveText(evil, { timeout: 8000 });
    expect(await t.locator("img, b, script").count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  });

  test("a transcript for some other file does not appear on this note", async ({ page, request }) => {
    await setTranscribe(request, { text: TRANSCRIPT, hold: true });
    await ready(page);
    await recordClip(page);
    await tid(page, "composer-send").click();
    await expect.poll(async () => (await transcribeJobs(request)).length, { timeout: 10_000 }).toBe(1);
    // the fake emits a transcript.done for a path the phone never sent
    await request.post("/__fake/events", { data: { type: "transcript.done", data: { path: "/other/elsewhere.webm", transcriptPath: "/other/elsewhere.txt" } } });
    await page.waitForTimeout(1000);
    await expect(audioNotes(page).first().getByTestId("frag-transcript")).toHaveCount(0);
  });
});

test.describe("Offline: record works, the note queues, transcription waits for Netting", () => {
  const goOffline = async (page: Page, request: Parameters<typeof setConnection>[0]) => {
    await setConnection(request, "server-down");
    await checkConnection(page);
    await expect.poll(async () => (await hoardState(page)).connection).toBe("server-down");
  };
  const goOnline = async (page: Page, request: Parameters<typeof setConnection>[0]) => {
    await setConnection(request, "online");
    await checkConnection(page);
    await expect.poll(async () => (await hoardState(page)).connection).toBe("online");
  };

  test("recording still works with no host; the note shows pending with 'Transcription needs Netting'; nothing reaches the fake", async ({ page, request }) => {
    await ready(page);
    await goOffline(page, request);
    await expect(tid(page, "composer-record")).toBeVisible();
    await recordClip(page);
    await tid(page, "composer-send").click();
    const note = audioNotes(page).first();
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute("data-state", "pending");
    await expect(note.getByTestId("frag-item-audio").locator("audio")).toHaveCount(1); // playable from the phone's copy
    await expect(note.getByTestId("frag-transcript-offline")).toContainText("Transcription needs Netting");
    await expect(note.getByTestId("frag-transcript")).toHaveCount(0);
    await expect.poll(() => outboxPending(page)).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(800);
    expect(await effects(request, "upload-complete")).toHaveLength(0);
    expect(await effects(request, "note")).toHaveLength(0);
    expect(await transcribeJobs(request)).toHaveLength(0);
    expect(await logCount(request, "POST", "/api/v1/transcribe")).toBe(0);
    await noHScroll(page);
  });

  test("after reconnect: one upload, one note, then one transcription with the uploaded path; the offline text goes away and the transcript arrives", async ({ page, request }) => {
    await setTranscribe(request, { text: TRANSCRIPT, hold: true });
    await ready(page);
    await goOffline(page, request);
    await recordClip(page);
    await tid(page, "composer-send").click();
    const note = audioNotes(page).first();
    await expect(note.getByTestId("frag-transcript-offline")).toBeVisible();
    expect(await transcribeJobs(request)).toHaveLength(0);
    await goOnline(page, request);
    await expect.poll(() => outboxPending(page), { timeout: 15_000 }).toBe(0);
    await expect.poll(async () => (await transcribeJobs(request)).length, { timeout: 15_000 }).toBe(1);
    await expect(note).toHaveAttribute("data-state", "sent", { timeout: 5000 });
    await expect(note.getByTestId("frag-transcript-offline")).toHaveCount(0);
    await expect(note.getByTestId("frag-transcribing")).toBeVisible();
    await page.waitForTimeout(1500); // exactly once
    expect(await transcribeJobs(request)).toHaveLength(1);
    expect(await logCount(request, "POST", "/api/v1/transcribe")).toBe(1);
    // Planner, ISSUES 45: count only the upload create (not its /complete)
    expect((await fakeLog(request)).filter((e) => e.method === "POST" && e.url === "/api/v1/uploads").length).toBe(1);
    expect(await effects(request, "upload-complete")).toHaveLength(1);
    expect(await effects(request, "note")).toHaveLength(1);
    expect(await effects(request, "transcribe")).toHaveLength(1);
    const stored = (await fakeThread(request, "sg")).items.filter((i) => i.kind === "note");
    expect(stored).toHaveLength(1);
    const up = await fakeUploadFull(request, stored[0].attachments[0].id);
    expect((await transcribeJobs(request))[0].path).toBe(up.path);
    expect(await logIndex(request, "POST", "/api/v1/transcribe"), "transcription starts only after the note").toBeGreaterThan(await logIndex(request, "POST", "/notes"));
    await finishTranscribe(request);
    await expect(note.getByTestId("frag-transcript")).toHaveText(TRANSCRIPT, { timeout: 8000 });
    await expect(items(page, "note")).toHaveCount(1);
  });

  test("two offline recordings give two notes and two transcriptions after reconnect, one each", async ({ page, request }) => {
    await setTranscribe(request, { text: TRANSCRIPT, hold: true });
    await ready(page);
    await goOffline(page, request);
    for (const text of ["First clip", "Second clip"]) {
      await tid(page, "composer-input").fill(text);
      await recordClip(page);
      await tid(page, "composer-send").click();
      await expect(items(page, "note").filter({ hasText: text })).toHaveCount(1);
    }
    expect(await transcribeJobs(request)).toHaveLength(0);
    await goOnline(page, request);
    await expect.poll(async () => (await transcribeJobs(request)).length, { timeout: 20_000 }).toBe(2);
    await page.waitForTimeout(1500);
    expect(await transcribeJobs(request)).toHaveLength(2);
    expect(await effects(request, "note")).toHaveLength(2);
    expect(await effects(request, "upload-complete")).toHaveLength(2);
    const paths = (await transcribeJobs(request)).map((j) => j.path);
    expect(new Set(paths).size).toBe(2);
  });
});

test.describe("Recording is not possible", () => {
  test("Record is hidden when MediaRecorder is missing; Note still works with text", async ({ page, request }) => {
    await ready(page, "missing");
    expect(await page.evaluate(() => "MediaRecorder" in window)).toBe(false);
    await expect(tid(page, "composer-mode-note")).toBeVisible();
    await expect(tid(page, "composer-record")).toHaveCount(0);
    await expect(tid(page, "composer-recording")).toHaveCount(0);
    await tid(page, "composer-input").fill("Text only note");
    await tid(page, "composer-send").click();
    await expect.poll(async () => (await effects(request, "note")).length).toBe(1);
    expect(await transcribeJobs(request)).toHaveLength(0);
    await noHScroll(page);
  });

  test("microphone permission denied shows a message; nothing is recorded, uploaded or sent; the composer still works", async ({ page, request }) => {
    await ready(page, "denied");
    await tid(page, "composer-record").click();
    await expect(tid(page, "composer-record-error")).toContainText(/microphone/i);
    await expect(tid(page, "composer-record-error")).toBeVisible();
    expect((await recStats(page)).getUserMedia).toBe(1);
    expect(await isRecording(page)).toBe(false);
    await expect(tid(page, "composer-recording")).toHaveCount(0);
    await expect(tid(page, "composer-audio")).toHaveCount(0);
    await expect(tid(page, "composer-send")).toBeDisabled();
    await expect(tid(page, "composer-record")).toBeVisible(); // can try again after the person allows it
    await tid(page, "composer-input").fill("Typed instead");
    await tid(page, "composer-send").click();
    await expect.poll(async () => (await effects(request, "note")).length).toBe(1);
    expect(await logCount(request, "POST", "/api/v1/uploads")).toBe(0);
    expect(await transcribeJobs(request)).toHaveLength(0);
    await noHScroll(page);
  });
});
