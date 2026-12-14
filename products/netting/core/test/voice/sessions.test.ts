// SPDX-License-Identifier: AGPL-3.0-only
// V4 core side: /api/v1/voice/sessions relayed to the speech adapter (fake). Synthetic data only; no WebRTC, no audio. See TEST-CONTRACT.md "V4".
import { describe, it, expect, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { startVoiceEnv, closeVoice, member, create, FakeSpeech, type VEnv } from "./helpers";

afterEach(closeVoice);

/** SpeechAdapter voice methods (A, added by V4): the speech service owns the WebRTC session; core only relays SDP and mode. */
class FakeVoiceSpeech extends FakeSpeech {
  created: Array<{ mode: string; path: string; userId: string }> = [];
  answers: Array<{ id: string; answer: unknown }> = [];
  modes: Array<{ id: string; mode: string }> = [];
  ended: string[] = [];
  down: Error | null = null;
  live = new Map<string, { mode: string; path: string }>();
  async voiceCreate(a: { mode: string; path: string; userId: string }) {
    if (this.down) throw this.down;
    this.created.push(a);
    const sessionId = `vs-${this.created.length}`;
    this.live.set(sessionId, { mode: a.mode, path: a.path });
    return { sessionId, webrtcOffer: { type: "offer", sdp: `v=0 [fake sdp ${sessionId}]` } };
  }
  async voiceAnswer(id: string, answer: unknown) { if (this.down) throw this.down; this.answers.push({ id, answer }); }
  async voiceMode(id: string, mode: string) { if (this.down) throw this.down; this.modes.push({ id, mode }); this.live.get(id)!.mode = mode; }
  async voiceEnd(id: string) { if (this.down) throw this.down; this.ended.push(id); }
  async voiceState(id: string) { if (this.down) throw this.down; const s = this.live.get(id); return { state: this.ended.includes(id) ? "ended" : "live", mode: s?.mode, currentIssueId: null, answered: [], deferred: [] }; }
}

async function setup(scopes?: string[]) {
  const speech = new FakeVoiceSpeech();
  const env = await startVoiceEnv({ speech });
  const m = await member(env, "[member-1]", scopes);
  expect((await create(env, m.token, "issues/[open-issues].md", "1. Which hardware?\n2. Merge?\n")).status).toBe(201);
  return { env, m, speech };
}
const start = (env: VEnv, token: string, body: unknown = { kind: "talkthrough", path: "issues/[open-issues].md", mode: "call" }) =>
  env.req("POST", "/voice/sessions", { token, json: body });
const OFFER = { type: "answer", sdp: "v=0 [fake answer sdp]" };

describe("POST /voice/sessions", () => {
  it("returns { sessionId, webrtcOffer } relayed from the speech adapter, with the caller and path", async () => {
    const { env, m, speech } = await setup();
    const r = await start(env, m.token);
    expect([200, 201]).toContain(r.status);
    expect(Object.keys(r.body).sort()).toEqual(["sessionId", "webrtcOffer"]);
    expect(r.body.sessionId).toBe("vs-1");
    expect(r.body.webrtcOffer).toEqual({ type: "offer", sdp: "v=0 [fake sdp vs-1]" });
    expect(speech.created).toEqual([{ mode: "call", path: "issues/[open-issues].md", userId: m.userId }]);
  });
  it("accepts both modes", async () => {
    const { env, m, speech } = await setup();
    expect([200, 201]).toContain((await start(env, m.token, { kind: "talkthrough", path: "issues/[open-issues].md", mode: "push_to_talk" })).status);
    expect(speech.created[0].mode).toBe("push_to_talk");
  });
  it.each([
    ["no kind", { path: "issues/[open-issues].md", mode: "call" }],
    ["other kind", { kind: "chat", path: "issues/[open-issues].md", mode: "call" }],
    ["no path", { kind: "talkthrough", mode: "call" }],
    ["bad mode", { kind: "talkthrough", path: "issues/[open-issues].md", mode: "walkie" }],
    ["no mode", { kind: "talkthrough", path: "issues/[open-issues].md" }],
    ["non-string path", { kind: "talkthrough", path: 5, mode: "call" }],
  ])("400 for %s, nothing created", async (_n, body) => {
    const { env, m, speech } = await setup();
    const r = await start(env, m.token, body);
    expect(r.status).toBe(400);
    expect(typeof r.body.code).toBe("string");
    expect(speech.created).toEqual([]);
  });
  it("404 for a missing file or another user's file (A: path is in the caller's NT06 store)", async () => {
    const { env, m, speech } = await setup();
    expect((await start(env, m.token, { kind: "talkthrough", path: "nope.md", mode: "call" })).status).toBe(404);
    const other = await member(env, "[member-2]");
    expect((await start(env, other.token)).status).toBe(404);
    expect(speech.created).toEqual([]);
  });
  it("401 without a token, 403 without scope voice", async () => {
    const { env, m } = await setup();
    expect((await start(env, "")).status).toBe(401);
    const noVoice = await member(env, "[member-3]", ["status", "files:read"]);
    expect((await start(env, noVoice.token)).status).toBe(403);
    void m;
  });
  it("any device kind with scope voice may start one (A: Hoard-only is not enforced)", async () => {
    const { env, m } = await setup(); // member() pairs a pc
    expect([200, 201]).toContain((await start(env, m.token)).status);
  });
  it("speech service down -> 503 speech_unavailable, no internals, core healthy", async () => {
    const { env, m, speech } = await setup();
    speech.down = new Error("connect ECONNREFUSED 127.0.0.1:9999 secret-internal");
    const r = await start(env, m.token);
    expect(r.status).toBe(503);
    expect(r.body.code).toBe("speech_unavailable");
    expect(r.text).not.toMatch(/ECONNREFUSED|secret-internal|127\.0\.0\.1/);
    speech.down = null;
    expect([200, 201]).toContain((await start(env, m.token)).status);
  });
  it("does not leak the file body or audio into the response", async () => {
    const { env, m } = await setup();
    const r = await start(env, m.token);
    expect(r.text).not.toContain("Which hardware");
  });
});

describe("answer, mode, end, state", () => {
  async function live() { const s = await setup(); const r = await start(s.env, s.m.token); return { ...s, id: r.body.sessionId as string }; }

  it("POST /answer relays the WebRTC answer", async () => {
    const { env, m, speech, id } = await live();
    const r = await env.req("POST", `/voice/sessions/${id}/answer`, { token: m.token, json: { webrtcAnswer: OFFER } });
    expect([200, 204]).toContain(r.status);
    expect(speech.answers).toEqual([{ id, answer: OFFER }]);
  });
  it("POST /answer 400 without webrtcAnswer", async () => {
    const { env, m, speech, id } = await live();
    expect((await env.req("POST", `/voice/sessions/${id}/answer`, { token: m.token, json: {} })).status).toBe(400);
    expect(speech.answers).toEqual([]);
  });
  it("POST /mode switches and GET shows it; bad mode 400", async () => {
    const { env, m, speech, id } = await live();
    const r = await env.req("POST", `/voice/sessions/${id}/mode`, { token: m.token, json: { mode: "push_to_talk" } });
    expect([200, 204]).toContain(r.status);
    expect(speech.modes).toEqual([{ id, mode: "push_to_talk" }]);
    const g = await env.req("GET", `/voice/sessions/${id}`, { token: m.token });
    expect(g.status).toBe(200);
    expect(g.body).toMatchObject({ sessionId: id, mode: "push_to_talk", state: "live", answered: [], deferred: [] });
    expect((await env.req("POST", `/voice/sessions/${id}/mode`, { token: m.token, json: { mode: "x" } })).status).toBe(400);
    expect(speech.modes).toHaveLength(1);
  });
  it("POST /end ends it once; a second end is 200/204 and calls the adapter once (A: idempotent)", async () => {
    const { env, m, speech, id } = await live();
    expect([200, 204]).toContain((await env.req("POST", `/voice/sessions/${id}/end`, { token: m.token, json: {} })).status);
    expect([200, 204]).toContain((await env.req("POST", `/voice/sessions/${id}/end`, { token: m.token, json: {} })).status);
    expect(speech.ended).toEqual([id]);
    expect((await env.req("GET", `/voice/sessions/${id}`, { token: m.token })).body.state).toBe("ended");
  });
  it("answer or mode on an ended session is 409", async () => {
    const { env, m, id } = await live();
    await env.req("POST", `/voice/sessions/${id}/end`, { token: m.token, json: {} });
    expect((await env.req("POST", `/voice/sessions/${id}/mode`, { token: m.token, json: { mode: "call" } })).status).toBe(409);
    expect((await env.req("POST", `/voice/sessions/${id}/answer`, { token: m.token, json: { webrtcAnswer: OFFER } })).status).toBe(409);
  });
  it("unknown id is 404 on every route", async () => {
    const { env, m } = await setup();
    for (const [method, p, json] of [["GET", "", undefined], ["POST", "/answer", { webrtcAnswer: OFFER }], ["POST", "/mode", { mode: "call" }], ["POST", "/end", {}]] as const)
      expect((await env.req(method, `/voice/sessions/nope${p}`, { token: m.token, json })).status).toBe(404);
  });
  it("per user: another user (admin included) gets 404 and the adapter is never called", async () => {
    const { env, m, speech, id } = await live();
    const other = await member(env, "[member-2]");
    for (const token of [other.token, env.adminToken]) {
      expect((await env.req("GET", `/voice/sessions/${id}`, { token })).status).toBe(404);
      expect((await env.req("POST", `/voice/sessions/${id}/answer`, { token, json: { webrtcAnswer: OFFER } })).status).toBe(404);
      expect((await env.req("POST", `/voice/sessions/${id}/mode`, { token, json: { mode: "call" } })).status).toBe(404);
      expect((await env.req("POST", `/voice/sessions/${id}/end`, { token, json: {} })).status).toBe(404);
    }
    expect(speech.answers).toEqual([]); expect(speech.modes).toEqual([]); expect(speech.ended).toEqual([]);
    expect((await env.req("GET", `/voice/sessions/${id}`, { token: m.token })).status).toBe(200);
  });
  it("401 without a token, 403 without voice on every route", async () => {
    const { env, id } = await live();
    const noVoice = await member(env, "[member-3]", ["status"]);
    for (const token of ["", noVoice.token]) {
      const want = token ? 403 : 401;
      expect((await env.req("GET", `/voice/sessions/${id}`, { token })).status).toBe(want);
      expect((await env.req("POST", `/voice/sessions/${id}/end`, { token, json: {} })).status).toBe(want);
    }
  });
  it("adapter failure on answer/mode/end -> 503 speech_unavailable", async () => {
    const { env, m, speech, id } = await live();
    speech.down = new Error("boom internal");
    for (const [p, json] of [["/answer", { webrtcAnswer: OFFER }], ["/mode", { mode: "call" }], ["/end", {}]] as const) {
      const r = await env.req("POST", `/voice/sessions/${id}${p}`, { token: m.token, json });
      expect(r.status).toBe(503); expect(r.body.code).toBe("speech_unavailable"); expect(r.text).not.toContain("boom internal");
    }
  });
});

describe("audio stays on the host (A)", () => {
  it("source scan: core/src/voice has no http/net/tls/dgram/dns import, no fetch(, no WebSocket, no voice-vendor name", () => {
    const dir = join(__dirname, "../../src/voice");
    const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".ts") && statSync(join(dir, f)).isFile());
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src, f).not.toMatch(/from\s+["'](node:)?(https?|net|tls|dgram|dns)["']|require\(["'](node:)?(https?|net|tls|dgram|dns)["']\)/);
      expect(src, f).not.toMatch(/\bfetch\(|new WebSocket|elevenlabs|openai-tts|playht|deepgram|assemblyai/i);
    }
  });
});
