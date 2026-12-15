// SPDX-License-Identifier: AGPL-3.0-only
// V7 r2 (review r1 B1, B2c): the talk-through state survives a core restart; the audio of a dropped leg is fetched on resume
// and both legs end up in the .jolt as assets/audio-1.opus and assets/audio-2.opus. Fakes only. TEST-CONTRACT.md "V7 r2".
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import { createCore } from "../../../src/server";
import { fakeHeadscale, fakeClock } from "../../identity/helpers";
import { fakeDisk } from "../../files/helpers";
import { FakeAi, FakeSecrets } from "../../sessions/helpers";
import { RecSpeech, OPEN, readJoltAt, json, voiceJolts } from "./helpers";
import { member } from "../../files/helpers";

const JOLT = "Voice/2026-01-01 open.jolt";
const count = (s: string, sub: string) => s.split(sub).length - 1;
const LEG1 = Buffer.from("OggS[[leg one audio]]", "latin1"), LEG2 = Buffer.from("OggS[[leg two audio]]", "latin1");

class TwoLegSpeech extends RecSpeech {
  audioOf = new Map<string, Buffer>();
  async voiceCreate(a: { mode: string }) { const r = await super.voiceCreate(a); this.audioOf.set(r.sessionId, this.n === 1 ? LEG1 : LEG2); return r; }
  async voiceAudio(id: string) { this.audioCalls.push(id); if (this.audioError) throw this.audioError; return Buffer.from(this.audioOf.get(id)!); }
}

const open: Array<{ close(): Promise<void> }> = [];
afterEach(async () => { while (open.length) await open.pop()!.close().catch(() => {}); });

/** One core on a given dataDir; the speech, clock and disk fakes are shared across restarts (the speech service is a separate process). */
async function boot(dataDir: string, speech: TwoLegSpeech, clock: any) {
  const core = createCore({ dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: fakeHeadscale(), disk: fakeDisk(), ai: new FakeAi(), secrets: new FakeSecrets(), speech }, clock, sseHeartbeatMs: 15000 } as any);
  open.push(core);
  await core.listen();
  const req = async (method: string, path: string, x: any = {}) => {
    const headers: Record<string, string> = {};
    if (x.token) headers.authorization = `Bearer ${x.token}`;
    const res = await core.app.inject({ method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers, payload: x.json, remoteAddress: "10.0.0.7" });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* binary */ }
    return { status: res.statusCode, body, text: res.body, raw: res.rawPayload };
  };
  const call = async (m: string, p: string, x: any = {}) => { const r = await req(m, p, { token: x.token, json: x.body }); return { status: r.status, body: r.body, text: r.text }; };
  return { core, req, call };
}

async function walkAndRestart() {
  const dataDir = mkdtempSync(join(tmpdir(), "v7r2-")), speech = new TwoLegSpeech(), clock = fakeClock();
  let a = await boot(dataDir, speech, clock);
  const boots = await a.req("GET", "/__netting/bootstrap");
  const e: any = { core: a.core, dataDir, clock, adminToken: boots.body.token, adminUserId: boots.body.userId, req: a.req, call: a.call, speech };
  const m = await member(e, "[member-1]", ["voice", "files:read", "files:write", "sessions"]);
  const { createOk } = await import("../../files/helpers");
  const f = await createOk(e, m.token, "issues/open.md", OPEN);
  const s = await a.req("POST", "/voice/sessions", { token: m.token, json: { kind: "talkthrough", path: "issues/open.md", mode: "push_to_talk" } });
  const id = s.body.sessionId as string;
  const turn = (sid: string, text: string, r = a) => r.req("POST", `/voice/sessions/${sid}/turn`, { token: m.token, json: { text } });
  await turn(id, ""); await turn(id, "yes"); await turn(id, "Raspberry Pi"); await turn(id, "yes");   // 1 written, asking 2
  await a.req("DELETE", `/files/${f.id}`, { token: m.token });                                         // store down
  await turn(id, "Merge today"); const c = await turn(id, "yes");                                        // 2 confirmed, PendingWrite unwritten
  expect(c.body.replies.join(" ")).toMatch(/could not save|keeping/i);
  const trash = await a.req("GET", "/trash", { token: m.token });
  const entry = (trash.body.items ?? trash.body.data)[0];
  await a.req("POST", `/trash/${entry.id}/restore`, { token: m.token });                               // store back, still unwritten
  await a.core.close(); open.pop();                                                                    // restart mid-walk, no /end
  speech.drop(id);                                                                                     // the call went with it
  const b = await boot(dataDir, speech, clock);
  return { b, m, id, f, adminToken: boots.body.token, dataDir, speech, turn: (sid: string, t: string) => turn(sid, t, b), start: (extra: any = {}) => b.req("POST", "/voice/sessions", { token: m.token, json: { kind: "talkthrough", path: "issues/open.md", mode: "push_to_talk", ...extra } }) };
}
const readFile = async (s: any) => (await s.b.req("GET", `/files/${s.f.id}`, { token: s.m.token })).raw.toString("utf8");

describe("V7 r2 B1: talk-through state survives a core restart", () => {
  it("resumeFrom works on the reopened core and restarts at the next open issue (3)", async () => {
    const s = await walkAndRestart();
    const r = await s.start({ resumeFrom: s.id });
    expect([200, 201]).toContain(r.status);
    const first = await s.turn(r.body.sessionId, "");
    const said = first.body.replies.join(" ");
    expect(said).toMatch(/resuming/i);
    expect(said).toContain("Which licence?");
    expect(said).not.toContain("Which hardware?"); expect(said).not.toContain("Merge now?");
    expect(first.body.state).toMatchObject({ phase: "walking", currentIssueId: "3", answered: ["1", "2"] });
  });

  it("every confirmed answer is in the file exactly once, the PendingWrite from before the restart flushed", async () => {
    const s = await walkAndRestart();
    expect(await readFile(s)).not.toContain("Merge today");   // still unwritten when core went down
    const r = await s.start({ resumeFrom: s.id });
    const sid = r.body.sessionId;
    await s.turn(sid, ""); await s.turn(sid, "Apache-2.0"); await s.turn(sid, "yes");
    const text = await readFile(s);
    for (const a of ["Raspberry Pi", "Merge today", "Apache-2.0"]) expect(count(text, a), a).toBe(1);
    expect(count(text, "## Answers")).toBe(1);
    expect(text.startsWith("# Open\n\n1. Which hardware?")).toBe(true);
  });

  it("the state is in core's SQLite after each confirmed answer: a second restart (resumed leg dropped too) still keeps all answers once", async () => {
    const s = await walkAndRestart();
    const r = await s.start({ resumeFrom: s.id });
    const sid = r.body.sessionId;
    await s.turn(sid, ""); await s.turn(sid, "Apache-2.0"); await s.turn(sid, "yes");
    await s.b.core.close(); open.pop();
    s.speech.drop(sid);
    const c = await boot(s.dataDir, s.speech, fakeClock());
    const again = await c.req("POST", "/voice/sessions", { token: s.m.token, json: { kind: "talkthrough", path: "issues/open.md", mode: "push_to_talk", resumeFrom: sid } });
    expect([200, 201]).toContain(again.status);
    const t = await c.req("POST", `/voice/sessions/${again.body.sessionId}/turn`, { token: s.m.token, json: { text: "" } });
    expect(t.body.state).toMatchObject({ currentIssueId: "4", answered: ["1", "2", "3"] });
    const text = (await c.req("GET", `/files/${s.f.id}`, { token: s.m.token })).raw.toString("utf8");
    for (const a of ["Raspberry Pi", "Merge today", "Apache-2.0"]) expect(count(text, a), a).toBe(1);
  });

  it("a restart does not make an unknown or someone else's session resumable: still 404 for another user and for an unknown id", async () => {
    const s = await walkAndRestart();
    expect((await s.start({ resumeFrom: "vs-999" })).status).toBe(404);
    const other = await member({ req: s.b.req, call: s.b.call, adminToken: s.adminToken } as any, "[member-2]", ["voice", "files:read", "files:write", "sessions"]).catch(() => null);
    if (other) {
      const r = await s.b.req("POST", "/voice/sessions", { token: other.token, json: { kind: "talkthrough", path: "issues/open.md", mode: "push_to_talk", resumeFrom: s.id } });
      expect(r.status).toBe(404);
    }
  });
});

describe("V7 r2 B2c: audio of both legs in the .jolt", () => {
  it("core fetches the dropped leg's audio on resume; the .jolt has assets/audio-1.opus and assets/audio-2.opus, nothing lost", async () => {
    const s = await walkAndRestart();
    const sid = (await s.start({ resumeFrom: s.id })).body.sessionId;
    expect(s.speech.audioCalls).toContain(s.id);                    // fetched from the dropped call, at resume at the latest
    await s.turn(sid, "");
    expect((await s.b.req("POST", `/voice/sessions/${sid}/end`, { token: s.m.token })).status).toBe(204);
    expect(await voiceJolts({ req: s.b.req } as any, s.m.token)).toHaveLength(1);
    const { files } = await readJoltAt({ req: s.b.req } as any, s.m.token, JOLT);
    const audio = [...files.keys()].filter((k) => k.startsWith("assets/")).sort();
    expect(audio).toEqual(["assets/audio-1.opus", "assets/audio-2.opus"]);
    expect(files.get("assets/audio-1.opus")!.equals(LEG1)).toBe(true);
    expect(files.get("assets/audio-2.opus")!.equals(LEG2)).toBe(true);
    const items = json(files.get("manifest.json")).items.map((i: any) => i.path ?? i);
    expect(items).toEqual(expect.arrayContaining(["assets/audio-1.opus", "assets/audio-2.opus"]));
    expect(items).not.toContain("assets/audio.opus");
  });

  it("a dropped leg whose audio fetch fails still resumes; the .jolt then holds the other leg's audio only (A)", async () => {
    const s = await walkAndRestart();
    s.speech.audioError = new Error("gone");
    const sid = (await s.start({ resumeFrom: s.id })).body.sessionId;
    s.speech.audioError = null;
    await s.turn(sid, "");
    expect((await s.b.req("POST", `/voice/sessions/${sid}/end`, { token: s.m.token })).status).toBe(204);
    const { files } = await readJoltAt({ req: s.b.req } as any, s.m.token, JOLT);
    const audio = [...files.keys()].filter((k) => k.startsWith("assets/"));
    expect(audio).toHaveLength(1);
    expect(files.get(audio[0])!.equals(LEG2)).toBe(true);
  });
});
