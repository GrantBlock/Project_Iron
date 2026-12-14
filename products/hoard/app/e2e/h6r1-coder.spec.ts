import { expect, test, type Page } from "@playwright/test";
import { hoardState, tid } from "./helpers";
import { fakePost, openPaired, resetFake, setConnection, checkConnection } from "./helpers/pair";
import { PHOTO_A, effects, fakeThread, fragState, items, openFragList, openSession, sessionRow, setAnswer, setSessions, type FragSessionSeed } from "./helpers/frag";
import { GPS_MARK, makeGpsJpeg, readExif } from "./helpers/jolt";

// H6 review r1 regressions (Coder, Hrongar). Not Lydia's acceptance tests: streams keyed per answer and finished by a
// re-read after reconnect, two Asks at once, switching sessions mid-stream, a failed photo upload posts no note, script
// and HTML in thread text stay inert, GPS stripped from a Frag photo.

const SESSIONS: FragSessionSeed[] = [
  { id: "sa", title: "Alpha session", updatedAt: "2026-12-13T21:00:00.000Z", items: [{ kind: "message", body: "Earlier question", fromDevice: "[phone-1]", createdAt: "2026-12-13T20:00:00.000Z" }] },
  { id: "sb", title: "Beta session", updatedAt: "2026-12-12T21:00:00.000Z", items: [] },
];
const TEXT = "A slow answer streamed in many small pieces so the test can cut in.";

test.beforeEach(async ({ request }) => {
  await resetFake(request);
  await setSessions(request, SESSIONS);
});
test.afterEach(async ({ request }) => resetFake(request));

const ready = (page: Page) => openPaired(page, { reset: false });
const send = async (page: Page, text: string) => {
  await tid(page, "composer-input").fill(text);
  await tid(page, "composer-send").click();
};

test("reconnect mid-stream with frag.done lost: the server's answer replaces the partial once, streaming ends", async ({ page, request }) => {
  await setAnswer(request, { text: TEXT, chunkSize: 4, delayMs: 150 });
  await ready(page);
  await openSession(page, "sa");
  await send(page, "Cut me off");
  await expect(tid(page, "frag-streaming")).toHaveCount(1, { timeout: 5000 });
  // The phone loses Netting while the answer is still streaming; the server finishes and forgets its events.
  await setConnection(request, "no-tailnet");
  await fakePost(request, "/__fake/events/drop");
  // (read through /__fake/state: the API itself is cut off for everyone while no-tailnet)
  const fakeAnswers = async () => ((await (await request.get("/__fake/state")).json()).items as { sessionId: string; kind: string }[]).filter((i) => i.sessionId === "sa" && i.kind === "answer").length;
  await expect.poll(fakeAnswers, { timeout: 15_000 }).toBe(1);
  await fakePost(request, "/__fake/events/forget");
  await setConnection(request, "online");
  await checkConnection(page);
  await expect(tid(page, "frag-streaming")).toHaveCount(0, { timeout: 20_000 });
  await expect(items(page, "answer").filter({ hasText: TEXT })).toHaveCount(1);
  await expect.poll(async () => (await fragState(page)).streaming).toBe(false);
});

test("a reconnect with replayed events (overlap) never doubles the streaming text", async ({ page, request }) => {
  await setAnswer(request, { text: TEXT, chunkSize: 4, delayMs: 120 });
  await fakePost(request, "/__fake/events/config", { overlap: 5 });
  await ready(page);
  await openSession(page, "sa");
  await send(page, "Replay me");
  await expect(tid(page, "frag-streaming")).toHaveCount(1, { timeout: 5000 });
  await fakePost(request, "/__fake/events/drop");
  const seen: string[] = [];
  while ((await tid(page, "frag-streaming").count()) > 0 && seen.length < 400) {
    const t = await tid(page, "frag-streaming-text").first().innerText({ timeout: 250 }).catch(() => "");
    if (t) seen.push(t);
    await page.waitForTimeout(50);
  }
  for (const t of seen) expect(TEXT.startsWith(t), `"${t}" is a prefix of the answer`).toBe(true);
  await expect(items(page, "answer").filter({ hasText: TEXT })).toHaveCount(1);
});

test("two Asks in one session: two streams side by side, two answers, nothing mixed", async ({ page, request }) => {
  await setAnswer(request, { text: TEXT, chunkSize: 4, delayMs: 200 });
  await ready(page);
  await openSession(page, "sa");
  await send(page, "First of two");
  await send(page, "Second of two");
  await expect(tid(page, "frag-streaming")).toHaveCount(2, { timeout: 5000 });
  const ids = await tid(page, "frag-streaming").evaluateAll((els) => els.map((e) => e.getAttribute("data-item-id")));
  expect(new Set(ids).size).toBe(2);
  for (const t of await tid(page, "frag-streaming-text").allInnerTexts()) expect(TEXT.startsWith(t)).toBe(true);
  await expect(tid(page, "frag-streaming")).toHaveCount(0, { timeout: 20_000 });
  await expect(items(page, "answer").filter({ hasText: TEXT })).toHaveCount(2);
  expect(await effects(request, "message")).toHaveLength(2);
  await expect.poll(async () => (await fragState(page)).streaming).toBe(false);
});

test("switching sessions mid-stream: the other thread shows no stream; back, the answer is there once", async ({ page, request }) => {
  await setAnswer(request, { text: TEXT, chunkSize: 4, delayMs: 150 });
  await ready(page);
  await openSession(page, "sa");
  await send(page, "Answer while I look elsewhere");
  await expect(tid(page, "frag-streaming")).toHaveCount(1, { timeout: 5000 });
  await tid(page, "frag-back").click();
  await sessionRow(page, "sb").click();
  await expect(tid(page, "frag-thread-title")).toHaveText("Beta session");
  await expect(tid(page, "frag-streaming")).toHaveCount(0);
  expect((await fragState(page)).streaming, "the Alpha answer is still streaming").toBe(true);
  await expect.poll(async () => (await fragState(page)).streaming, { timeout: 20_000 }).toBe(false);
  await tid(page, "frag-back").click();
  await sessionRow(page, "sa").click();
  await expect(items(page, "answer").filter({ hasText: TEXT })).toHaveCount(1);
  await expect(tid(page, "frag-streaming")).toHaveCount(0);
});

test("a photo upload Netting refuses: no note is posted, the note says why, Retry sends it once", async ({ page, request }) => {
  await ready(page);
  await openSession(page, "sb");
  await tid(page, "composer-mode-note").click();
  await fakePost(request, "/__fake/fail", { match: "POST /api/v1/uploads", status: 400, times: 1 });
  await tid(page, "composer-photo-input").setInputFiles([PHOTO_A()]);
  await expect(tid(page, "composer-attachment")).toHaveCount(1);
  await send(page, "Note whose photo fails");
  const shown = items(page, "note").filter({ hasText: "Note whose photo fails" });
  await expect(shown).toHaveAttribute("data-state", "failed", { timeout: 10_000 });
  await expect(shown.getByTestId("frag-item-error")).toContainText(/photo/i);
  await expect(shown.getByTestId("frag-item-error")).toContainText(/nothing was posted/i);
  expect(await effects(request, "note"), "no note without its photo").toHaveLength(0);
  await shown.getByTestId("frag-item-retry").click();
  await expect.poll(async () => (await effects(request, "note")).length, { timeout: 10_000 }).toBe(1);
  const note = (await fakeThread(request, "sb")).items.find((i) => i.body === "Note whose photo fails")!;
  expect(note.attachments).toHaveLength(1);
  await expect(items(page, "note").filter({ hasText: "Note whose photo fails" })).toHaveCount(1);
  await expect(items(page, "note").filter({ hasText: "Note whose photo fails" })).toHaveAttribute("data-state", "sent");
});

test("a failed Ask (photo refused) can be removed; nothing was posted", async ({ page, request }) => {
  await ready(page);
  await openSession(page, "sb");
  await fakePost(request, "/__fake/fail", { match: "POST /api/v1/uploads", status: 400, times: 1 });
  await tid(page, "composer-photo-input").setInputFiles([PHOTO_A()]);
  await expect(tid(page, "composer-attachment")).toHaveCount(1);
  await send(page, "Ask whose photo fails");
  const shown = items(page, "message").filter({ hasText: "Ask whose photo fails" });
  await expect(shown).toHaveAttribute("data-state", "failed", { timeout: 10_000 });
  await expect(shown.getByTestId("frag-item-error")).toContainText(/photo could not be uploaded/i);
  expect(await effects(request, "message")).toHaveLength(0);
  await shown.getByTestId("frag-item-remove").click();
  await expect(shown).toHaveCount(0);
});

test("script and HTML in thread text, titles and summaries stay text and never run", async ({ page, request }) => {
  const evil = '<img src=x onerror="window.h6xss=1"><script>window.h6xss=2</script> **bold** [x](javascript:window.h6xss=3)';
  await setSessions(request, [{ id: "sx", title: '<b onmouseover="window.h6xss=4">Title</b>', summary: evil, items: [{ kind: "answer", body: evil, fromDevice: "[pc-1]" }] }]);
  await ready(page);
  await openFragList(page);
  await sessionRow(page, "sx").click();
  await expect(tid(page, "frag-thread")).toBeVisible();
  await expect(items(page, "answer")).toContainText("<img src=x");
  await expect(tid(page, "frag-thread-title")).toContainText("<b onmouseover");
  await expect(items(page, "answer").locator("strong")).toHaveText("bold"); // Markdown rendered (H5's renderer)
  expect(await tid(page, "frag-thread").locator("img, script, a[href^='javascript']").count()).toBe(0);
  await tid(page, "frag-thread-title").hover();
  expect(await page.evaluate(() => (window as unknown as { h6xss?: number }).h6xss)).toBeUndefined();
});

test("a JPEG with GPS attached to a Frag note reaches Netting without its location", async ({ page, request }) => {
  await ready(page);
  const jpeg = await makeGpsJpeg(page);
  expect(readExif(jpeg).hasGpsPointer, "the source photo has GPS").toBe(true);
  await openSession(page, "sb");
  await tid(page, "composer-mode-note").click();
  await tid(page, "composer-photo-input").setInputFiles([{ name: "gps.jpg", mimeType: "image/jpeg", buffer: jpeg }]);
  await expect(tid(page, "composer-attachment-note")).toHaveText("Location removed");
  await send(page, "Photo with GPS");
  await expect.poll(async () => (await effects(request, "note")).length, { timeout: 10_000 }).toBe(1);
  const note = (await fakeThread(request, "sb")).items.find((i) => i.body === "Photo with GPS")!;
  const res = await request.get(`/__fake/uploads/${note.attachments[0].id}/bytes`);
  expect(res.status()).toBe(200);
  const sent = Buffer.from(await res.body());
  const info = readExif(sent);
  expect(info.isJpeg).toBe(true);
  expect(info.hasGpsPointer, "no GPS pointer left").toBe(false);
  expect(sent.includes(Buffer.from(GPS_MARK)), "no GPS bytes left").toBe(false);
  expect((await hoardState(page)).connection).toBe("online");
});
