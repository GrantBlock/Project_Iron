// SPDX-License-Identifier: AGPL-3.0-only
// V1 core side: GET /api/v1/speech/status proxied to adapters.speech.status(). Synthetic data only; no real speech service. See TEST-CONTRACT.md "V1".
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import { createCore } from "../../src/server";
import { closeAll, addUser, pairDevice, fakeHeadscale, fakeClock, type Env } from "../identity/helpers";

afterEach(closeAll);

type Status = { stt: string | null; tts: string | null; vad: string | null; agent: boolean; gpu: { name: string; vramTotal: number } | null };
const FULL: Status = { stt: "parakeet-tdt-0.6b-v3", tts: "kokoro-82m", vad: "silero", agent: true, gpu: { name: "[gpu-1]", vramTotal: 16376 } };
const DOWN: Status = { stt: null, tts: null, vad: null, agent: false, gpu: null };

class FakeSpeech {
  calls = 0;
  next: () => Promise<unknown> = async () => FULL;
  async status() { this.calls++; return this.next(); }
}

async function start(speech: FakeSpeech | undefined, extra: Record<string, unknown> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "v1-"));
  const hs = fakeHeadscale(), clock = fakeClock();
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: hs, ...(speech ? { speech } : {}) }, clock, ...extra,
  } as any);
  await core.listen();
  const call: Env["call"] = async (method, path, opts = {}) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const res = await core.app.inject({ method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers, payload: opts.body === undefined ? undefined : (opts.body as any), remoteAddress: opts.ip ?? "10.0.0.7" });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* text */ }
    return { status: res.statusCode, body, text: res.body };
  };
  const b = await call("GET", "/__netting/bootstrap");
  const env = { core, dataDir, hs, clock, adminToken: b.body.token, adminUserId: b.body.userId, call } as any as Env;
  const user = await addUser(env, "[member-1]");
  const token = (await pairDevice(env, user, { name: "[phone-1]", kind: "phone" })).token; // phone default scopes include voice
  const statusOnly = async () => { // a device that lost every scope but status
    const devs = await call("GET", "/devices", { token: env.adminToken });
    const dev = (devs.body.items ?? devs.body).find((d: any) => d.userId === user);
    await call("PATCH", `/devices/${dev.id}`, { token: env.adminToken, body: { scopes: ["status"] } });
  };
  return { env, call, token, statusOnly, core };
}
const get = (t: Awaited<ReturnType<typeof start>>, token = t.token) => t.call("GET", "/speech/status", { token });

describe("GET /api/v1/speech/status", () => {
  it("returns the adapter's status in exactly the speech-service shape", async () => {
    const speech = new FakeSpeech();
    const t = await start(speech);
    const r = await get(t);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(FULL);
    expect(Object.keys(r.body).sort()).toEqual(["agent", "gpu", "stt", "tts", "vad"]);
    expect(speech.calls).toBe(1);
  });

  it("passes missing models through as null", async () => {
    const speech = new FakeSpeech();
    speech.next = async () => ({ ...FULL, tts: null, vad: null, agent: false });
    const t = await start(speech);
    expect((await get(t)).body).toEqual({ ...FULL, tts: null, vad: null, agent: false });
  });

  it("no GPU: gpu null while stt and tts may still be set (CPU run, A)", async () => {
    const speech = new FakeSpeech();
    speech.next = async () => ({ ...FULL, gpu: null });
    const t = await start(speech);
    const r = await get(t);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ...FULL, gpu: null });
  });

  it("reads the adapter on every call (no caching): a model that appears shows up at once", async () => {
    const speech = new FakeSpeech();
    speech.next = async () => DOWN;
    const t = await start(speech);
    expect((await get(t)).body.stt).toBeNull();
    speech.next = async () => FULL;
    expect((await get(t)).body.stt).toBe("parakeet-tdt-0.6b-v3");
    expect(speech.calls).toBe(2);
  });

  it("returns only the five known fields: unknown adapter fields are dropped", async () => {
    const speech = new FakeSpeech();
    speech.next = async () => ({ ...FULL, secretPath: "/models/x", gpu: { ...FULL.gpu, driver: "1.2.3" } });
    const t = await start(speech);
    const r = await get(t);
    expect(r.body).toEqual(FULL);
    expect(r.text).not.toContain("secretPath");
    expect(r.text).not.toContain("driver");
  });

  it("is open to every device with the voice scope (phone default) and needs no admin", async () => {
    const t = await start(new FakeSpeech());
    expect((await get(t)).status).toBe(200);
  });

  it("no token -> 401; unknown token -> 401; no voice scope -> 403; the adapter is never called for those", async () => {
    const speech = new FakeSpeech();
    const t = await start(speech);
    expect((await t.call("GET", "/speech/status", {})).status).toBe(401);
    expect((await get(t, "not-a-token")).status).toBe(401);
    await t.statusOnly();
    const r = await get(t);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: expect.any(String), message: expect.any(String) });
    expect(speech.calls).toBe(0);
  });

  it("only GET: POST/PUT/DELETE are 404 or 405", async () => {
    const t = await start(new FakeSpeech());
    for (const m of ["POST", "PUT", "DELETE", "PATCH"]) expect([404, 405]).toContain((await t.call(m, "/speech/status", { token: t.token, body: {} })).status);
  });

  it("is under /api/v1 only: the unversioned /speech/status path is not served (C13)", async () => {
    const t = await start(new FakeSpeech());
    const res = await t.core.app.inject({ method: "GET", url: "/speech/status", headers: { authorization: `Bearer ${t.token}` } });
    expect([401, 404]).toContain(res.statusCode);
  });
});

describe("speech service down (A: 200 with everything null and agent false; not 503)", () => {
  // Pick (A): Hoard and Distill read this to show/hide voice buttons. "Down" is a normal state to display, so it is a 200 with the all-null shape.
  it("adapter rejects -> 200 DOWN", async () => {
    const speech = new FakeSpeech();
    speech.next = async () => { throw new Error("connect ECONNREFUSED 127.0.0.1:[speech-port]"); };
    const t = await start(speech);
    const r = await get(t);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(DOWN);
    expect(r.text).not.toContain("ECONNREFUSED"); // no internals in the body
  });

  it("adapter returns garbage (not an object, wrong types) -> 200 DOWN", async () => {
    for (const bad of [null, undefined, "ok", 42, [], { stt: 5, tts: {}, vad: true, agent: "yes", gpu: "none" }]) {
      const speech = new FakeSpeech();
      speech.next = async () => bad;
      const t = await start(speech);
      const r = await get(t);
      expect(r.status).toBe(200);
      expect(r.body).toEqual(DOWN);
      await closeAll();
    }
  });

  it("adapter never answers -> 200 DOWN within speechTimeoutMs (default 2000 ms, A; option `speechTimeoutMs`)", async () => {
    const speech = new FakeSpeech();
    speech.next = () => new Promise(() => { /* hangs */ });
    const t = await start(speech, { speechTimeoutMs: 100 });
    const t0 = Date.now();
    const r = await get(t);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(DOWN);
    expect(Date.now() - t0).toBeLessThan(1500);
  }, 10_000);

  it("no speech adapter configured -> 200 DOWN (default noop speech adapter)", async () => {
    const t = await start(undefined);
    const r = await get(t);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(DOWN);
  });

  it("auth still comes first when the service is down (401/403, never DOWN)", async () => {
    const speech = new FakeSpeech();
    speech.next = async () => { throw new Error("down"); };
    const t = await start(speech);
    expect((await t.call("GET", "/speech/status", {})).status).toBe(401);
    await t.statusOnly();
    expect((await get(t)).status).toBe(403);
  });

  it("a down service does not stop core: /health stays 200 and the next status call recovers", async () => {
    const speech = new FakeSpeech();
    speech.next = async () => { throw new Error("down"); };
    const t = await start(speech);
    expect((await get(t)).body).toEqual(DOWN);
    expect((await t.call("GET", "/health", {})).status).toBe(200);
    speech.next = async () => FULL;
    expect((await get(t)).body).toEqual(FULL);
  });
});

describe("speech adapter module and egress", () => {
  it("core/src/adapters/speech.ts exports SpeechAdapter (type) and a default noopSpeech() whose status() is the all-null shape", async () => {
    const mod: any = await import("../../src/adapters/speech");
    expect(typeof mod.noopSpeech).toBe("function");
    expect(await mod.noopSpeech().status()).toEqual(DOWN);
  });

  it("an httpSpeech(baseUrl) client exists and refuses a non-loopback base URL (the speech service is loopback only; no audio leaves the host)", async () => {
    const mod: any = await import("../../src/adapters/speech");
    expect(typeof mod.httpSpeech).toBe("function");
    expect(() => mod.httpSpeech("http://127.0.0.1:9999")).not.toThrow();
    expect(() => mod.httpSpeech("http://localhost:9999")).not.toThrow();
    for (const bad of ["http://0.0.0.0:9999", "http://192.168.1.20:9999", "https://speech.example.invalid", "http://100.64.0.2:9999", "file:///x", ""]) {
      expect(() => mod.httpSpeech(bad), bad).toThrow();
    }
  });

  it("httpSpeech.status() GETs <base>/status on loopback and returns the parsed body; a refused connection rejects", async () => {
    const http = await import("node:http");
    const mod: any = await import("../../src/adapters/speech");
    const seen: string[] = [];
    const srv = http.createServer((req, res) => { seen.push(`${req.method} ${req.url}`); res.setHeader("content-type", "application/json"); res.end(JSON.stringify(FULL)); });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const port = (srv.address() as any).port;
    try {
      expect(await mod.httpSpeech(`http://127.0.0.1:${port}`).status()).toEqual(FULL);
      expect(seen).toEqual(["GET /status"]);
    } finally { await new Promise((r) => srv.close(r)); }
    await expect(mod.httpSpeech(`http://127.0.0.1:${port}`).status()).rejects.toBeDefined();
  });
});
