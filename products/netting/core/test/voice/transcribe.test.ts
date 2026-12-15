// SPDX-License-Identifier: AGPL-3.0-only
// V2 core side: POST /api/v1/transcribe, GET /api/v1/jobs/{id}, transcript file via the NT06 store, transcript.done on the feed. Synthetic data only. See TEST-CONTRACT.md "V2".
import { describe, it, expect, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { startVoiceEnv, closeVoice, member, create, FakeSpeech, post, getJob, waitJob, byPath, openStream, drain, sleepMs, sha, AUDIO, TRANSCRIPT_MD, type VEnv } from "./helpers";

afterEach(closeVoice);
const read = async (env: VEnv, token: string, id: string) => (await env.req("GET", `/files/${id}`, { token })).raw.toString("utf8");

async function setup(o: Parameters<typeof startVoiceEnv>[0] = {}, scopes?: string[]) {
  const env = await startVoiceEnv(o);
  const m = await member(env, "[member-1]", scopes);
  return { env, m, speech: env.speech };
}

describe("POST /transcribe -> job -> transcript file + event", () => {
  it("returns { jobId }, hands the stored bytes to the speech adapter, and the job ends done", async () => {
    const { env, m, speech } = await setup();
    expect((await create(env, m.token, "rec/[call-1].m4a", AUDIO)).status).toBe(201);
    const r = await post(env, m.token, { path: "rec/[call-1].m4a", language: "en" });
    expect([200, 201, 202]).toContain(r.status);
    expect(typeof r.body.jobId).toBe("string");
    expect(Object.keys(r.body)).toEqual(["jobId"]);
    const j = await waitJob(env, m.token, r.body.jobId, ["done", "failed"]);
    expect(j.state).toBe("done");
    expect(speech.submits).toHaveLength(1);
    expect(speech.submits[0].bytes.toString("utf8")).toBe(AUDIO);
    expect(speech.submits[0].name).toBe("[call-1].m4a");
    expect(speech.submits[0].language).toBe("en");
  });

  it("language is optional (auto): the adapter gets undefined", async () => {
    const { env, m, speech } = await setup();
    await create(env, m.token, "a.webm", AUDIO);
    await waitJob(env, m.token, (await post(env, m.token, { path: "a.webm" })).body.jobId, ["done"]);
    expect(speech.submits[0].language).toBeUndefined();
  });

  it("writes <name>.transcript.md next to the source, through the store, with the speech service's markdown", async () => {
    const { env, m } = await setup();
    await create(env, m.token, "rec/[call-1].m4a", AUDIO);
    const { jobId } = (await post(env, m.token, { path: "rec/[call-1].m4a" })).body;
    const j = await waitJob(env, m.token, jobId, ["done"]);
    expect(j.transcriptPath).toBe("rec/[call-1].transcript.md");
    const item = await byPath(env, m.token, "rec/[call-1].transcript.md");
    expect(item.status).toBe(200);
    expect(await read(env, m.token, item.body.id)).toBe(TRANSCRIPT_MD);
    expect(item.body.version).toBe(1);
    expect((await byPath(env, m.token, "rec/[call-1].m4a")).status).toBe(200); // source untouched
  });

  it("a name with no folder and dots in it: sources 'a.b.webm' -> 'a.b.transcript.md' (only the last extension is replaced)", async () => {
    const { env, m } = await setup();
    await create(env, m.token, "a.b.webm", AUDIO);
    const j = await waitJob(env, m.token, (await post(env, m.token, { path: "a.b.webm" })).body.jobId, ["done"]);
    expect(j.transcriptPath).toBe("a.b.transcript.md");
  });

  it("publishes transcript.done { path, transcriptPath } on topic speech for the owner only, once, after the file exists", async () => {
    const { env, m } = await setup();
    const other = await member(env, "[member-2]");
    const mine = await openStream(env.url, m.token, "speech");
    const theirs = await openStream(env.url, other.token, "speech");
    await create(env, m.token, "rec/x.m4a", AUDIO);
    const { jobId } = (await post(env, m.token, { path: "rec/x.m4a" })).body;
    const f = await mine.next((fr) => fr.event === "transcript.done", 3000);
    expect(f.data.topic).toBe("speech");
    expect(f.data.userId).toBe(m.userId);
    expect(f.data.payload).toEqual({ path: "rec/x.m4a", transcriptPath: "rec/x.transcript.md" });
    expect(f.data.subject).toEqual({ kind: "job", id: jobId });
    expect((await byPath(env, m.token, "rec/x.transcript.md")).status).toBe(200); // already readable when the event arrives
    expect((await drain(mine, 150)).filter((e) => e.event === "transcript.done")).toHaveLength(0);
    expect((await drain(theirs, 150)).filter((e) => e.event === "transcript.done")).toHaveLength(0);
  });

  it("the write goes through the store: the files topic carries file.changed for the transcript", async () => {
    const { env, m } = await setup();
    await create(env, m.token, "x.m4a", AUDIO);
    const s = await openStream(env.url, m.token, "files");
    await post(env, m.token, { path: "x.m4a" });
    const f = await s.next((fr) => fr.event === "file.changed" && fr.data?.payload?.path === "x.transcript.md", 3000);
    expect(f.data.payload.version).toBe(1);
  });

  it("re-running on a source whose transcript exists makes version 2 of it (no 409, no second file) (A)", async () => {
    const { env, m, speech } = await setup();
    await create(env, m.token, "x.m4a", AUDIO);
    await waitJob(env, m.token, (await post(env, m.token, { path: "x.m4a" })).body.jobId, ["done"]);
    speech.auto = { state: "done", transcript: "# Transcript\n\n[00:00:00.000] second run\n" };
    const j = await waitJob(env, m.token, (await post(env, m.token, { path: "x.m4a" })).body.jobId, ["done"]);
    expect(j.state).toBe("done");
    const item = (await byPath(env, m.token, "x.transcript.md")).body;
    expect(item.version).toBe(2);
    expect(await read(env, m.token, item.id)).toContain("second run");
  });

  it("works for non-UTF-8 audio bytes uploaded through the NT06 uploads API (bytes arrive intact)", async () => {
    const { env, m, speech } = await setup();
    const bytes = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0xff, 0xfe, 0x80, 0x81]); // invented, not UTF-8
    const up = await env.req("POST", "/uploads", { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { targetPath: "bin.m4a", size: bytes.length, sha256: sha(bytes) } });
    expect(up.status).toBe(201);
    expect((await env.req("PUT", `/uploads/${up.body.id}/parts/1`, { token: m.token, data: bytes })).status).toBe(200);
    expect((await env.req("POST", `/uploads/${up.body.id}/complete`, { token: m.token, json: { sha256: sha(bytes) } })).status).toBeLessThan(300);
    await waitJob(env, m.token, (await post(env, m.token, { path: "bin.m4a" })).body.jobId, ["done"]);
    expect(speech.submits[0].bytes.equals(bytes)).toBe(true);
  });
});

describe("GET /jobs/{id}", () => {
  it("follows the speech job: queued -> running -> done, and carries path / transcriptPath", async () => {
    const speech = new FakeSpeech(); speech.auto = null;
    const { env, m } = await setup({ speech });
    await create(env, m.token, "q.m4a", AUDIO);
    const { jobId } = (await post(env, m.token, { path: "q.m4a" })).body;
    let j = (await getJob(env, m.token, jobId)).body;
    expect(j.state).toBe("queued"); expect(j.path).toBe("q.m4a"); expect(j.id).toBe(jobId);
    speech.set("sp-1", { state: "running" });
    j = await waitJob(env, m.token, jobId, ["running"]);
    expect((await byPath(env, m.token, "q.transcript.md")).status).toBe(404); // not yet
    speech.set("sp-1", { state: "done", transcript: TRANSCRIPT_MD });
    j = await waitJob(env, m.token, jobId, ["done"]);
    expect(j.transcriptPath).toBe("q.transcript.md");
    expect(["queued", "running", "done", "failed"]).toContain(j.state);
  });

  it("a failed speech job -> failed with the error text, no transcript file, and transcript.failed on speech (A)", async () => {
    const speech = new FakeSpeech(); speech.auto = { state: "failed", error: "Could not convert the audio." };
    const { env, m } = await setup({ speech });
    const s = await openStream(env.url, m.token, "speech");
    await create(env, m.token, "bad.m4a", AUDIO);
    const { jobId } = (await post(env, m.token, { path: "bad.m4a" })).body;
    const j = await waitJob(env, m.token, jobId, ["failed", "done"]);
    expect(j.state).toBe("failed"); expect(j.error).toBe("Could not convert the audio.");
    expect(j.transcriptPath).toBeUndefined();
    expect((await byPath(env, m.token, "bad.transcript.md")).status).toBe(404);
    const f = await s.next((fr) => fr.event === "transcript.failed", 3000);
    expect(f.data.payload).toEqual({ path: "bad.m4a", error: "Could not convert the audio." });
    expect((await drain(s, 100)).some((e) => e.event === "transcript.done")).toBe(false);
  });

  it("the speech job vanishing or the adapter erroring while polling -> failed with a generic error, no internals", async () => {
    const speech = new FakeSpeech(); speech.auto = null;
    const { env, m } = await setup({ speech });
    await create(env, m.token, "g.m4a", AUDIO);
    const { jobId } = (await post(env, m.token, { path: "g.m4a" })).body;
    speech.jobs.clear(); // adapter.job() now throws "unknown job" (internal text)
    const j = await waitJob(env, m.token, jobId, ["failed"], 4000);
    expect(JSON.stringify(j)).not.toMatch(/unknown job|Traceback|127\.0\.0\.1|node_modules/);
    expect(typeof j.error).toBe("string");
  });

  it("unknown id 404; other users' jobs 404 (admin too); owner reads fine", async () => {
    const { env, m } = await setup();
    const other = await member(env, "[member-2]");
    await create(env, m.token, "o.m4a", AUDIO);
    const { jobId } = (await post(env, m.token, { path: "o.m4a" })).body;
    await waitJob(env, m.token, jobId, ["done"]);
    expect((await getJob(env, other.token, jobId)).status).toBe(404);
    expect((await getJob(env, env.adminToken, jobId)).status).toBe(404);
    expect((await getJob(env, m.token, "nope")).status).toBe(404);
    expect((await getJob(env, m.token, jobId)).status).toBe(200);
    expect((await getJob(env, m.token, "..%2f..%2fetc")).status).toBe(404);
  });
});

describe("validation, scopes, errors", () => {
  it("401 without a token, 403 without scope voice (adapter untouched), for both calls", async () => {
    const { env, m, speech } = await setup({}, ["status", "files:read", "files:write"]);
    await create(env, m.token, "s.m4a", AUDIO);
    expect((await post(env, "" as any, { path: "s.m4a" })).status).toBe(401);
    expect((await post(env, "bogus", { path: "s.m4a" })).status).toBe(401);
    expect((await post(env, m.token, { path: "s.m4a" })).status).toBe(403);
    expect((await getJob(env, m.token, "x")).status).toBe(403);
    expect(speech.submits).toHaveLength(0);
  });

  it("400 for missing/odd body and bad paths; nothing is submitted", async () => {
    const { env, m, speech } = await setup();
    for (const body of [{}, { path: "" }, { path: 5 }, { path: "../x.m4a" }, { path: "/x.m4a" }, { path: "a\\b.m4a" }, { path: "a//b.m4a" }, { path: "%2e%2e/x.m4a" }, { path: "x.m4a", language: 7 }]) {
      const r = await post(env, m.token, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(typeof r.body.code).toBe("string");
    }
    expect(speech.submits).toHaveLength(0);
  });

  it("404 for a missing source, 400 for a folder, 400 unsupported_format for a non-audio extension; the adapter is not called", async () => {
    const { env, m, speech } = await setup();
    await create(env, m.token, "notes.txt", "hi");
    await env.req("POST", "/files", { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { path: "dir.m4a", kind: "folder", sourceApp: "jolt" } });
    expect((await post(env, m.token, { path: "missing.m4a" })).status).toBe(404);
    expect((await post(env, m.token, { path: "dir.m4a" })).status).toBe(400);
    const r = await post(env, m.token, { path: "notes.txt" });
    expect(r.status).toBe(400); expect(r.body.code).toBe("unsupported_format");
    expect(speech.submits).toHaveLength(0);
  });

  it("another user's file is 404 (same path under my user is a different file)", async () => {
    const { env, m, speech } = await setup();
    const other = await member(env, "[member-2]");
    await create(env, other.token, "theirs.m4a", AUDIO);
    expect((await post(env, m.token, { path: "theirs.m4a" })).status).toBe(404);
    expect(speech.submits).toHaveLength(0);
  });

  it("speech service down at submit -> 503 { code: 'speech_unavailable' }, no internals, core stays healthy, no job is left behind", async () => {
    const { env, m, speech } = await setup();
    await create(env, m.token, "d.m4a", AUDIO);
    speech.submitError = new Error("connect ECONNREFUSED 127.0.0.1:9999 at /srv/x.js");
    const r = await post(env, m.token, { path: "d.m4a" });
    expect(r.status).toBe(503); expect(r.body.code).toBe("speech_unavailable");
    expect(r.text).not.toMatch(/ECONNREFUSED|127\.0\.0\.1|\/srv/);
    speech.submitError = null;
    const ok = await post(env, m.token, { path: "d.m4a" });
    expect(ok.status).toBeLessThan(300);
  });

  it("no STT model (adapter status stt null) is surfaced the same way: submit rejects -> 503", async () => {
    const { env, m, speech } = await setup();
    await create(env, m.token, "n.m4a", AUDIO);
    speech.submitError = Object.assign(new Error("stt_unavailable"), { code: "stt_unavailable" });
    expect((await post(env, m.token, { path: "n.m4a" })).status).toBe(503);
  });
});

describe("Idempotency-Key", () => {
  it("same key + same body -> same jobId, one submit; no key -> a new job each time (A)", async () => {
    const { env, m, speech } = await setup();
    await create(env, m.token, "i.m4a", AUDIO);
    const key = randomUUID();
    const a = await post(env, m.token, { path: "i.m4a" }, key);
    const b = await post(env, m.token, { path: "i.m4a" }, key);
    expect(b.body.jobId).toBe(a.body.jobId);
    await waitJob(env, m.token, a.body.jobId, ["done"]);
    expect(speech.submits).toHaveLength(1);
    const c = await post(env, m.token, { path: "i.m4a" });
    const d = await post(env, m.token, { path: "i.m4a" });
    expect(new Set([a.body.jobId, c.body.jobId, d.body.jobId]).size).toBe(3);
  });

  it("same key with a different body -> 409 or 422 (A: 422) and no extra submit; keys are per user", async () => {
    const { env, m, speech } = await setup();
    const other = await member(env, "[member-2]");
    await create(env, m.token, "i.m4a", AUDIO); await create(env, m.token, "j.m4a", AUDIO); await create(env, other.token, "i.m4a", AUDIO);
    const key = randomUUID();
    const a = await post(env, m.token, { path: "i.m4a" }, key);
    const bad = await post(env, m.token, { path: "j.m4a" }, key);
    expect([409, 422]).toContain(bad.status);
    const o = await post(env, other.token, { path: "i.m4a" }, key);
    expect(o.status).toBeLessThan(300); expect(o.body.jobId).not.toBe(a.body.jobId);
    await waitJob(env, m.token, a.body.jobId, ["done"]); await waitJob(env, other.token, o.body.jobId, ["done"]);
    expect(speech.submits).toHaveLength(2);
  });
});

describe("audio goes only to the speech adapter (egress assertion)", () => {
  it("no fetch/http/net call is made by core with the audio while transcribing; the bytes reach the adapter once and appear nowhere else", async () => {
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    const { env, m, speech } = await setup();
    await create(env, m.token, "e/[secret-1].m4a", AUDIO);
    const s = await openStream(env.url, m.token, "speech,files");
    const net = await import("node:net"); const realConnect = net.Socket.prototype.connect;
    globalThis.fetch = (async (...a: any[]) => { calls.push(String(a[0]?.url ?? a[0])); return realFetch(...(a as [any])); }) as any;
    (net.Socket.prototype as any).connect = function (this: any, ...a: any[]) { calls.push("connect:" + JSON.stringify(a[0]?.host ?? a[0])); return (realConnect as any).apply(this, a); };
    try {
      const { jobId } = (await post(env, m.token, { path: "e/[secret-1].m4a" })).body;
      const j = await waitJob(env, m.token, jobId, ["done"]);
      await sleepMs(100);
      expect(JSON.stringify(j)).not.toContain(AUDIO);
      const frames = await drain(s, 100);
      expect(JSON.stringify(frames.map((f) => f.data))).not.toContain(AUDIO);
    } finally { globalThis.fetch = realFetch; (net.Socket.prototype as any).connect = realConnect; }
    expect(calls.filter((c) => !/127\.0\.0\.1|localhost|::1/.test(c))).toEqual([]); // only the test's own loopback traffic
    expect(speech.submits).toHaveLength(1);
  });

  it("source scan: core/src/voice imports no network module and calls no fetch; only adapters/speech.ts may talk to the service", () => {
    const dir = join(__dirname, "../../src/voice");
    let files: string[] = [];
    const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") && files.push(p); } };
    walk(dir);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const t = readFileSync(f, "utf8");
      expect(t, f).not.toMatch(/from\s+["'](node:)?(http|https|http2|net|tls|dgram|dns)["']|require\(["'](node:)?(http|https|net|tls|dgram)["']\)|\bfetch\s*\(|XMLHttpRequest|WebSocket|ElevenLabs|elevenlabs/);
    }
  });
});
