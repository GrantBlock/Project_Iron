// SPDX-License-Identifier: AGPL-3.0-only
// NR6 (Stretch): core follow-ups from TESTER-NOTES "Known follow-ups" (NT04, NT07, 1b). One group per item, tickets/NR6.md.
// Items 1, 2, 3, 5, 7, 8, 9 live here; items 4 and 6 are in speech/tests/test_nr6.py. Synthetic data only; placeholders only.
import { describe, it, expect, afterEach, vi } from "vitest";
import { createServer, type Server, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import Fastify from "fastify";
import { startDevEnv, closeAll, setupMember, connectAgent, report, sleep, pairDevice, type DevEnv, type AgentLink } from "./devices/helpers";
import { setupClips, clip, SYN } from "./clips/helpers";
import { httpSpeech } from "../src/adapters/speech";
import { createVoiceSessions } from "../src/voice/sessions";
import { createFirstRun } from "../src/firstRun";
import { rig, walkFrom, FakeStore } from "./voice/agent/helpers";

const servers: Server[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await closeAll();
  while (servers.length) { const s = servers.pop()!; s.closeAllConnections?.(); await new Promise((r) => s.close(() => r(null))); }
});

async function serve(h: (req: IncomingMessage, res: ServerResponse) => void): Promise<string> {
  const s = createServer(h);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

// ---------------------------------------------------------------------------------------------------------------------
describe("NR6-1: fs/file and /pins/{id}/blob send nosniff + attachment", () => {
  const ROOT = { path: "/data/[proj-1]", access: "read", label: "[proj-1]" };

  it("GET /nodes/{id}/fs/file: X-Content-Type-Options nosniff and Content-Disposition attachment, whatever mime the Agent names", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    await env.call("PUT", `/nodes/${m.pc.deviceId}/roots`, { token: m.browser.token, body: { roots: [ROOT] } });
    const { link } = await connectAgent(env, m.pc.token);
    const html = "<html><script>steal()</script></html>";
    const pending = env.core.app.inject({
      method: "GET", url: `/api/v1/nodes/${m.pc.deviceId}/fs/file?path=${encodeURIComponent("/data/[proj-1]/[file-1].html")}`,
      headers: { authorization: `Bearer ${m.browser.token}` }, remoteAddress: "10.0.0.7",
    });
    const cmd = await link!.next((f) => f.type === "command" && f.name === "fs.read");
    link!.send({ type: "result", id: cmd.id, ok: true, data: { contentBase64: Buffer.from(html).toString("base64"), mime: "text/html" } });
    const res = await pending;
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe(html);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(res.headers["content-disposition"] ?? "")).toMatch(/^attachment\b/i);
  });

  it.each([
    ["a text pin", clip({ id: "t1" }), "text/plain; charset=utf-8"],
    ["an image pin", clip({ id: "i1", type: "image", content: undefined, contentBase64: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]).toString("base64"), preview: "", size: 6 }), null],
  ])("GET /pins/{id}/blob (%s): nosniff and attachment", async (_n, c, _mime) => {
    const env = await startDevEnv();
    const { m, phone } = await setupClips(env, [c]);
    const p = await env.call("POST", "/pins", { token: phone.token, body: { clipId: c.id, deviceId: m.pc.deviceId } });
    expect(p.status).toBe(201);
    const res = await env.core.app.inject({ method: "GET", url: `/api/v1/pins/${p.body.id}/blob`, headers: { authorization: `Bearer ${phone.token}` } });
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(res.headers["content-disposition"] ?? "")).toMatch(/^attachment\b/i);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("NR6-2: Headscale API calls time out after 2 s with a clean error", () => {
  const KEY = "hskey-" + "synthetic-not-a-real-key";
  const load = async () => {
    const mod: any = await import("../src/adapters/headscale");
    // (A) NR6 contract: the real client is `httpHeadscale({ baseUrl, apiKey, timeoutMs? })`; default timeout HEADSCALE_TIMEOUT_MS = 2000.
    expect(typeof mod.httpHeadscale, "core/src/adapters/headscale.ts must export httpHeadscale(...)").toBe("function");
    expect(mod.HEADSCALE_TIMEOUT_MS).toBe(2000);
    return mod;
  };

  it("expireNode and listNodes against a server that never answers reject in about 2 s, naming Headscale and no key or URL", async () => {
    const mod = await load();
    const base = await serve(() => { /* hang */ });
    const hs = mod.httpHeadscale({ baseUrl: base, apiKey: KEY });
    const t0 = Date.now();
    const rs = await Promise.allSettled([hs.expireNode("node-42"), hs.listNodes()]);
    const took = Date.now() - t0;
    expect(took).toBeGreaterThanOrEqual(1800);
    expect(took).toBeLessThan(3500);
    for (const r of rs) {
      expect(r.status).toBe("rejected");
      const e = (r as PromiseRejectedResult).reason as Error;
      expect(e).toBeInstanceOf(Error);
      expect(e.message).toMatch(/headscale/i);
      expect(e.message).toMatch(/timed out|timeout/i);
      expect(e.message).not.toContain(KEY);
      expect(e.message).not.toContain(base);
    }
  }, 10_000);

  it("a server that answers headers then stalls the body also times out (the timer covers the whole call)", async () => {
    const mod = await load();
    const base = await serve((_q, res) => { res.writeHead(200, { "content-type": "application/json" }); res.write('{"nodes":['); /* never ends */ });
    const hs = mod.httpHeadscale({ baseUrl: base, apiKey: KEY, timeoutMs: 300 });
    const t0 = Date.now();
    await expect(hs.listNodes()).rejects.toThrow(/headscale.*(timed out|timeout)/i);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("a fast server works: expireNode POSTs /api/v1/node/{id}/expire with the Bearer key (A: Headscale v0.2x API)", async () => {
    const mod = await load();
    const seen: Array<{ method?: string; url?: string; auth?: string }> = [];
    const base = await serve((q, res) => { seen.push({ method: q.method, url: q.url, auth: q.headers.authorization }); res.writeHead(200, { "content-type": "application/json" }); res.end("{}"); });
    await mod.httpHeadscale({ baseUrl: base, apiKey: KEY }).expireNode("42");
    expect(seen).toEqual([{ method: "POST", url: "/api/v1/node/42/expire", auth: `Bearer ${KEY}` }]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("NR6-3: device heartbeats are rate limited; prune does not scan every time", () => {
  const reports = async (env: DevEnv, id: string, token: string) =>
    (await env.call("GET", `/nodes/${id}/reports?from=2000-01-01T00:00:00.000Z&to=2100-01-01T00:00:00.000Z`, { token })).body.items as any[];

  async function linked() {
    const env = await startDevEnv();
    const m = await setupMember(env);
    const { link } = await connectAgent(env, m.pc.token);
    return { env, m, link: link! };
  }
  const hb = async (link: AgentLink, cpu: number) => { link.send({ type: "heartbeat", report: report({ cpuPct: cpu }) }); await sleep(150); };

  it("(A) at most 1 heartbeat per device per 5 s is accepted; an extra gets { type: 'error', code: 'rate_limited', status: 429 } and is not stored", async () => {
    const { env, m, link } = await linked();
    await hb(link, 1);
    link.send({ type: "heartbeat", report: report({ cpuPct: 2 }) });
    const err = await link.next((f) => f.type === "error" && f.code === "rate_limited", 2000);
    expect(err.status).toBe(429);
    expect((await reports(env, m.pc.deviceId, m.browser.token)).map((r) => r.cpuPct)).toEqual([1]);
    env.clock.advance(4_999);
    await hb(link, 3);
    expect((await reports(env, m.pc.deviceId, m.browser.token)).map((r) => r.cpuPct)).toEqual([1]);   // still inside the 5 s window
    env.clock.advance(1);
    await hb(link, 4);
    expect((await reports(env, m.pc.deviceId, m.browser.token)).map((r) => r.cpuPct)).toEqual([1, 4]);
  });

  it("the limit is per device: a second device's first heartbeat is accepted in the same window", async () => {
    const { env, m, link } = await linked();
    const pc2 = await pairDevice(env, m.userId, { kind: "pc", name: "[pc-2]", os: "linux" });
    const l2 = (await connectAgent(env, pc2.token)).link!;
    await hb(link, 1);
    await hb(l2, 9);
    expect((await reports(env, m.pc.deviceId, m.browser.token)).map((r) => r.cpuPct)).toEqual([1]);
    expect((await reports(env, pc2.deviceId, m.browser.token)).map((r) => r.cpuPct)).toEqual([9]);
  });

  it("the 7-day prune is throttled: an expired row survives accepted heartbeats seconds later and goes within the hour-scale window (A: at most once per 10 min)", async () => {
    const { env, m, link } = await linked();
    await hb(link, 1);
    const db = new DatabaseSync(join(env.dataDir, "netting.db"));
    try {
      db.prepare("INSERT INTO device_reports (device_id, at_ms, body) VALUES (?, ?, ?)").run(m.pc.deviceId, env.clock.now() - 8 * 86_400_000, "{}");
      const old = () => (db.prepare("SELECT COUNT(*) AS n FROM device_reports WHERE at_ms < ?").get(env.clock.now() - 7 * 86_400_000) as { n: number }).n;
      expect(old()).toBe(1);
      env.clock.advance(5_000); await hb(link, 2);
      env.clock.advance(5_000); await hb(link, 3);
      expect(old(), "prune scanned on a heartbeat 10 s after the last one").toBe(1);
      env.clock.advance(2 * 3_600_000); await hb(link, 4);
      expect(old(), "prune never ran").toBe(0);
    } finally { db.close(); }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("NR6-5: core httpSpeech passes an AbortSignal (A: 30 s) and caps the response (A: 16 MiB)", () => {
  it("(A) exports the defaults", async () => {
    const mod: any = await import("../src/adapters/speech");
    expect(mod.SPEECH_TIMEOUT_MS).toBe(30_000);
    expect(mod.SPEECH_MAX_RESPONSE_BYTES).toBe(16 * 1024 * 1024);
  });

  it("every call (status, submit, job, voice create/answer/mode/end/state, audio) passes a live AbortSignal to fetch", async () => {
    const signals: unknown[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u: any, init: any) => {
      signals.push(init?.signal);
      return new Response(JSON.stringify({ id: "job-12345678", sessionId: "vs-1", webrtcOffer: {}, state: "live" }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const sp = httpSpeech("http://127.0.0.1:8765");
    await sp.status();
    await sp.submit!({ name: "a.m4a", bytes: Buffer.from("x") });
    await sp.job!("job-12345678");
    await sp.voiceCreate!({ mode: "call", path: "p.md", userId: "u" });
    await sp.voiceAnswer!("vs-1", { type: "answer", sdp: "v=0" });
    await sp.voiceMode!("vs-1", "call");
    await sp.voiceEnd!("vs-1");
    await sp.voiceState!("vs-1");
    await sp.voiceAudio!("vs-1");
    expect(signals).toHaveLength(9);
    for (const s of signals) { expect(s).toBeInstanceOf(AbortSignal); expect((s as AbortSignal).aborted).toBe(false); }
  });

  it("(A: option `timeoutMs`) a service that never answers rejects with a clean error, no URL in it", async () => {
    const base = await serve(() => { /* hang */ });
    const sp = httpSpeech(base, { timeoutMs: 300 } as any);
    const t0 = Date.now();
    const e = await Promise.race([sp.status().then(() => null, (x: Error) => x), sleep(1500).then(() => "HUNG" as const)]);
    expect(e, "no timeout: the call is still waiting").not.toBe("HUNG");
    expect(e).toBeInstanceOf(Error);
    expect((e as Error).message).toMatch(/speech service.*(timed out|timeout)/i);
    expect((e as Error).message).not.toContain(base);
    expect(Date.now() - t0).toBeLessThan(2000);
    // a stalled body is cut too
    const base2 = await serve((_q, res) => { res.writeHead(200, { "content-type": "audio/ogg" }); res.write("abc"); });
    const e2 = await Promise.race([httpSpeech(base2, { timeoutMs: 300 } as any).voiceAudio!("vs-1").then(() => null, (x: Error) => x), sleep(1500).then(() => "HUNG" as const)]);
    expect(e2, "a stalled body was never cut").not.toBe("HUNG");
    expect((e2 as Error).message).toMatch(/speech service.*(timed out|timeout)/i);
  });

  it("(A: option `maxResponseBytes`) a body over the cap is refused, with or without Content-Length, for JSON and audio", async () => {
    const big = Buffer.alloc(4096, 0x61);
    const withLen = await serve((_q, res) => { res.writeHead(200, { "content-type": "audio/ogg", "content-length": String(big.length) }); res.end(big); });
    const chunked = await serve((_q, res) => { res.writeHead(200, { "content-type": "application/json" }); res.write('{"x":"'); res.write(big); res.end('"}'); });
    for (const base of [withLen, chunked]) {
      const sp = httpSpeech(base, { maxResponseBytes: 1024 } as any);
      for (const call of [() => sp.voiceAudio!("vs-1"), () => sp.status()]) {
        const e = await call().then(() => null, (x: Error) => x);
        expect(e, "an oversized response was accepted").toBeInstanceOf(Error);
        expect((e as Error).message).toMatch(/speech service.*too large/i);
        expect((e as Error).message).not.toContain(base);
      }
    }
  });

  it("a body under the cap still works", async () => {
    const base = await serve((_q, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ stt: null, tts: null, vad: null, agent: false, gpu: null })); });
    expect(await httpSpeech(base, { maxResponseBytes: 1024 } as any).status()).toMatchObject({ agent: false });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("NR6-7: core voice sessions map is pruned", () => {
  const MIN = 60_000;
  /** Speech fake (voice methods only) and a bare Fastify with the `voice` auth the real core would have set. */
  async function boot() {
    const t = { v: Date.parse("2026-12-15T10:00:00.000Z") };
    const clock = { now: () => t.v };
    const ended: string[] = []; const answered: string[] = []; let n = 0;
    const speech: any = {
      async status() { return { stt: null, tts: null, vad: null, agent: false, gpu: null }; },
      async voiceCreate() { n++; return { sessionId: `vs-${n}`, webrtcOffer: { type: "offer", sdp: "v=0" } }; },
      async voiceAnswer(id: string) { answered.push(id); },
      async voiceMode() { /* */ }, async voiceEnd(id: string) { ended.push(id); },
      async voiceState(id: string) { return { state: ended.includes(id) ? "ended" : "live" }; },
    };
    const files: any = { readByPath: () => ({ kind: "file", bytes: Buffer.from("1. Q1: Which fence?\n") }) };
    const vs: any = createVoiceSessions({ speech, files, clock });
    const app = Fastify();
    app.addHook("onRequest", async (req: any) => { req.auth = { user: { id: "u1" }, device: { id: "d1" }, scopes: ["voice"] }; });
    vs.register(app);
    await app.ready();
    const call = async (method: "GET" | "POST", url: string, payload?: unknown) => {
      const r = await app.inject({ method, url: "/api/v1/voice/sessions" + url, payload: payload as any });
      return { status: r.statusCode, body: r.body ? safe(r.body) : undefined };
    };
    const start = () => call("POST", "", { kind: "talkthrough", path: "issues/[open-issues].md", mode: "call" });
    const answer = (id: string) => call("POST", `/${id}/answer`, { webrtcAnswer: { type: "answer", sdp: "v=0" } });
    return { vs, app, t, ended, answered, call, start, answer };
  }
  const safe = (s: string) => { try { return JSON.parse(s); } catch { return s; } };

  it("(A) a session never answered within 10 min is ended on the speech service and dropped; one answered in time is kept", async () => {
    const b = await boot();
    expect(typeof b.vs.size, "createVoiceSessions must expose size() (in-memory sessions) and sweep()").toBe("function");
    expect(typeof b.vs.sweep).toBe("function");
    const a = (await b.start()).body.sessionId;       // never answered
    const c = (await b.start()).body.sessionId;       // answered
    expect((await b.answer(c)).status).toBe(204);
    expect(b.vs.size()).toBe(2);
    b.t.v += 10 * MIN - 1000; b.vs.sweep();
    expect(b.vs.size()).toBe(2);                      // not yet
    b.t.v += 2000; b.vs.sweep();
    expect(b.vs.size()).toBe(1);
    expect(b.ended).toEqual([a]);                     // the speech service is told, so it does not leak the session either
    expect((await b.call("GET", `/${a}`)).status).toBe(404);
    expect((await b.call("GET", `/${c}`)).status).toBe(200);
    b.t.v += 60 * MIN; b.vs.sweep();
    expect(b.vs.size(), "an answered, live session is not timed out by the never-answered rule").toBe(1);
    await b.app.close();
  });

  it("the sweep also runs when a new session is created (no timer needed)", async () => {
    const b = await boot();
    await b.start();
    b.t.v += 11 * MIN;
    await b.start();
    expect(b.vs.size()).toBe(1);
    expect(b.ended).toEqual(["vs-1"]);
    await b.app.close();
  });

  it("an ended session is removed from the map once /end has finished", async () => {
    const b = await boot();
    const id = (await b.start()).body.sessionId;
    await b.answer(id);
    expect(b.vs.size()).toBe(1);
    expect((await b.call("POST", `/${id}/end`, {})).status).toBe(204);
    expect(b.ended).toEqual([id]);
    expect(b.vs.size()).toBe(0);
    await b.app.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe.each(["push_to_talk", "call"] as const)("NR6-8: V6 store failure is retried once before 'down' (%s)", (mode) => {
  const DOWN = /couldn't save|could not save/i;
  async function toAnswer(store: FakeStore) {
    const r = rig({ mode, store });
    await walkFrom(r);
    await r.say("2.4 m");
    let attempts = 0; const w = store.write.bind(store); store.write = async (t, v) => { attempts++; return w(t, v); };
    return { r, attempts: () => attempts };
  }

  it("one non-412 failure: the second attempt in the same turn succeeds, the answer is written and no 'could not save' is said", async () => {
    const store = new FakeStore();
    const { r, attempts } = await toAnswer(store);
    store.failNext = 1;
    const said = await r.say("yes");
    expect(attempts()).toBe(2);
    expect(store.writes).toHaveLength(1);
    expect(store.text).toContain("**Q1**: 2.4 m");
    expect(said).not.toMatch(DOWN);
    expect(r.tt.pending().filter((p: any) => !p.written)).toHaveLength(0);
  });

  it("two non-412 failures: exactly 2 attempts, then 'down' (keeps it, says it could not save)", async () => {
    const store = new FakeStore();
    const { r, attempts } = await toAnswer(store);
    store.failNext = 1000;
    const said = await r.say("yes");
    expect(attempts()).toBe(2);
    expect(said).toMatch(DOWN);
    expect(r.tt.pending().filter((p: any) => !p.written).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("NR6-9: POST /setup/complete sets done only after the marker write succeeds", () => {
  const tmp = () => mkdtempSync(join(tmpdir(), "nr6-9-"));
  async function boot(marker: string) {
    const app = Fastify();
    let calls = 0;
    const fr = createFirstRun({ enabled: true, markerPath: marker, hasAdmin: () => true, onComplete: async () => { calls++; await fr.complete(); } });
    fr.register(app);
    await app.ready();
    const post = () => app.inject({ method: "POST", url: "/setup/complete", remoteAddress: "127.0.0.1", headers: { "content-type": "application/json" }, payload: "{}" });
    const page = () => app.inject({ method: "GET", url: "/setup", remoteAddress: "127.0.0.1" });
    return { app, post, page, calls: () => calls };
  }

  it("a failed marker write is 500, /setup stays open, and the retry writes the marker (200 with a marker on disk)", async () => {
    const dir = tmp();
    const blocker = join(dir, "state");                 // a regular file where the marker's folder must go: mkdir fails
    writeFileSync(blocker, "x");
    const marker = join(blocker, "setup-done");
    const b = await boot(marker);
    const first = await b.post();
    expect(first.statusCode).toBe(500);
    expect(existsSync(marker)).toBe(false);
    expect((await b.page()).statusCode, "setup latched as done although nothing was written").toBe(200);
    rmSync(blocker); mkdirSync(blocker);                // the disk problem is fixed
    const retry = await b.post();
    expect(retry.statusCode).toBe(200);
    expect(existsSync(marker), "retry answered 200 without writing the marker").toBe(true);
    expect(b.calls()).toBe(2);                          // the retry really ran onComplete again
    expect((await b.page()).statusCode).toBe(404);
    await b.app.close();
  });

  it("the happy path is unchanged: first POST writes the marker, a repeat is 200 and does not run onComplete again", async () => {
    const marker = join(tmp(), "setup-done");
    const b = await boot(marker);
    expect((await b.post()).statusCode).toBe(200);
    expect(existsSync(marker)).toBe(true);
    expect((await b.post()).statusCode).toBe(200);
    expect(b.calls()).toBe(1);
    await b.app.close();
  });
});
