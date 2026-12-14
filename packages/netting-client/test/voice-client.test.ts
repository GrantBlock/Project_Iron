// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// V8 (Lydia, tests first): the scripted fake client `src/voiceTestClient.ts` (A), driven against a fake server.
// Used by V4-V7 tests and, as a model, by Hoard H12. No real WebRTC, no real network, no audio leaves the test.
//
// API (A): createVoiceTestClient({ client, transport, now? }) with
//   start({ path, mode }) -> { sessionId }      POST /voice/sessions, then transport.createAnswer(offer), POST .../answer
//   pushToTalk(clip: Uint8Array, durationMs)    transport marks ptt.start, audio, ptt.stop (same clipId); Push to talk only
//   captions: Caption[]                         every valid caption received, in order; onCaption(fn) -> unsubscribe
//   switchMode(mode), end(), status()           POST .../mode, POST .../end, GET ...; status parses VoiceSession
//   sessionId, mode                             getters
// VoiceTransport = { createAnswer(offer), sendMark(PttMark), sendAudio(clipId, bytes), onCaption(fn) -> unsubscribe, close() }.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NettingError } from "../src/index";
import { createVoiceTestClient, type VoiceTransport } from "../src/voiceTestClient";
import { fakeFetch, json, makeClient, BASE, type Call } from "./helpers";

const ISO = "2026-12-14T10:00:00.000Z";
const session = (o: Record<string, unknown> = {}) => ({ id: "vs-1", kind: "talkthrough", mode: "push_to_talk", issuesPath: "/Shared/issues.md", startedAt: ISO, state: "live", currentIssueId: "1", answered: [], deferred: [], ...o });

/** A fake server keyed by "METHOD /path" (relative to /api/v1). Keeps the session so mode/end persist. */
function fakeServer(fail: Record<string, Response> = {}) {
  let s: Record<string, unknown> = session();
  const handler = (c: Call): Response => {
    const path = new URL(c.url).pathname.replace(/^\/api\/v1/, "");
    const key = `${c.method} ${path}`;
    if (fail[key]) return fail[key];
    if (key === "POST /voice/sessions") { const b = JSON.parse(c.body ?? "{}"); s = session({ mode: b.mode, issuesPath: b.path }); return json({ sessionId: "vs-1", webrtcOffer: { type: "offer", sdp: "[sdp-offer]" } }, 201); }
    if (key === "POST /voice/sessions/vs-1/answer") return json(s);
    if (key === "POST /voice/sessions/vs-1/mode") { s = { ...s, mode: JSON.parse(c.body ?? "{}").mode }; return json(s); }
    if (key === "POST /voice/sessions/vs-1/end") { s = { ...s, state: "ended", endedAt: ISO }; return json(s); }
    if (key === "GET /voice/sessions/vs-1") return json(s);
    return json({ code: "not_found", message: "no" }, 404);
  };
  return handler;
}

function fakeTransport() {
  const log: Array<{ t: "mark" | "audio" | "answer" | "close"; v?: unknown; clipId?: string; bytes?: number }> = [];
  let on: ((c: unknown) => void) | null = null;
  const transport: VoiceTransport = {
    createAnswer: async (offer) => { log.push({ t: "answer", v: offer }); return { type: "answer", sdp: "[sdp-answer]" }; },
    sendMark: (m) => void log.push({ t: "mark", v: m }),
    sendAudio: (clipId, bytes) => void log.push({ t: "audio", clipId, bytes: bytes.byteLength }),
    onCaption: (fn) => { on = fn as (c: unknown) => void; return () => void (on = null); },
    close: () => void log.push({ t: "close" }),
  };
  return { transport, log, emit: (c: unknown) => on?.(c), marks: () => log.filter((l) => l.t === "mark").map((l) => l.v as { type: string; clipId: string; atMs: number }) };
}

function setup(fail: Record<string, Response> = {}, retries = 0) {
  const server = fakeServer(fail);
  const f = fakeFetch([], server);
  const { client } = makeClient(f, { retries });
  const t = fakeTransport();
  let clock = 1000;
  const vc = createVoiceTestClient({ client, transport: t.transport, now: () => clock });
  return { f, t, vc, tick: (ms: number) => void (clock += ms) };
}
const caught = async (p: Promise<unknown>) => p.then(() => null, (e) => e as any); // eslint-disable-line @typescript-eslint/no-explicit-any

describe("V8 voice test client: create", () => {
  it("POSTs /voice/sessions with kind, path, mode, bearer and an Idempotency-Key, then sends the WebRTC answer", async () => {
    const { f, t, vc } = setup();
    const r = await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" });
    expect(r.sessionId).toBe("vs-1");
    expect(vc.sessionId).toBe("vs-1");
    expect(vc.mode).toBe("push_to_talk");
    const [create, answer] = f.calls;
    expect(create.method).toBe("POST");
    expect(create.url).toBe(`${BASE}/api/v1/voice/sessions`);
    expect(JSON.parse(create.body!)).toEqual({ kind: "talkthrough", path: "/Shared/issues.md", mode: "push_to_talk" });
    expect(create.headers["idempotency-key"]).toBeTruthy();
    expect(create.headers.authorization).toMatch(/^Bearer /);
    expect(t.log[0]).toEqual({ t: "answer", v: { type: "offer", sdp: "[sdp-offer]" } });
    expect(answer.url).toBe(`${BASE}/api/v1/voice/sessions/vs-1/answer`);
    expect(JSON.parse(answer.body!)).toEqual({ type: "answer", sdp: "[sdp-answer]" });
  });
  it("starts in Call mode too", async () => {
    const { vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "call" });
    expect(vc.mode).toBe("call");
  });
  it("a second start while a session is live is refused locally", async () => {
    const { f, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "call" });
    const n = f.calls.length;
    expect(await caught(vc.start({ path: "/Shared/issues.md", mode: "call" }))).toBeInstanceOf(Error);
    expect(f.calls).toHaveLength(n);
  });
  it("a 503 (speech service down) rejects with NettingError, sends no marks, and leaves no session", async () => {
    const { f, t, vc } = setup({ "POST /voice/sessions": json({ code: "speech_unavailable", message: "down" }, 503) });
    const e = await caught(vc.start({ path: "/Shared/issues.md", mode: "call" }));
    expect(e).toBeInstanceOf(NettingError);
    expect(e.code).toBe("speech_unavailable");
    expect(vc.sessionId).toBeNull();
    expect(t.log).toHaveLength(0);
    expect(f.calls).toHaveLength(1);
  });
  it("a create response that is not a VoiceSessionCreated is bad_response", async () => {
    const { vc } = setup({ "POST /voice/sessions": json({ sessionId: "vs-1" }, 201) });
    expect((await caught(vc.start({ path: "/Shared/issues.md", mode: "call" }))).code).toBe("bad_response");
  });
});

describe("V8 voice test client: push to talk", () => {
  it("sends ptt.start, the audio, then ptt.stop for one clip, with times from the clock", async () => {
    const { t, vc, tick } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" });
    const p = vc.pushToTalk(new Uint8Array(3200), 2000);
    tick(2000);
    const r = await p;
    expect(t.log.slice(1).map((l) => l.t)).toEqual(["mark", "audio", "mark"]);
    const [a, b] = t.marks();
    expect(a.type).toBe("ptt.start");
    expect(b.type).toBe("ptt.stop");
    expect(b.clipId).toBe(a.clipId);
    expect(b.atMs - a.atMs).toBe(2000);
    expect(t.log.find((l) => l.t === "audio")).toMatchObject({ clipId: a.clipId, bytes: 3200 });
    expect(r.clipId).toBe(a.clipId);
  });
  it("two clips get different clipIds and ordered marks", async () => {
    const { t, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" });
    await vc.pushToTalk(new Uint8Array(10), 100);
    await vc.pushToTalk(new Uint8Array(10), 100);
    const m = t.marks();
    expect(m.map((x) => x.type)).toEqual(["ptt.start", "ptt.stop", "ptt.start", "ptt.stop"]);
    expect(m[0].clipId).not.toBe(m[2].clipId);
    expect(m[2].atMs).toBeGreaterThanOrEqual(m[1].atMs);
  });
  it("is refused before start, after end, and in Call mode (nothing is sent)", async () => {
    const { t, vc } = setup();
    expect(await caught(vc.pushToTalk(new Uint8Array(1), 10))).toBeInstanceOf(Error);
    await vc.start({ path: "/Shared/issues.md", mode: "call" });
    expect(await caught(vc.pushToTalk(new Uint8Array(1), 10))).toBeInstanceOf(Error);
    await vc.switchMode("push_to_talk");
    await vc.end();
    expect(await caught(vc.pushToTalk(new Uint8Array(1), 10))).toBeInstanceOf(Error);
    expect(t.marks()).toHaveLength(0);
  });
  it("rejects an empty clip or a non-positive duration without sending marks", async () => {
    const { t, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" });
    expect(await caught(vc.pushToTalk(new Uint8Array(0), 100))).toBeInstanceOf(Error);
    expect(await caught(vc.pushToTalk(new Uint8Array(5), 0))).toBeInstanceOf(Error);
    expect(t.marks()).toHaveLength(0);
  });
});

describe("V8 voice test client: captions", () => {
  it("collects valid captions in order and calls listeners; invalid payloads are dropped", async () => {
    const { t, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "call" });
    const seen: unknown[] = [];
    const off = vc.onCaption((c) => seen.push(c));
    t.emit({ speaker: "agent", text: "I found 2 open questions", final: true });
    t.emit({ speaker: "user", text: "merge", final: false });
    t.emit({ speaker: "robot", text: "x", final: true });
    t.emit("not a caption");
    t.emit({ speaker: "user", text: "merge it", final: true });
    expect(vc.captions.map((c) => c.text)).toEqual(["I found 2 open questions", "merge", "merge it"]);
    expect(seen).toHaveLength(3);
    off();
    t.emit({ speaker: "agent", text: "O1: Merge. Correct?", final: true });
    expect(seen).toHaveLength(3);
    expect(vc.captions).toHaveLength(4);
  });
  it("captions survive a mode switch", async () => {
    const { t, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" });
    t.emit({ speaker: "agent", text: "first", final: true });
    await vc.switchMode("call");
    t.emit({ speaker: "agent", text: "second", final: true });
    expect(vc.captions.map((c) => c.text)).toEqual(["first", "second"]);
  });
});

describe("V8 voice test client: switch mode, status, end", () => {
  it("switchMode POSTs {mode}, keeps the session id and updates mode", async () => {
    const { f, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" });
    await vc.switchMode("call");
    const c = f.calls.at(-1)!;
    expect(c.url).toBe(`${BASE}/api/v1/voice/sessions/vs-1/mode`);
    expect(JSON.parse(c.body!)).toEqual({ mode: "call" });
    expect(c.headers["idempotency-key"]).toBeTruthy();
    expect(vc.sessionId).toBe("vs-1");
    expect(vc.mode).toBe("call");
  });
  it("switching to the mode already active sends nothing (A)", async () => {
    const { f, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "call" });
    const n = f.calls.length;
    await vc.switchMode("call");
    expect(f.calls).toHaveLength(n);
  });
  it("a failed switch leaves the mode unchanged", async () => {
    const { vc } = setup({ "POST /voice/sessions/vs-1/mode": json({ code: "conflict", message: "busy" }, 409) });
    await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" });
    expect(await caught(vc.switchMode("call"))).toBeInstanceOf(NettingError);
    expect(vc.mode).toBe("push_to_talk");
  });
  it("status GETs the session and returns a parsed VoiceSession", async () => {
    const { f, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "call" });
    const s = await vc.status();
    expect(f.calls.at(-1)!.method).toBe("GET");
    expect(f.calls.at(-1)!.url).toBe(`${BASE}/api/v1/voice/sessions/vs-1`);
    expect(s).toMatchObject({ id: "vs-1", state: "live", mode: "call" });
  });
  it("status with a malformed body is bad_response; status before start is refused", async () => {
    const a = setup({ "GET /voice/sessions/vs-1": json({ id: "vs-1" }) });
    await a.vc.start({ path: "/Shared/issues.md", mode: "call" });
    expect((await caught(a.vc.status())).code).toBe("bad_response");
    expect(await caught(setup().vc.status())).toBeInstanceOf(Error);
  });
  it("end POSTs /end, closes the transport, returns the ended session; a second end sends nothing", async () => {
    const { f, t, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "call" });
    const s = await vc.end();
    expect(f.calls.at(-1)!.url).toBe(`${BASE}/api/v1/voice/sessions/vs-1/end`);
    expect(s.state).toBe("ended");
    expect(t.log.at(-1)).toEqual({ t: "close" });
    const n = f.calls.length;
    await vc.end();
    expect(f.calls).toHaveLength(n);
    expect(t.log.filter((l) => l.t === "close")).toHaveLength(1);
  });
  it("a full scripted talk-through: start PTT, clip, caption, switch to Call, end", async () => {
    const { f, t, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" });
    await vc.pushToTalk(new Uint8Array(160), 500);
    t.emit({ speaker: "user", text: "[answer-1]", final: true });
    await vc.switchMode("call");
    const s = await vc.end();
    expect(s).toMatchObject({ id: "vs-1", state: "ended" });
    expect(vc.captions).toHaveLength(1);
    expect(f.calls.map((c) => `${c.method} ${new URL(c.url).pathname.replace("/api/v1", "")}`)).toEqual([
      "POST /voice/sessions", "POST /voice/sessions/vs-1/answer", "POST /voice/sessions/vs-1/mode", "POST /voice/sessions/vs-1/end",
    ]);
  });
});

describe("V8 voice test client: no audio leaves the host", () => {
  it("audio goes only to the transport; every HTTP call is to the Netting base and carries no clip bytes", async () => {
    const { f, t, vc } = setup();
    await vc.start({ path: "/Shared/issues.md", mode: "push_to_talk" });
    await vc.pushToTalk(new Uint8Array(4096).fill(7), 1000);
    await vc.end();
    for (const c of f.calls) {
      expect(c.url.startsWith(BASE + "/api/v1/")).toBe(true);
      expect(c.body ?? "").not.toContain("\u0007\u0007\u0007");
      expect((c.body ?? "").length).toBeLessThan(512);
    }
    expect(t.log.some((l) => l.t === "audio" && l.bytes === 4096)).toBe(true);
  });
  it("the module imports no network or vendor library", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/voiceTestClient.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(/elevenlabs|openai|from "node:(net|http|https|dgram)"|\bfetch\(/i);
    expect(src.split("\n")[0]).toBe("// SPDX-License-Identifier: Apache-2.0");
    void vi;
  });
});

describe("V8 VOICE-CLIENT.md: the Hoard contract doc", () => {
  it("exists with the required headings and names every voice endpoint", async () => {
    const { existsSync, readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const p = resolve(import.meta.dirname, "../../../products/netting/docs/VOICE-CLIENT.md");
    expect(existsSync(p), p).toBe(true);
    const md = readFileSync(p, "utf8");
    const heads = md.split("\n").filter((l) => /^#{1,3}\s/.test(l)).map((l) => l.replace(/^#+\s*/, "").trim().toLowerCase());
    for (const h of ["voice client contract", "start a session", "push to talk", "call mode", "captions", "switch mode", "end and status", "errors", "test client"]) {
      expect(heads.some((x) => x.startsWith(h)), `heading: ${h}`).toBe(true);
    }
    for (const e of ["/voice/sessions", "/voice/sessions/{id}/answer", "/voice/sessions/{id}/mode", "/voice/sessions/{id}/end", "ptt.start", "ptt.stop", "VoiceSession", "Caption", "voiceTestClient", "Hoard"]) {
      expect(md, e).toContain(e);
    }
    expect(md).not.toMatch(/elevenlabs/i);
  });
  it("V8 r2: Errors states 401/403 are never retried and 503 speech_unavailable is retried with backoff 3 times", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const md = readFileSync(resolve(import.meta.dirname, "../../../products/netting/docs/VOICE-CLIENT.md"), "utf8");
    const at = md.search(/^#{1,3}\s*errors/im);
    expect(at).toBeGreaterThanOrEqual(0);
    const errors = md.slice(at).replace(/`/g, "").replace(/\s+/g, " ");
    expect(errors).toMatch(/401 and 403 are never retried/i);
    expect(errors).toMatch(/503 speech_unavailable is retried with backoff/i);
    expect(errors).toMatch(/3 times|three times/i);
  });
});

describe("V8 r2: retry policy of the scripted client", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  it("retries 503 speech_unavailable exactly 3 times with growing backoff, then throws it", async () => {
    const t = fakeTransport();
    const f = fakeFetch([], () => json({ code: "speech_unavailable", message: "down" }, 503)); // a fresh Response per call
    const vc = createVoiceTestClient({ client: makeClient(f, { retries: 3 }).client, transport: t.transport, now: () => 1000 });
    const stamps: number[] = [];
    const orig = f.calls.push.bind(f.calls);
    f.calls.push = (...c) => (stamps.push(Date.now()), orig(...c));
    const p = caught(vc.start({ path: "/Shared/issues.md", mode: "call" }));
    await vi.advanceTimersByTimeAsync(120_000);
    const e = await p;
    expect(e).toBeInstanceOf(NettingError);
    expect(e.code).toBe("speech_unavailable");
    expect(f.calls).toHaveLength(4); // 1 attempt + 3 retries
    const gaps = stamps.slice(1).map((v, i) => v - stamps[i]);
    expect(gaps[0]).toBeGreaterThan(0);
    expect(gaps[1]).toBeGreaterThan(gaps[0]);
    expect(gaps[2]).toBeGreaterThan(gaps[1]);
    expect(t.log).toHaveLength(0);
  });
  it("retries 503 then succeeds without error", async () => {
    let n = 0;
    const server = fakeServer();
    const f = fakeFetch([], (c) => (c.method === "POST" && c.url.endsWith("/voice/sessions") && n++ < 2 ? json({ code: "speech_unavailable", message: "down" }, 503) : server(c)));
    const { client } = makeClient(f, { retries: 3 });
    const vc = createVoiceTestClient({ client, transport: fakeTransport().transport, now: () => 1000 });
    const p = vc.start({ path: "/Shared/issues.md", mode: "call" });
    await vi.advanceTimersByTimeAsync(120_000);
    await expect(p).resolves.toEqual({ sessionId: "vs-1" });
    expect(f.calls.filter((c) => c.url.endsWith("/voice/sessions"))).toHaveLength(3);
  });
  for (const [status, code] of [[401, "unauthorized"], [403, "forbidden"]] as const) {
    it(`never retries ${status}`, async () => {
      const f = fakeFetch([], () => json({ code, message: "no" }, status));
      const vc = createVoiceTestClient({ client: makeClient(f, { retries: 3 }).client, transport: fakeTransport().transport, now: () => 1000 });
      const p = caught(vc.start({ path: "/Shared/issues.md", mode: "call" }));
      await vi.advanceTimersByTimeAsync(120_000);
      const e = await p;
      expect(e).toBeInstanceOf(NettingError);
      expect(f.calls).toHaveLength(1);
    });
  }
});
