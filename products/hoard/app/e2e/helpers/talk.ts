import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { hoardState, tid } from "../helpers";
import { fakePost } from "./pair";
import { openFolders, row } from "./jolt";

// H12 shared helpers (Lydia). Selectors, the transport and fake controls: TEST-CONTRACT.md, "H12 test contract".

export type TalkState = { sessionId: string | null; mode: "push_to_talk" | "call"; state: string } | null;
export type FakeVoiceSession = { id: string; kind: string; path: string; mode: string; answered: number; ended: number; modeSwitches: string[] };
export type FakeVoice = { sessions: FakeVoiceSession[]; clips: { sessionId: string; userText: string }[] };
export type Exchange = { user: string; agent: string };

export const ISSUE = "Issue 1 of 2: which database for the pilot?";
export const OPTIONS = "Options: A) Postgres, B) SQLite";
export const EXCHANGES: Exchange[] = [
  { user: "Option A, Postgres.", agent: "Confirmed: Postgres for the pilot. Next issue?" },
  { user: "Defer the next one.", agent: "Deferred issue 2." },
];

export const talkState = async (page: Page) => (await hoardState(page)).talk as TalkState;

/** The stubbed `voiceTransport` (no getUserMedia, no real WebRTC). Call BEFORE `openPaired` (it is an init script). */
export async function stubTransport(page: Page, opts: { denyMic?: boolean } = {}) {
  await page.addInitScript((o) => {
    // Planner, ISSUES 51: typed (was Record<string, any>).
    const w = window as unknown as { __voiceStub: { calls: string[]; denyMic: boolean }; __hoardVoiceTransport: unknown };
    const calls: string[] = [];
    w.__voiceStub = { calls, denyMic: !!o.denyMic };
    w.__hoardVoiceTransport = {
      async getMic() { calls.push("getMic"); if (w.__voiceStub.denyMic) throw new DOMException("Permission denied", "NotAllowedError"); },
      async connect(offer: unknown) { calls.push("connect"); return { answer: { type: "answer", sdp: "fake-answer-for-" + String((offer as { sdp?: string })?.sdp ?? "") } }; },
      startClip(sessionId: string) { calls.push("startClip:" + sessionId); },
      async stopClip(sessionId: string) {
        calls.push("stopClip:" + sessionId);
        await fetch("/__fake/voice/clip", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId }) });
      },
      setMode(mode: string) { calls.push("setMode:" + mode); },
      close() { calls.push("close"); },
    };
  }, opts);
}
export const stubCalls = (page: Page) => page.evaluate(() => (window as unknown as { __voiceStub: { calls: string[] } }).__voiceStub.calls);

export const voiceScript = (r: APIRequestContext, issue: string = ISSUE, options: string = OPTIONS, exchanges: Exchange[] = EXCHANGES) =>
  fakePost(r, "/__fake/voice/script", { issue, options, exchanges });
export const voiceState = (r: APIRequestContext, state: "listening" | "speaking" | "interrupted", sessionId?: string) => fakePost(r, "/__fake/voice/state", { sessionId, state });
export const voiceTurn = (r: APIRequestContext, role: "user" | "agent", text: string, sessionId?: string) => fakePost(r, "/__fake/voice/turn", { sessionId, role, text });
export async function fakeVoice(r: APIRequestContext): Promise<FakeVoice> {
  const res = await r.get("/__fake/voice");
  expect(res.status(), "GET /__fake/voice (H12 contract)").toBe(200);
  return res.json();
}
export async function onlySession(r: APIRequestContext): Promise<FakeVoiceSession> {
  const v = await fakeVoice(r);
  expect(v.sessions).toHaveLength(1);
  return v.sessions[0];
}

export const turns = (page: Page, role?: string) => (role ? page.locator(`[data-testid="talk-turn"][data-role="${role}"]`) : tid(page, "talk-turn"));
export const turnTexts = (page: Page) => tid(page, "talk-turn").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-role")}|${e.getAttribute("data-id")}|${(e.textContent ?? "").trim()}`));

/** Hold `talk-hold` for `ms`, then release (mouse events fire pointer events in Chromium). */
export async function holdAndRelease(page: Page, ms = 300) {
  const box = (await tid(page, "talk-hold").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

/** Frag tab -> session thread (entry point 1). */
export async function openThread(page: Page, id: string) {
  await tid(page, "tab-frag").click();
  await expect(tid(page, "frag-session-list")).toBeVisible();
  await page.locator(`[data-testid="frag-session-row"][data-session-id="${id}"]`).click();
  await expect(tid(page, "frag-thread")).toBeVisible();
}
/** Jolt -> Hoard/Projects -> preview of a file (entry point 2). */
export async function openPreview(page: Page, name = "notes.md") {
  await tid(page, "tab-jolt").click();
  await expect(tid(page, "screen-jolt")).toBeVisible();
  await openFolders(page, ["Hoard", "Projects"]);
  await row(page, name).click();
  await expect(tid(page, "screen-preview")).toBeVisible();
}
