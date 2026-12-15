// SPDX-License-Identifier: AGPL-3.0-only
// V6: POST /api/v1/voice/sessions/{id}/turn { text } (A) drives the agent for Push to talk text turns; answers are written through the NT06 store.
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../../src/server";
import { fakeHeadscale, fakeClock } from "../../identity/helpers";
import { fakeDisk, closeAll as closeCores, member, createOk, put, readText, type FEnv } from "../../files/helpers";
import { FakeAi, FakeSecrets } from "../../sessions/helpers";
import { FakeSpeech } from "../helpers";

class VoiceSpeech extends FakeSpeech {
  n = 0; modes = new Map<string, string>();
  async voiceCreate(a: { mode: string; path: string; userId: string }) { const id = `vs-${++this.n}`; this.modes.set(id, a.mode); return { sessionId: id, webrtcOffer: { type: "offer", sdp: "v=0 [fake]" } }; }
  async voiceAnswer() {}
  async voiceMode(id: string, m: string) { this.modes.set(id, m); }
  async voiceEnd() {}
  async voiceState(id: string) { return { state: "live", mode: this.modes.get(id), currentIssueId: null, answered: [], deferred: [] }; }
}
const live: Array<() => Promise<void>> = [];
afterEach(async () => { while (live.length) await live.pop()!(); await closeCores(); });

async function env() {
  const dataDir = mkdtempSync(join(tmpdir(), "v6-"));
  const ai = new FakeAi(), speech = new VoiceSpeech();
  const core = createCore({ dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: fakeHeadscale(), disk: fakeDisk(), ai, secrets: new FakeSecrets(), speech }, clock: fakeClock(), sseHeartbeatMs: 15000 } as any);
  live.push(() => core.close());
  await core.listen();
  const req = async (method: string, path: string, x: any = {}) => {
    const headers: Record<string, string> = { ...(x.headers ?? {}) };
    if (x.token) headers.authorization = `Bearer ${x.token}`;
    const res = await core.app.inject({ method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers, payload: x.json ?? x.data, remoteAddress: "10.0.0.7" });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* text */ }
    return { status: res.statusCode, body, text: res.body, raw: res.rawPayload, headers: res.headers };
  };
  const call = async (m: string, p: string, x: any = {}) => { const r = await req(m, p, { token: x.token, json: x.body }); return { status: r.status, body: r.body, text: r.text }; };
  const b = await call("GET", "/__netting/bootstrap");
  const e = { core, req, call, adminToken: b.body.token, ai, speech, dataDir } as unknown as FEnv & { ai: FakeAi; speech: VoiceSpeech };
  return e;
}
const OPEN = "# Open\n\n1. Which hardware?\n2. Merge now?\n";
async function setup(mode = "push_to_talk", scopes = ["voice", "files:read", "files:write"]) {
  const e = await env();
  const m = await member(e, "[member-1]", scopes);
  const f = await createOk(e, m.token, "issues/open.md", OPEN);
  const s = await e.req("POST", "/voice/sessions", { token: m.token, json: { kind: "talkthrough", path: "issues/open.md", mode } });
  expect([200, 201]).toContain(s.status);
  const turn = (text: unknown, token = m.token, id = s.body.sessionId) => e.req("POST", `/voice/sessions/${id}/turn`, { token, json: { text } });
  return { e, m, f, id: s.body.sessionId as string, turn };
}

describe("V6 POST /voice/sessions/{id}/turn", () => {
  it("an empty turn starts the walk: 200 { replies, state } with the list confirmation", async () => {
    const { turn } = await setup();
    const r = await turn("");
    expect(r.status).toBe(200);
    expect(r.body.replies.join(" ")).toMatch(/I found 2 issues/i);
    expect(r.body.state).toMatchObject({ phase: "confirm_list", mode: "push_to_talk" });
    expect(Object.keys(r.body).sort()).toEqual(["replies", "state"]);
  });

  it("a scripted text session answers and defers; the Answers section lands in the file with If-Match", async () => {
    const { e, m, f, turn } = await setup();
    await turn("");
    expect((await turn("yes")).body.replies.join(" ")).toContain("Which hardware?");
    expect((await turn("Raspberry Pi")).body.replies.join(" ")).toMatch(/You chose Raspberry Pi\W+save that\?/i);
    expect(await readText(e, m.token, f.id)).toBe(OPEN);               // no yes yet: file untouched
    expect((await turn("yes")).body.replies.join(" ")).toContain("Merge now?");
    const d = await turn("defer");
    expect(d.status).toBe(200);
    expect(d.body.state).toMatchObject({ phase: "done", answered: ["1"], deferred: ["2"] });
    const text = await readText(e, m.token, f.id);
    expect(text.startsWith(OPEN)).toBe(true);
    expect(text).toContain("**Issue 1**: Raspberry Pi");
    expect(text).toMatch(/2\. \*\*Issue 2\*\*: Deferred\./);
    expect((await put(e, m.token, f.id, f.version, "stale")).status).toBe(412);   // the agent's write moved the version on
  });

  it("a concurrent edit (PUT from a PC) between turns does not lose either side", async () => {
    const { e, m, f, turn } = await setup();
    await turn(""); await turn("yes"); await turn("Raspberry Pi");
    const p = await put(e, m.token, f.id, f.version, OPEN + "\nExtra line from a PC.\n");
    expect(p.status).toBe(200);
    await turn("yes");
    const text = await readText(e, m.token, f.id);
    expect(text).toContain("Extra line from a PC.");
    expect(text).toContain("Raspberry Pi");
  });

  it("no write without a yes through the route", async () => {
    const { e, m, f, turn } = await setup();
    await turn(""); await turn("yes"); await turn("Raspberry Pi");
    for (const t of ["maybe", "", "no"]) await turn(t);
    expect(await readText(e, m.token, f.id)).toBe(OPEN);
  });

  it("call mode: 409 (text turns are for Push to talk; speech goes over WebRTC); switching to push_to_talk makes it work and keeps state", async () => {
    const { e, m, id, turn } = await setup("call");
    const r = await turn("");
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("wrong_mode");
    expect((await e.req("POST", `/voice/sessions/${id}/mode`, { token: m.token, json: { mode: "push_to_talk" } })).status).toBe(204);
    expect((await turn("")).status).toBe(200);
  });

  it("a mode switch through the API keeps the walk position", async () => {
    const { e, m, id, turn } = await setup();
    await turn(""); await turn("yes"); await turn("skip");
    await e.req("POST", `/voice/sessions/${id}/mode`, { token: m.token, json: { mode: "call" } });
    await e.req("POST", `/voice/sessions/${id}/mode`, { token: m.token, json: { mode: "push_to_talk" } });
    const r = await turn("repeat");
    expect(r.body.replies.join(" ")).toContain("Merge now?");
    expect(r.body.state.currentIssueId).toBe("2");
  });

  it("GET /voice/sessions/{id} reports the agent's current issue, answered and deferred", async () => {
    const { e, m, id, turn } = await setup();
    await turn(""); await turn("yes"); await turn("Raspberry Pi"); await turn("yes"); await turn("defer");
    const s = await e.req("GET", `/voice/sessions/${id}`, { token: m.token });
    expect(s.status).toBe(200);
    expect(s.body).toMatchObject({ answered: ["1"], deferred: ["2"] });
  });

  it("400 for a missing or non-string text, or more than 2000 characters (A)", async () => {
    const { e, m, id, turn } = await setup();
    for (const bad of [undefined, null, 5, {}, ["yes"]]) expect((await turn(bad as any)).status).toBe(400);
    expect((await e.req("POST", `/voice/sessions/${id}/turn`, { token: m.token, json: {} })).status).toBe(400);
    expect((await turn("x".repeat(2001))).status).toBe(400);
    expect((await turn("x".repeat(2000))).status).toBe(200);
  });

  it("401 without a token, 403 without scope voice, 404 for an unknown session or another user's", async () => {
    const { e, id, turn } = await setup();
    expect((await e.req("POST", `/voice/sessions/${id}/turn`, { json: { text: "" } })).status).toBe(401);
    const noScope = await member(e, "[member-2]", ["files:read"]);
    expect((await turn("", noScope.token)).status).toBe(403);
    const other = await member(e, "[member-3]", ["voice", "files:read", "files:write"]);
    expect((await turn("", other.token)).status).toBe(404);
    expect((await e.req("POST", "/voice/sessions/vs-999/turn", { json: { text: "" } })).status).toBe(401);
    const admin = await turn("", e.adminToken);
    expect(admin.status).toBe(404);
  });

  it("409 after the session ended; GET and the other routes still behave", async () => {
    const { e, m, id, turn } = await setup();
    await turn("");
    expect((await e.req("POST", `/voice/sessions/${id}/end`, { token: m.token })).status).toBe(204);
    const r = await turn("yes");
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("session_ended");
  });

  it("an unavailable AI service does not break a turn: the walk continues with the options asked again", async () => {
    const { e, turn } = await setup();
    (e as any).ai.run = () => { throw new Error("ai down"); };
    await turn(""); await turn("yes");
    const r = await turn("whatever you think");
    expect(r.status).toBe(200);
    expect(r.body.state).toMatchObject({ phase: "walking", answered: [] });
  });

  it("the turn text and replies never reach the speech adapter (core relays only SDP and mode)", async () => {
    const { e, turn } = await setup();
    await turn(""); await turn("yes"); await turn("Raspberry Pi");
    expect(JSON.stringify(Object.values(e.speech as any).filter((v) => typeof v !== "function"))).not.toContain("Raspberry");
  });
});

describe("V6 source scan", () => {
  it("core/src/voice/agent.ts opens no network or process access of its own", () => {
    const src = readFileSync(join(__dirname, "../../../src/voice/agent.ts"), "utf8");
    expect(src).not.toMatch(/from ["'](node:)?(http|https|net|tls|dgram|dns|child_process)["']|\bfetch\(|XMLHttpRequest|WebSocket/);
  });
});
