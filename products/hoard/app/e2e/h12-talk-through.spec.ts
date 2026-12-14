import { expect, test, type Page } from "@playwright/test";
import { tid } from "./helpers";
import { NOTES_PATH, seedJolt } from "./helpers/jolt";
import { setSessions } from "./helpers/frag";
import { checkConnection, openPaired, resetFake, setConnection } from "./helpers/pair";
import {
  EXCHANGES, ISSUE, OPTIONS, fakeVoice, holdAndRelease, onlySession, openPreview, openThread, stubCalls, stubTransport, talkState, turnTexts, turns, voiceScript, voiceState, voiceTurn,
} from "./helpers/talk";

// H12 acceptance: Talk through screen against the fake V8 client. Selectors, transport and fake controls: TEST-CONTRACT.md "H12 test contract".
// Written before the implementation (Lydia); run at 390x844 and 360x800.

test.beforeEach(async ({ page }) => {
  await stubTransport(page);
  await openPaired(page);
  await seedJolt(page.request);
  await setSessions(page.request, [{ id: "sess-1", title: "Checkout flow", items: [{ kind: "note", body: "hello" }] }]);
  await voiceScript(page.request);
});
test.afterEach(async ({ request }) => resetFake(request));

const startFromFrag = async (page: Page) => {
  await openThread(page, "sess-1");
  await tid(page, "frag-talk-through").click();
  await expect(tid(page, "screen-talk")).toBeVisible();
};
const startFromPreview = async (page: Page) => {
  await openPreview(page);
  await tid(page, "preview-talk-through").click();
  await expect(tid(page, "screen-talk")).toBeVisible();
};
const overflow = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth);

test("Frag thread header has Talk through; it starts a talkthrough session in Push to talk", async ({ page }) => {
  await openThread(page, "sess-1");
  await expect(tid(page, "frag-talk-through")).toBeVisible();
  await tid(page, "frag-talk-through").click();
  await expect(tid(page, "screen-talk")).toBeVisible();
  await expect.poll(async () => (await fakeVoice(page.request)).sessions.length).toBe(1);
  const s = await onlySession(page.request);
  expect(s.kind).toBe("talkthrough");
  expect(s.mode).toBe("push_to_talk");
  expect(s.path).toContain("sess-1"); // (A) `frag:<sessionId>`
  await expect.poll(async () => (await fakeVoice(page.request)).sessions[0].answered).toBe(1); // the WebRTC answer was posted
  await expect.poll(async () => (await talkState(page))?.sessionId).toBe(s.id);
  const t = (await talkState(page))!;
  expect(t.mode).toBe("push_to_talk");
  await expect(tid(page, "talk-mode-push")).toHaveAttribute("aria-pressed", "true");
  await expect(tid(page, "talk-mode-call")).toHaveAttribute("aria-pressed", "false");
  await expect(tid(page, "talk-hold")).toBeVisible();
  await expect(tid(page, "talk-call-state")).toHaveCount(0);
  await expect(tid(page, "talk-end")).toBeVisible();
  // the agent's opening turns: the issue and its options, as text
  await expect(turns(page, "issue")).toContainText(ISSUE);
  await expect(turns(page, "options")).toContainText(OPTIONS);
  const calls = await stubCalls(page);
  expect(calls.indexOf("getMic")).toBeGreaterThanOrEqual(0);
  expect(calls).toContain("connect");
});

test("a .md preview has Talk through, posting the file's path; other file kinds do not", async ({ page }) => {
  await openPreview(page, "notes.md");
  await expect(tid(page, "preview-talk-through")).toBeVisible();
  await tid(page, "preview-talk-through").click();
  await expect(tid(page, "screen-talk")).toBeVisible();
  await expect.poll(async () => (await fakeVoice(page.request)).sessions.length).toBe(1);
  const s = await onlySession(page.request);
  expect(s).toMatchObject({ kind: "talkthrough", path: NOTES_PATH, mode: "push_to_talk" });
  await tid(page, "talk-end").click();
  await expect(tid(page, "screen-preview")).toBeVisible();
});

test("Talk through is only on .md previews (not png, pdf, txt)", async ({ page }) => {
  for (const name of ["site-photo.png", "plain.txt"]) {
    await page.goto("/hoard/");
    await openPreview(page, name);
    await expect(tid(page, "preview-talk-through"), name).toHaveCount(0);
  }
});

test("hold and release produces a user turn and the agent's text reply, in order", async ({ page }) => {
  await startFromFrag(page);
  await expect(turns(page, "issue")).toHaveCount(1);
  await expect(tid(page, "talk-hold")).toHaveAttribute("data-state", "idle");
  const box = (await tid(page, "talk-hold").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(tid(page, "talk-hold")).toHaveAttribute("data-state", "recording");
  await expect.poll(async () => (await talkState(page))?.state).toBe("recording");
  expect((await stubCalls(page)).some((c) => c.startsWith("startClip:"))).toBe(true);
  expect(await turns(page, "user").count()).toBe(0); // nothing until release
  await page.mouse.up();
  await expect(tid(page, "talk-hold")).toHaveAttribute("data-state", "idle");
  await expect(turns(page, "user")).toHaveCount(1, { timeout: 5_000 });
  await expect(turns(page, "user")).toContainText(EXCHANGES[0].user);
  await expect(turns(page, "agent")).toHaveCount(1, { timeout: 5_000 });
  await expect(turns(page, "agent")).toContainText(EXCHANGES[0].agent);
  const roles = (await turnTexts(page)).map((t) => t.split("|")[0]);
  expect(roles).toEqual(["issue", "options", "user", "agent"]);
  const v = await fakeVoice(page.request);
  expect(v.clips).toEqual([{ sessionId: v.sessions[0].id, userText: EXCHANGES[0].user }]);
  expect((await stubCalls(page)).some((c) => c.startsWith("stopClip:"))).toBe(true);
  // a second hold takes the next scripted exchange
  await holdAndRelease(page);
  await expect(turns(page, "agent")).toHaveCount(2, { timeout: 5_000 });
  await expect(turns(page, "user").nth(1)).toContainText(EXCHANGES[1].user);
  await expect(turns(page, "agent").nth(1)).toContainText(EXCHANGES[1].agent);
});

test("a turn the agent sends on its own (no clip) appears in the transcript as text", async ({ page }) => {
  await startFromFrag(page);
  await voiceTurn(page.request, "agent", "Heads up: two issues left.");
  await expect(turns(page, "agent")).toContainText("Heads up: two issues left.", { timeout: 5_000 });
});

test("switching to Call mid-session keeps the session id and the transcript", async ({ page }) => {
  await startFromFrag(page);
  await holdAndRelease(page);
  await expect(turns(page, "agent")).toHaveCount(1, { timeout: 5_000 });
  const before = await turnTexts(page);
  const sid = (await onlySession(page.request)).id;
  expect((await talkState(page))?.sessionId).toBe(sid);

  await tid(page, "talk-mode-call").click();
  await expect(tid(page, "talk-mode-call")).toHaveAttribute("aria-pressed", "true");
  await expect(tid(page, "talk-mode-push")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => (await onlySession(page.request)).modeSwitches).toEqual(["call"]); // POST /voice/sessions/{id}/mode { mode }
  const after = await fakeVoice(page.request);
  expect(after.sessions).toHaveLength(1); // no new session
  expect(after.sessions[0].id).toBe(sid);
  await expect.poll(async () => (await talkState(page))?.mode).toBe("call");
  expect((await talkState(page))?.sessionId).toBe(sid);
  expect(await turnTexts(page)).toEqual(before); // same turns, same ids
  await expect(tid(page, "talk-hold")).toHaveCount(0); // hands-free
  await expect(tid(page, "talk-call-state")).toBeVisible();
  expect(await stubCalls(page)).toContain("setMode:call");

  // call state indicator follows the agent: listening / speaking / interrupted
  for (const st of ["listening", "speaking", "interrupted"] as const) {
    await voiceState(page.request, st);
    await expect(tid(page, "talk-call-state")).toHaveAttribute("data-state", st, { timeout: 5_000 });
    await expect(tid(page, "talk-call-state")).toContainText(new RegExp(st, "i"));
    await expect.poll(async () => (await talkState(page))?.state).toBe(st);
  }
  // spoken turns still reach the transcript as text
  await voiceTurn(page.request, "user", "Skip this one.");
  await voiceTurn(page.request, "agent", "Skipped.");
  await expect(turns(page, "agent").last()).toContainText("Skipped.", { timeout: 5_000 });
  expect((await turnTexts(page)).slice(0, before.length)).toEqual(before);

  // and back to Push to talk, still the same session
  await tid(page, "talk-mode-push").click();
  await expect.poll(async () => (await onlySession(page.request)).modeSwitches).toEqual(["call", "push_to_talk"]);
  await expect(tid(page, "talk-hold")).toBeVisible();
  expect((await talkState(page))?.sessionId).toBe(sid);
  expect((await fakeVoice(page.request)).sessions).toHaveLength(1);
});

test("End posts /end and returns to the Frag thread it came from", async ({ page }) => {
  await startFromFrag(page);
  await holdAndRelease(page);
  await expect(turns(page, "agent")).toHaveCount(1, { timeout: 5_000 });
  await tid(page, "talk-end").click();
  await expect(tid(page, "frag-thread")).toBeVisible();
  await expect(tid(page, "screen-talk")).toHaveCount(0);
  await expect.poll(async () => (await onlySession(page.request)).ended).toBe(1);
  expect(await talkState(page)).toBeNull();
  expect(await stubCalls(page)).toContain("close");
  expect((await fakeVoice(page.request)).sessions).toHaveLength(1);
});

test("End from a .md preview returns to that preview", async ({ page }) => {
  await startFromPreview(page);
  await tid(page, "talk-end").click();
  await expect(tid(page, "screen-preview")).toBeVisible();
  await expect.poll(async () => (await onlySession(page.request)).ended).toBe(1);
  expect(await talkState(page)).toBeNull();
});

test("no host reachable: Talk through is hidden (removed) on the Frag thread and on a .md preview", async ({ page }) => {
  // Planner, ISSUES 53: list the folders once online, so Jolt has saved copies offline.
  await openPreview(page, "notes.md");
  await page.goto("/hoard/");
  await openThread(page, "sess-1");
  await expect(tid(page, "frag-talk-through")).toBeVisible();
  await setConnection(page.request, "server-down");
  await checkConnection(page);
  await expect.poll(async () => (await (await page.evaluate(() => (window as unknown as { __hoard: { state: () => { connection: string } } }).__hoard.state())).connection)).toBe("server-down");
  await expect(tid(page, "frag-talk-through")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /talk through/i })).toHaveCount(0);
  await openPreview(page, "notes.md");
  await expect(tid(page, "preview-talk-through")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /talk through/i })).toHaveCount(0);
  // it comes back when the host answers
  await setConnection(page.request, "online");
  await checkConnection(page);
  await expect(tid(page, "preview-talk-through")).toBeVisible();
  expect((await fakeVoice(page.request)).sessions).toHaveLength(0);
});

test("microphone permission denied: a message, no session, the screen stays usable", async ({ page }) => {
  await page.evaluate(() => { (window as unknown as { __voiceStub: { denyMic: boolean } }).__voiceStub.denyMic = true; });
  await openThread(page, "sess-1");
  await tid(page, "frag-talk-through").click();
  await expect(tid(page, "screen-talk")).toBeVisible();
  await expect(tid(page, "talk-mic-denied")).toBeVisible();
  await expect(tid(page, "talk-mic-denied")).toContainText(/microphone/i);
  expect((await fakeVoice(page.request)).sessions).toHaveLength(0); // nothing started without the mic
  expect((await talkState(page))?.sessionId ?? null).toBeNull();
  await expect(tid(page, "talk-hold")).toBeDisabled();
  await tid(page, "talk-end").click(); // End leaves the screen
  await expect(tid(page, "frag-thread")).toBeVisible();
  await expect(tid(page, "talk-mic-denied")).toHaveCount(0);
});

test("layout: no horizontal scroll; hold, modes and End are >= 44px and in the viewport", async ({ page }) => {
  await startFromFrag(page);
  await expect(turns(page, "options")).toBeVisible();
  for (const id of ["talk-hold", "talk-mode-push", "talk-mode-call", "talk-end"]) {
    await expect(tid(page, id)).toBeInViewport();
    const b = (await tid(page, id).boundingBox())!;
    expect(b.width, id).toBeGreaterThanOrEqual(44 - 1);
    expect(b.height, id).toBeGreaterThanOrEqual(44 - 1);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await tid(page, "talk-mode-call").click();
  await expect(tid(page, "talk-call-state")).toBeInViewport();
  await expect(tid(page, "talk-end")).toBeInViewport();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  // long transcripts scroll inside the list, not the page
  for (let i = 0; i < 12; i++) await voiceTurn(page.request, "agent", `Turn ${i}: ` + "words ".repeat(20));
  await expect(turns(page, "agent")).toHaveCount(12, { timeout: 8_000 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await expect(tid(page, "talk-end")).toBeInViewport();
});
