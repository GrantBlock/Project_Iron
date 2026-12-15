// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerIpc } from "../src/native/ipc";
import { startFakeClaude, type FakeClaude } from "./fake-ai";
import { createFakeCredentials } from "./fake-credentials";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { FAKE_MODEL, fakeTranscript, transcriptPathOf } from "./fake-transcribe";
import { LOCAL, SHARED, SHARED_ROOT, localFiles, sharedFiles } from "./t4-fixtures";
import { CLAUDE_ACCOUNT, T10_CLAUDE_KEY } from "./t10-fixtures";
import { DEFAULTS, clone } from "./t14-fixtures";

// T16 acceptance (Lydia, before the code): the main process's transcription channels through `registerIpc`, against the fake Netting host (`/transcribe*`, `/jobs/*`) and, to
// prove it never transcribes, the fake Claude. Channels: distill:transcribe:status | start | job. Replies are { ok, value | error }. Contract: test/T16-CONTRACT.md "The main process".
type Reply = { ok: boolean; value?: unknown; error?: string };
type Handler = (event: unknown, ...args: unknown[]) => Promise<Reply>;
const APP = "distill://app/";
const CH = (n: string) => `distill:transcribe:${n}`;
const AUDIO_REL = "Handbook.assets/audio-2026-12-15-0930.webm";
const AUDIO_HOST = `${SHARED_ROOT}/${AUDIO_REL}`;

let home: string;
let root: string;
let host: FakeNetting;
let claude: FakeClaude;
const closers: (() => void)[] = [];
function boot(o: { netting?: boolean; claudeEnabled?: boolean } = {}) {
  const handlers = new Map<string, Handler>();
  const sender = { id: 1, isDestroyed: () => false, send: () => undefined, once: () => undefined };
  const settings = clone(DEFAULTS) as Record<string, unknown>;
  settings.claudeConnection = { enabled: o.claudeEnabled ?? false };
  writeFileSync(join(home, "settings.json"), JSON.stringify(settings));
  const ipc = registerIpc({
    ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never,
    fs,
    settingsDir: home,
    version: "0.1.0",
    isAppUrl: (u: string) => u.startsWith(APP),
    netting: o.netting === false ? null : { url: host.url, token: host.token },
    claude: { url: claude.url },
    credentials: createFakeCredentials({ [CLAUDE_ACCOUNT]: T10_CLAUDE_KEY }),
    pcName: "pc-1",
    syncIntervalMs: 100,
  } as never);
  closers.push(() => ipc.closeAll());
  const call = (channel: string, ...args: unknown[]) => {
    const h = handlers.get(channel);
    if (!h) throw new Error(`no handler for ${channel}`);
    return h({ senderFrame: { url: APP }, sender }, ...args);
  };
  const ok = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
    const r = await call(channel, ...args);
    if (!r.ok) throw new Error(`${channel}: ${r.error}`);
    return r.value as T;
  };
  return { call, ok, handlers };
}
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "distill-t16-ipc-"));
  root = join(home, "Plant Notes");
  for (const [p, v] of Object.entries(localFiles())) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof v === "string" ? v : Buffer.from(v.base64, "base64"));
  }
  writeFileSync(join(home, "libraries.json"), JSON.stringify({ version: 1, libraries: [{ id: LOCAL.id, name: LOCAL.name, root, scope: "local", isObsidianVault: false }, { id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false }] }));
  host = await startFakeNetting();
  for (const [p, v] of Object.entries(sharedFiles())) host.seed(`${SHARED_ROOT}/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
  host.seed(AUDIO_HOST, new Uint8Array([1, 2, 3, 4]));
  host.setJobStepMs(60);
  claude = await startFakeClaude({ key: T10_CLAUDE_KEY });
});
afterEach(async () => {
  for (const c of closers.splice(0)) c();
  await host.stop().catch(() => undefined);
  await claude.stop().catch(() => undefined);
  rmSync(home, { recursive: true, force: true });
});

describe("the channels", () => {
  it("all three exist and answer the app's own page only; a foreign page reaches nothing", async () => {
    const b = boot();
    for (const n of ["status", "start", "job"]) expect(b.handlers.has(CH(n)), n).toBe(true);
    host.clearTranscribeRequests();
    const foreign = { senderFrame: { url: "https://example.invalid/" }, sender: { id: 2 } };
    for (const [n, arg] of [["status", undefined], ["start", { library: SHARED.id, path: AUDIO_REL }], ["job", "job-1"]] as const) {
      const r = await b.handlers.get(CH(n))!(foreign, ...(arg === undefined ? [] : [arg]));
      expect(r.ok, n).toBe(false);
      expect(r.error).toMatch(/not the Distill window/);
    }
    expect(host.transcribeRequests()).toEqual([]);
  });
});

describe("status (T16-2)", () => {
  it("a reachable host with a model: { host: true, model }", async () => {
    expect(await boot().ok(CH("status"))).toEqual({ host: true, model: FAKE_MODEL });
  });
  it("a host with no model installed: { host: true, model: null }", async () => {
    host.setTranscribeModel(null);
    expect(await boot().ok(CH("status"))).toEqual({ host: true, model: null });
  });
  it("no host configured: { host: false, model: null } and no request of any kind to the transcription routes", async () => {
    host.clearTranscribeRequests();
    expect(await boot({ netting: false }).ok(CH("status"))).toEqual({ host: false, model: null });
    expect(host.transcribeRequests()).toEqual([]);
  });
  it("a host that is switched off: { host: false, model: null }, the call still answers", async () => {
    const b = boot();
    host.setOffline(true);
    expect(await b.ok(CH("status"))).toEqual({ host: false, model: null });
  });
  it("the direct Claude connection never transcribes: with no host and Claude set, still { host: false, model: null }, and Claude is not called", async () => {
    const b = boot({ netting: false, claudeEnabled: true });
    expect(await b.ok(CH("status"))).toEqual({ host: false, model: null });
    const r = await b.call(CH("start"), { library: SHARED.id, path: AUDIO_REL });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^unavailable: .*host/i);
    expect(claude.requests()).toEqual([]);
    expect(host.transcribeRequests()).toEqual([]);
  });
});

describe("start and job (T16-1)", () => {
  it("start sends exactly { path: <host path> } to POST /transcribe and returns { jobId }; the job goes queued, running, done, with the transcript path library-relative", async () => {
    const b = boot();
    host.clearTranscribeRequests();
    const { jobId } = await b.ok<{ jobId: string }>(CH("start"), { library: SHARED.id, path: AUDIO_REL });
    const posts = host.transcribeRequests().filter((r) => r.method === "POST");
    expect(posts.map((r) => [r.route, r.body])).toEqual([["/transcribe", { path: AUDIO_HOST }]]);
    const seen = new Set<string>();
    const t0 = Date.now();
    let last: { state: string; path: string; transcriptPath?: string } = { state: "", path: "" };
    while (last.state !== "done" && Date.now() - t0 < 5000) {
      last = await b.ok(CH("job"), jobId);
      seen.add(last.state);
      await new Promise((r) => setTimeout(r, 15));
    }
    expect([...seen]).toEqual(["queued", "running", "done"]);
    expect(last).toMatchObject({ id: jobId, path: AUDIO_REL, transcriptPath: transcriptPathOf(AUDIO_REL) });
    expect(Buffer.from(host.read(transcriptPathOf(AUDIO_HOST))!).toString("utf8")).toBe(fakeTranscript(AUDIO_HOST));
  });
  it("a failed job is reported as failed, not as a throw", async () => {
    const b = boot();
    host.failNextJob();
    const { jobId } = await b.ok<{ jobId: string }>(CH("start"), { library: SHARED.id, path: AUDIO_REL });
    await expect.poll(async () => (await b.ok<{ state: string }>(CH("job"), jobId)).state, { timeout: 5000 }).toBe("failed");
  });
  it("refused before any request: a Local library, an unknown library, a path with .. or a leading slash or a backslash", async () => {
    const b = boot();
    host.clearTranscribeRequests();
    for (const arg of [{ library: LOCAL.id, path: "Line 3 guides.assets/a.webm" }, { library: "nope", path: AUDIO_REL }, { library: SHARED.id, path: "../x.webm" }, { library: SHARED.id, path: "/x.webm" }, { library: SHARED.id, path: "a\\b.webm" }, { library: SHARED.id }]) {
      const r = await b.call(CH("start"), arg);
      expect(r.ok, JSON.stringify(arg)).toBe(false);
      expect(r.error, JSON.stringify(arg)).toMatch(/^(invalid|bad-path|not-found)/);
    }
    expect(host.transcribeRequests().filter((r) => r.route === "/transcribe")).toEqual([]);
  });
  it("no host: unavailable naming the host, no request; model null: unavailable naming the model, and no POST /transcribe is sent", async () => {
    const none = boot({ netting: false });
    const a = await none.call(CH("start"), { library: SHARED.id, path: AUDIO_REL });
    expect(a.error).toMatch(/^unavailable: .*host/i);
    host.setTranscribeModel(null);
    host.clearTranscribeRequests();
    const b = boot();
    const r = await b.call(CH("start"), { library: SHARED.id, path: AUDIO_REL });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^unavailable: .*model/i);
    expect(host.transcribeRequests().filter((x) => x.method === "POST")).toEqual([]);
  });
  it("an unknown job is not-found; an empty or huge job id is an invalid argument", async () => {
    const b = boot();
    expect((await b.call(CH("job"), "nope")).error).toMatch(/^not-found/);
    for (const bad of ["", "x".repeat(300), 5, null]) expect((await b.call(CH("job"), bad)).error, String(bad)).toMatch(/^invalid/);
  });
  it("no reply holds the Netting token or the Claude key", async () => {
    const b = boot({ claudeEnabled: true });
    let all = JSON.stringify(await b.call(CH("status")));
    const s = await b.call(CH("start"), { library: SHARED.id, path: AUDIO_REL });
    all += JSON.stringify(s) + JSON.stringify(await b.call(CH("job"), (s.value as { jobId: string }).jobId));
    host.setOffline(true);
    all += JSON.stringify(await b.call(CH("status")));
    expect(all).not.toContain(host.token);
    expect(all).not.toContain(T10_CLAUDE_KEY);
  });
});

describe("start accepts audio files only (review r1 should-fix 3)", () => {
  it("a note, a text file, a transcript file or no extension is refused before any request; an audio file is accepted", async () => {
    const b = boot();
    host.seed(`${SHARED_ROOT}/Handbook.assets/voice.m4a`, new Uint8Array([1, 2, 3]));
    host.clearTranscribeRequests();
    for (const path of ["Handbook.md", "Handbook.assets/notes.txt", "Handbook.assets/audio-2026-12-15-0930.webm.transcript.md", "Handbook.assets/noext", "Handbook.assets/script.js", "Handbook.assets/photo.png"]) {
      const r = await b.call(CH("start"), { library: SHARED.id, path });
      expect(r.ok, path).toBe(false);
      expect(r.error, path).toMatch(/^(invalid|bad-path)/);
    }
    expect(host.transcribeRequests().filter((r) => r.route === "/transcribe")).toEqual([]);
    const good = await b.call(CH("start"), { library: SHARED.id, path: "Handbook.assets/voice.m4a" });
    expect(good.ok).toBe(true);
    expect(host.transcribeRequests().filter((r) => r.method === "POST")).toHaveLength(1);
  });
});
