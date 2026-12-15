// SPDX-License-Identifier: AGPL-3.0-only
// V6 r2 (review B1, Planner decision): POST /voice/sessions/{id}/end flushes the agent; a confirmed answer whose write fails at end stays a PendingWrite (visible in GET, retried on the next end/flush) and is never dropped.
// Persistence across a core restart is V7's (B1b, A). A failing store is simulated by deleting the file (reads and writes fail), then restoring it from trash.
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../../src/server";
import { fakeHeadscale, fakeClock } from "../../identity/helpers";
import { fakeDisk, closeAll as closeCores, member, createOk, readText, type FEnv } from "../../files/helpers";
import { FakeAi, FakeSecrets } from "../../sessions/helpers";
import { FakeSpeech } from "../helpers";

class VoiceSpeech extends FakeSpeech {
  n = 0; ends = 0;
  async voiceCreate() { return { sessionId: `vs-${++this.n}`, webrtcOffer: { type: "offer", sdp: "v=0 [fake]" } }; }
  async voiceAnswer() {}
  async voiceMode() {}
  async voiceEnd() { this.ends++; }
  async voiceState() { return { state: "live" }; }
}
const live: Array<() => Promise<void>> = [];
afterEach(async () => { while (live.length) await live.pop()!(); await closeCores(); });

const OPEN = "# Open\n\n1. Which hardware?\n2. Merge now?\n";
async function setup() {
  const core = createCore({ dataDir: mkdtempSync(join(tmpdir(), "v6r2-")), host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: fakeHeadscale(), disk: fakeDisk(), ai: new FakeAi(), secrets: new FakeSecrets(), speech: new VoiceSpeech() }, clock: fakeClock(), sseHeartbeatMs: 15000 } as any);
  live.push(() => core.close());
  await core.listen();
  const req = async (method: string, path: string, x: any = {}) => {
    const headers: Record<string, string> = {};
    if (x.token) headers.authorization = `Bearer ${x.token}`;
    const res = await core.app.inject({ method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers, payload: x.json, remoteAddress: "10.0.0.7" });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* text */ }
    return { status: res.statusCode, body, text: res.body, raw: res.rawPayload, headers: res.headers };
  };
  const call = async (m: string, p: string, x: any = {}) => { const r = await req(m, p, { token: x.token, json: x.body }); return { status: r.status, body: r.body, text: r.text }; };
  const b = await call("GET", "/__netting/bootstrap");
  const e = { core, req, call, adminToken: b.body.token } as unknown as FEnv;
  const m = await member(e, "[member-1]", ["voice", "files:read", "files:write"]);
  const f = await createOk(e, m.token, "issues/open.md", OPEN);
  const s = await e.req("POST", "/voice/sessions", { token: m.token, json: { kind: "talkthrough", path: "issues/open.md", mode: "push_to_talk" } });
  expect([200, 201]).toContain(s.status);
  const id = s.body.sessionId as string;
  const turn = (text: string) => e.req("POST", `/voice/sessions/${id}/turn`, { token: m.token, json: { text } });
  const end = () => e.req("POST", `/voice/sessions/${id}/end`, { token: m.token });
  const get = () => e.req("GET", `/voice/sessions/${id}`, { token: m.token });
  const read = () => readText(e, m.token, f.id);
  /** Store down: the file is trashed (reads and writes fail). Returns a function that brings it back. */
  const down = async () => {
    const te = (await e.req("DELETE", `/files/${f.id}`, { token: m.token })).body;
    return async () => { expect((await e.req("POST", `/trash/${te.id}/restore`, { token: m.token })).status).toBeLessThan(300); };
  };
  const answerFirst = async () => { await turn(""); await turn("yes"); await turn("Raspberry Pi"); };
  const lines = (t: string) => t.split("Raspberry Pi").length - 1;
  return { e, m, f, id, turn, end, get, read, down, answerFirst, lines };
}

describe("V6 r2: end flushes the agent (B1)", () => {
  it("end writes a confirmed answer that was still pending (the store was down at the yes)", async () => {
    const t = await setup();
    await t.answerFirst();
    const up = await t.down();
    const y = await t.turn("yes");                                  // write fails: the answer is kept, the walk goes on
    expect(y.status).toBe(200);
    expect(y.body.state.answered).toContain("1");
    await up();
    expect(await t.read()).toBe(OPEN);                              // nothing written yet
    expect((await t.end()).status).toBe(204);
    const text = await t.read();
    expect(text.startsWith(OPEN)).toBe(true);
    expect(t.lines(text)).toBe(1);
    expect(text).toContain("**Issue 1**: Raspberry Pi");
  });

  it("end with the store still down keeps the PendingWrite: end succeeds (204), GET shows it, nothing is dropped", async () => {
    const t = await setup();
    await t.answerFirst();
    const up = await t.down();
    await t.turn("yes");
    expect((await t.end()).status).toBe(204);                       // best effort: end never fails because of the flush
    const g = await t.get();
    expect(g.status).toBe(200);
    expect(g.body.state).toBe("ended");
    expect(g.body.answered).toContain("1");
    expect(g.body.pending).toHaveLength(1);                         // (A) GET carries the unwritten PendingWrites
    expect(g.body.pending[0]).toMatchObject({ issueId: "1", written: false });
    expect(JSON.stringify(g.body)).not.toContain("Raspberry");      // no answer text in GET
    await up();
    expect(await t.read()).toBe(OPEN);
  });

  it("a second end after the store recovers writes it exactly once; a third end adds nothing", async () => {
    const t = await setup();
    await t.answerFirst();
    const up = await t.down();
    await t.turn("yes");
    await t.end();
    await up();
    expect((await t.end()).status).toBe(204);
    const once = await t.read();
    expect(t.lines(once)).toBe(1);
    expect(once.startsWith(OPEN)).toBe(true);
    expect((await t.get()).body.pending ?? []).toHaveLength(0);
    expect((await t.end()).status).toBe(204);
    expect(await t.read()).toBe(once);                              // never a duplicate line or section
    expect(once.split("## Answers").length - 1).toBe(1);
  });

  it("after end, turns return 409 session_ended, but pending writes still flush", async () => {
    const t = await setup();
    await t.answerFirst();
    const up = await t.down();
    await t.turn("yes");
    await t.end();
    for (const text of ["", "yes", "skip"]) {
      const r = await t.turn(text);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe("session_ended");
    }
    await up();
    expect(await t.read()).toBe(OPEN);                              // 409 turns never write
    await t.end();
    expect(t.lines(await t.read())).toBe(1);
  });

  it("end with nothing pending leaves the file byte-identical", async () => {
    const t = await setup();
    await t.turn(""); await t.turn("yes");
    expect((await t.end()).status).toBe(204);
    expect(await t.read()).toBe(OPEN);
    expect((await t.get()).body.pending ?? []).toHaveLength(0);
  });
});
