// SPDX-License-Identifier: AGPL-3.0-only
// V7 helpers: a core with a recording speech fake, a minimal zip reader (independent of the writer under test), and a scripted session. Invented data only.
// See TEST-CONTRACT.md "V7".
import { inflateRawSync } from "node:zlib";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, afterEach } from "vitest";
import { createCore } from "../../../src/server";
import { fakeHeadscale, fakeClock } from "../../identity/helpers";
import { fakeDisk, closeAll as closeCores, member, createOk, type FEnv } from "../../files/helpers";
import { FakeAi, FakeSecrets } from "../../sessions/helpers";
import { FakeSpeech } from "../helpers";

export { member, createOk };
export const AUDIO = Buffer.from("OggS[[synthetic opus bytes #7]]", "latin1"); // tiny synthetic stand-in for audio.opus
export const OPEN = "# Open\n\n1. Which hardware?\n2. Merge now?\n3. Which licence?\n4. Who reviews?\n";

export class RecSpeech extends FakeSpeech {
  n = 0; modes = new Map<string, string>(); dropped = new Set<string>(); ended = new Set<string>();
  audioError: Error | null = null; audioCalls: string[] = [];
  async voiceCreate(a: { mode: string }) { const id = `vs-${++this.n}`; this.modes.set(id, a.mode); return { sessionId: id, webrtcOffer: { type: "offer", sdp: "v=0 [fake]" } }; }
  async voiceAnswer() {}
  async voiceMode(id: string, m: string) { this.modes.set(id, m); }
  async voiceEnd(id: string) { this.ended.add(id); }
  async voiceState(id: string) { return { state: this.dropped.has(id) ? "dropped" : this.ended.has(id) ? "ended" : "live", mode: this.modes.get(id), currentIssueId: null, answered: [], deferred: [] }; }
  /** (A) V7 adapter method: the finished recording of a session, as Opus bytes, loopback only. */
  async voiceAudio(id: string) { this.audioCalls.push(id); if (this.audioError) throw this.audioError; return Buffer.from(AUDIO); }
  /** The simulated dropped call: the peer vanished without /end. */
  drop(id: string) { this.dropped.add(id); }
}

const live: Array<() => Promise<void>> = [];
afterEach(async () => { while (live.length) await live.pop()!(); await closeCores(); });

export interface REnv extends FEnv { ai: FakeAi; speech: RecSpeech }
export async function env(o: { ai?: FakeAi } = {}): Promise<REnv> {
  const dataDir = mkdtempSync(join(tmpdir(), "v7-"));
  const ai = o.ai ?? new FakeAi(), speech = new RecSpeech(), clock = fakeClock();
  const core = createCore({ dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: fakeHeadscale(), disk: fakeDisk(), ai, secrets: new FakeSecrets(), speech }, clock, sseHeartbeatMs: 15000 } as any);
  live.push(() => core.close());
  const { url } = await core.listen();
  const req = async (method: string, path: string, x: any = {}) => {
    const headers: Record<string, string> = { ...(x.headers ?? {}) };
    if (x.token) headers.authorization = `Bearer ${x.token}`;
    const res = await core.app.inject({ method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers, payload: x.json ?? x.data, remoteAddress: "10.0.0.7" });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* binary */ }
    return { status: res.statusCode, body, text: res.body, raw: res.rawPayload, headers: res.headers };
  };
  const call = async (m: string, p: string, x: any = {}) => { const r = await req(m, p, { token: x.token, json: x.body }); return { status: r.status, body: r.body, text: r.text }; };
  const b = await call("GET", "/__netting/bootstrap");
  return { core, dataDir, clock, adminToken: b.body.token, adminUserId: b.body.userId, call, url, req, ai, speech } as unknown as REnv;
}

/** A user, their issues file and a push_to_talk session; `turn` drives it, `end` ends it, `get` reads it. */
export async function setup(o: { path?: string; text?: string; scopes?: string[]; e?: REnv; name?: string } = {}) {
  const e = o.e ?? await env();
  const m = await member(e, o.name ?? "[member-1]", o.scopes ?? ["voice", "files:read", "files:write", "sessions"]);
  const path = o.path ?? "issues/open.md";
  const f = await createOk(e, m.token, path, o.text ?? OPEN);
  const start = async (extra: Record<string, unknown> = {}) => {
    const s = await e.req("POST", "/voice/sessions", { token: m.token, json: { kind: "talkthrough", path, mode: "push_to_talk", ...extra } });
    expect([200, 201]).toContain(s.status);
    return s.body.sessionId as string;
  };
  const id = await start();
  const turnOn = (sid: string) => async (text: string, token = m.token) => { const r = await e.req("POST", `/voice/sessions/${sid}/turn`, { token, json: { text } }); return r; };
  return {
    e, m, f, id, path, start, turn: turnOn(id), turnOn,
    end: (sid = id, token = m.token) => e.req("POST", `/voice/sessions/${sid}/end`, { token }),
    get: (sid = id, token = m.token) => e.req("GET", `/voice/sessions/${sid}`, { token }),
  };
}
/** Walk: confirm list, answer 1 with `a1`, defer 2 (when `defer`), leaving 3 and 4 open. Returns the replies seen. */
export async function walkTo(turn: (t: string) => Promise<any>, a1 = "Raspberry Pi") {
  await turn(""); await turn("yes"); await turn(a1); await turn("yes");
}

// --- minimal zip reader (central directory; stored and deflate) ---
export function unzip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip");
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("bad central directory");
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    const lnlen = buf.readUInt16LE(off + 26), lelen = buf.readUInt16LE(off + 28);
    const data = buf.subarray(off + 30 + lnlen + lelen, off + 30 + lnlen + lelen + csize);
    out.set(name, method === 0 ? Buffer.from(data) : inflateRawSync(data));
    p += 46 + nlen + elen + clen;
  }
  return out;
}
/** Downloads an NT06 item by path and unzips it. */
export async function readJoltAt(e: REnv, token: string, path: string) {
  const meta = await e.req("GET", `/files/by-path?path=${encodeURIComponent(path)}`, { token });
  expect(meta.status, `by-path ${path}`).toBe(200);
  const bytes = await e.req("GET", `/files/${meta.body.id}`, { token });
  return { item: meta.body, files: unzip(bytes.raw), raw: bytes.raw };
}
export const json = (b: Buffer | undefined) => JSON.parse(b!.toString("utf8"));
/** Every .jolt the user holds under Voice/. */
export async function voiceJolts(e: REnv, token: string): Promise<any[]> {
  const r = await e.req("GET", "/files?path=Voice&limit=200", { token });
  if (r.status === 404) return [];
  expect(r.status).toBe(200);
  return (r.body.items ?? r.body.data ?? []).filter((i: any) => i.kind === "file" && i.path.endsWith(".jolt"));
}
