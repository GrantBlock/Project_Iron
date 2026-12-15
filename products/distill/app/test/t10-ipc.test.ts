// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerIpc } from "../src/native/ipc";
import { startFakeClaude, type FakeClaude } from "./fake-ai";
import { createFakeCredentials, type FakeCredentials } from "./fake-credentials";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { treeHash } from "./t3-helpers";
import { LOCAL, SHARED, SHARED_ROOT, localFiles, sharedFiles } from "./t4-fixtures";
import { CLAUDE_ACCOUNT, ENABLED, ENABLED_ID, MANUAL, MANUAL_ID, T10_CLAUDE_KEY, fakeAiText, t10Local, type FakeAiBody } from "./t10-fixtures";
import { DEFAULTS, clone } from "./t14-fixtures";

// T10 acceptance (Lydia, before the code): the main process's AI channels through `registerIpc`, against the fake Netting server (`POST /ai/run`) and the fake
// Claude endpoint (HTTP on loopback). AI goes to Netting core when the host is reachable, otherwise to the device's own Claude connection, otherwise nowhere;
// the page never learns a key or a token; nothing is sent without a call. Also the store's one write gate (T10-6). Contract: test/T10-CONTRACT.md.
// Channels: distill:ai:status | distill:ai:run. Replies are { ok, value | error }. No real network: both servers are on 127.0.0.1.
type Reply = { ok: boolean; value?: unknown; error?: string };
type Handler = (event: unknown, ...args: unknown[]) => Promise<Reply>;
const APP = "distill://app/";
const CH = (n: string) => `distill:ai:${n}`;
const REQ: FakeAiBody = { action: "summarize", noteId: MANUAL_ID, input: "Guide spacing is 11-1/4 inch at the infeed." };

let home: string;
let root: string;
let host: FakeNetting;
let claude: FakeClaude;
let creds: FakeCredentials;
const closers: (() => void)[] = [];

interface BootOptions { netting?: boolean; claudeEndpoint?: boolean; claudeEnabled?: boolean; key?: string | null; aiTimeoutMs?: number }
function boot(o: BootOptions = {}) {
  const handlers = new Map<string, Handler>();
  const sender = { id: 1, isDestroyed: () => false, send: () => undefined, once: () => undefined };
  const settings = clone(DEFAULTS) as Record<string, unknown>;
  settings.claudeConnection = { enabled: o.claudeEnabled ?? false };
  writeFileSync(join(home, "settings.json"), JSON.stringify(settings));
  creds = createFakeCredentials(o.key === null ? {} : { [CLAUDE_ACCOUNT]: o.key ?? claude.key });
  const ipc = registerIpc({
    ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never,
    fs,
    settingsDir: home,
    version: "0.1.0",
    isAppUrl: (u: string) => u.startsWith(APP),
    netting: o.netting === false ? null : { url: host.url, token: host.token },
    claude: o.claudeEndpoint === false ? null : { url: claude.url },
    credentials: creds,
    aiTimeoutMs: o.aiTimeoutMs,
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
  home = mkdtempSync(join(tmpdir(), "distill-t10-ipc-"));
  root = join(home, "Plant Notes");
  for (const [p, v] of Object.entries({ ...localFiles(), ...t10Local() })) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), typeof v === "string" ? v : Buffer.from(v.base64, "base64"));
  }
  writeFileSync(
    join(home, "libraries.json"),
    JSON.stringify({
      version: 1,
      libraries: [
        { id: LOCAL.id, name: LOCAL.name, root, scope: "local", isObsidianVault: false },
        { id: SHARED.id, name: SHARED.name, root: SHARED_ROOT, scope: "shared", isObsidianVault: false },
      ],
    }),
  );
  host = await startFakeNetting();
  for (const [p, v] of Object.entries(sharedFiles())) host.seed(`${SHARED_ROOT}/${p}`, typeof v === "string" ? v : new Uint8Array(Buffer.from(v.base64, "base64")));
  claude = await startFakeClaude({ key: T10_CLAUDE_KEY });
});
afterEach(async () => {
  for (const c of closers.splice(0)) c();
  await host.stop().catch(() => undefined);
  await claude.stop().catch(() => undefined);
  rmSync(home, { recursive: true, force: true });
});

const noRequests = () => {
  expect(host.aiRequests()).toEqual([]);
  expect(claude.requests()).toEqual([]);
};

describe("the channels", () => {
  it("both exist and answer the app's own page only; a foreign page reaches neither service", async () => {
    const b = boot({ claudeEnabled: true });
    for (const n of ["status", "run"]) expect(b.handlers.has(CH(n)), n).toBe(true);
    const foreign = { senderFrame: { url: "https://example.invalid/" }, sender: { id: 2 } };
    const r1 = await b.handlers.get(CH("run"))!(foreign, REQ);
    const r2 = await b.handlers.get(CH("status"))!(foreign);
    for (const r of [r1, r2]) {
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/not the Distill window/);
    }
    noRequests();
  });
  it("a bad request is refused before any service: unknown action, empty note id, extra keys, a selection that is not a string", async () => {
    const b = boot({ claudeEnabled: true });
    for (const bad of [{ ...REQ, action: "rm-rf" }, { ...REQ, noteId: "" }, { ...REQ, token: "x" }, { ...REQ, selection: 3 }, { ...REQ, input: 3 }, null, "summarize"]) {
      const r = await b.call(CH("run"), bad);
      expect(r.ok, JSON.stringify(bad)).toBe(false);
      expect(r.error).toMatch(/^invalid/);
    }
    noRequests();
  });
});

describe("status (T10-2): { host, claude }, never rejects, sends nothing", () => {
  it("no host and no Claude connection: both false", async () => {
    const b = boot({ netting: false });
    expect(await b.ok(CH("status"))).toEqual({ host: false, claude: false });
  });
  it("a reachable host: host true", async () => {
    const b = boot();
    expect(await b.ok(CH("status"))).toEqual({ host: true, claude: false });
  });
  it("Claude counts only with the connection switched on in Settings AND a key in the credential store AND an endpoint (A: DISTILL_CLAUDE_URL, fake only in Run 1)", async () => {
    expect(await boot({ netting: false, claudeEnabled: true }).ok(CH("status"))).toEqual({ host: false, claude: true });
    expect(await boot({ netting: false, claudeEnabled: false }).ok(CH("status"))).toEqual({ host: false, claude: false });
    expect(await boot({ netting: false, claudeEnabled: true, key: null }).ok(CH("status"))).toEqual({ host: false, claude: false });
    expect(await boot({ netting: false, claudeEnabled: true, claudeEndpoint: false }).ok(CH("status"))).toEqual({ host: false, claude: false });
  });
  it("a host that is switched off is host false and the call still answers", async () => {
    const b = boot({ claudeEnabled: true });
    host.setOffline(true);
    expect(await b.ok(CH("status"))).toEqual({ host: false, claude: true });
    await host.stop();
    expect(await b.ok(CH("status"))).toEqual({ host: false, claude: true });
  });
  it("polling status many times sends no AI request to either service, and the key never leaves the credential store in the reply", async () => {
    const b = boot({ claudeEnabled: true });
    let all = "";
    for (let i = 0; i < 5; i++) all += JSON.stringify(await b.call(CH("status")));
    noRequests();
    expect(all).not.toContain(T10_CLAUDE_KEY);
    expect(all).not.toContain(host.token);
  });
});

describe("run: where the request goes (T10-2)", () => {
  it("host reachable: Netting core only, with the exact body; the fake Claude gets nothing, even with a key set", async () => {
    const b = boot({ claudeEnabled: true });
    const r = await b.ok<{ service: string; text: string }>(CH("run"), REQ);
    expect(r).toEqual({ service: "core", text: fakeAiText(REQ) });
    expect(host.aiRequests().map((x) => x.body)).toEqual([REQ]);
    expect(claude.requests()).toEqual([]);
  });
  it("the body has action, noteId, input and selection only when there is one", async () => {
    const b = boot();
    await b.ok(CH("run"), { action: "distill-selection", noteId: ENABLED_ID, selection: "Guide steps in about three eighths.", input: "whole note" });
    await b.ok(CH("run"), { action: "suggest", noteId: ENABLED_ID, input: "whole note" });
    const bodies = host.aiRequests().map((x) => x.body as Record<string, unknown>);
    expect(Object.keys(bodies[0]!).sort()).toEqual(["action", "input", "noteId", "selection"]);
    expect(Object.keys(bodies[1]!).sort()).toEqual(["action", "input", "noteId"]);
  });
  it("no host, Claude set: the direct Claude endpoint only, same body, the key from the credential store in x-api-key; the core gets nothing", async () => {
    const b = boot({ netting: false, claudeEnabled: true });
    const r = await b.ok<{ service: string; text: string }>(CH("run"), REQ);
    expect(r).toEqual({ service: "claude", text: fakeAiText(REQ) });
    expect(claude.requests().map((x) => [x.body, x.credential])).toEqual([[REQ, T10_CLAUDE_KEY]]);
    expect(host.aiRequests()).toEqual([]);
  });
  it("the host is there but switched off (offline) and Claude is set: Claude only", async () => {
    const b = boot({ claudeEnabled: true });
    host.setOffline(true);
    const r = await b.ok<{ service: string }>(CH("run"), REQ);
    expect(r.service).toBe("claude");
    expect(claude.requests()).toHaveLength(1);
    expect(host.aiRequests()).toEqual([]);
  });
  it("when the host comes back, requests go to the core again; nothing was queued while it was away (A)", async () => {
    const b = boot({ claudeEnabled: true });
    host.setOffline(true);
    await b.ok(CH("run"), REQ);
    host.setOffline(false);
    claude.clear();
    expect(await b.ok<{ service: string }>(CH("run"), REQ)).toMatchObject({ service: "core" });
    expect(host.aiRequests()).toHaveLength(1);
    expect(claude.requests()).toEqual([]);
  });
  it("neither: unavailable, naming AI, and no request anywhere", async () => {
    const b = boot({ netting: false });
    const r = await b.call(CH("run"), REQ);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^unavailable: .*\bAI\b/);
    noRequests();
  });
  it("the Claude connection switched off in Settings counts as none, also with a key in the store", async () => {
    const b = boot({ netting: false, claudeEnabled: false });
    expect((await b.call(CH("run"), REQ)).error).toMatch(/^unavailable/);
    noRequests();
  });
  it("Settings is read at each call: switching the connection on takes effect without a restart (A)", async () => {
    const b = boot({ netting: false, claudeEnabled: false });
    expect((await b.call(CH("run"), REQ)).ok).toBe(false);
    const s = clone(DEFAULTS) as Record<string, unknown>;
    s.claudeConnection = { enabled: true };
    writeFileSync(join(home, "settings.json"), JSON.stringify(s));
    expect((await b.call(CH("run"), REQ)).ok).toBe(true);
    expect(claude.requests()).toHaveLength(1);
  });
});

describe("run: failures never switch service behind the user's back, and never print a secret", () => {
  it("the host is reachable but its AI fails: an error naming the core; the fake Claude gets nothing (the label would be wrong)", async () => {
    const b = boot({ claudeEnabled: true });
    host.setAiStatus(500);
    const r = await b.call(CH("run"), REQ);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^unavailable: .*core/i);
    expect(claude.requests()).toEqual([]);
  });
  it("Claude fails (500, a wrong key, a dropped connection): an error naming Claude, without the key", async () => {
    const b = boot({ netting: false, claudeEnabled: true });
    claude.setStatus(500);
    const a = await b.call(CH("run"), REQ);
    claude.setStatus(0);
    const c2 = boot({ netting: false, claudeEnabled: true, key: "FAKE-WRONG-KEY-NOT-REAL" });
    const w = await c2.call(CH("run"), REQ);
    claude.setDown(true);
    const d = await b.call(CH("run"), REQ);
    for (const r of [a, w, d]) {
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/^(unavailable|unauthorized): .*claude/i);
      expect(JSON.stringify(r)).not.toContain(T10_CLAUDE_KEY);
      expect(JSON.stringify(r)).not.toContain("FAKE-WRONG-KEY-NOT-REAL");
    }
  });
  it("an answer that takes longer than the AI limit (aiTimeoutMs, A: 120 s by default) is cut off with an error naming the service, for the core and for Claude", async () => {
    const b = boot({ claudeEnabled: true, aiTimeoutMs: 300 });
    host.setAiDelay(5000);
    const t0 = Date.now();
    const r = await b.call(CH("run"), REQ);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^unavailable: .*core/i);
    expect(Date.now() - t0).toBeLessThan(3000);
    const c = boot({ netting: false, claudeEnabled: true, aiTimeoutMs: 300 });
    claude.setDelay(5000);
    const t1 = Date.now();
    const r2 = await c.call(CH("run"), REQ);
    expect(r2.ok).toBe(false);
    expect(r2.error).toMatch(/^unavailable: .*claude/i);
    expect(Date.now() - t1).toBeLessThan(3000);
  });
  it("no reply of any call holds the Netting token or the Claude key", async () => {
    const b = boot({ claudeEnabled: true });
    let all = JSON.stringify(await b.call(CH("run"), REQ));
    host.setOffline(true);
    all += JSON.stringify(await b.call(CH("run"), REQ));
    all += JSON.stringify(await b.call(CH("status")));
    expect(all).not.toContain(T10_CLAUDE_KEY);
    expect(all).not.toContain(host.token);
  });
});

describe("run: the answer is the whole streamed text", () => {
  it("every chunk joined, in order, also with characters beyond ASCII", async () => {
    const b = boot();
    const req: FakeAiBody = { action: "summarize", noteId: "lib-local:ü.md", input: "Führungsbreite 11-1/4 in — Förderband ≥ 42 ft/min" };
    const r = await b.ok<{ text: string }>(CH("run"), req);
    expect(r.text).toBe(fakeAiText(req));
    expect(r.text.length).toBeGreaterThan(20);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The store gate (T10-6): an AI-origin write to a manual note's body is refused, in one place.
// ---------------------------------------------------------------------------------------------------------------------
describe("the store's write gate (A): origin 'ai' may write AI notes, and the body only of an AI-enabled note", () => {
  const AI_NOTES = "Line 3 guides.assets/ai-notes.md";
  const rev = async (b: ReturnType<typeof boot>, lib: string, path: string) => (await b.ok<{ rev: string }>("distill:store:read", lib, path)).rev;
  const bytes = (s: string) => new Uint8Array(Buffer.from(s));
  const disk = (p: string) => readFileSync(join(root, p), "utf8");

  it("a manual note's body: refused with ai-manual, the file untouched byte for byte, nothing else written", async () => {
    const b = boot();
    const before = treeHash(root);
    const text = disk(MANUAL);
    const r = await b.call("distill:store:write", LOCAL.id, MANUAL, bytes(text + "\nAI wrote this.\n"), { baseRev: await rev(b, LOCAL.id, MANUAL), origin: "ai" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^ai-manual: /);
    expect(disk(MANUAL)).toBe(text);
    expect(treeHash(root)).toBe(before);
  });
  it("a note with front matter that does not parse counts as manual", async () => {
    const b = boot();
    writeFileSync(join(root, "Broken.md"), "---\nai: enabled\ntitle: [unclosed\n---\nbody\n");
    const r = await b.call("distill:store:write", LOCAL.id, "Broken.md", bytes("changed"), { baseRev: await rev(b, LOCAL.id, "Broken.md"), origin: "ai" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^ai-manual: /);
    expect(disk("Broken.md")).toBe("---\nai: enabled\ntitle: [unclosed\n---\nbody\n");
  });
  it("an AI-enabled note's body is allowed", async () => {
    const b = boot();
    const text = disk(ENABLED);
    const r = await b.call("distill:store:write", LOCAL.id, ENABLED, bytes(text + "> [!ai] x\n"), { baseRev: await rev(b, LOCAL.id, ENABLED), origin: "ai" });
    expect(r.ok).toBe(true);
    expect(disk(ENABLED)).toBe(text + "> [!ai] x\n");
  });
  it("the note's own .assets/ai-notes.md is allowed for a manual note: create, then write", async () => {
    const b = boot();
    const c = await b.call("distill:store:create", LOCAL.id, AI_NOTES, bytes("one\n"), { origin: "ai" });
    expect(c.ok).toBe(true);
    const w = await b.call("distill:store:write", LOCAL.id, AI_NOTES, bytes("two\n"), { baseRev: await rev(b, LOCAL.id, AI_NOTES), origin: "ai" });
    expect(w.ok).toBe(true);
    expect(disk(AI_NOTES)).toBe("two\n");
  });
  it("an AI-origin create of a note outside .assets/ is refused", async () => {
    const b = boot();
    const r = await b.call("distill:store:create", LOCAL.id, "Made by AI.md", bytes("# x\n"), { origin: "ai" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^ai-manual: /);
    expect(fs.existsSync(join(root, "Made by AI.md"))).toBe(false);
  });
  it("a write without an origin (the user typing) to a manual note is never refused", async () => {
    const b = boot();
    const text = disk(MANUAL);
    const r = await b.call("distill:store:write", LOCAL.id, MANUAL, bytes(text + "mine\n"), { baseRev: await rev(b, LOCAL.id, MANUAL) });
    expect(r.ok).toBe(true);
  });
  it("any other origin is refused as an invalid argument", async () => {
    const b = boot();
    const r = await b.call("distill:store:write", LOCAL.id, MANUAL, bytes("x"), { baseRev: await rev(b, LOCAL.id, MANUAL), origin: "bot" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^invalid/);
  });
  it("a Shared library has the same gate: the host sees no write for a manual note", async () => {
    const b = boot();
    host.clearWrites();
    const path = "Handbook.md";
    const r = await b.call("distill:store:write", SHARED.id, path, bytes("AI text"), { baseRev: await rev(b, SHARED.id, path), origin: "ai" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^ai-manual: /);
    expect(host.writes().filter((w) => w.method === "PUT")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Review r1 should-fix 3: the gate allows `ai-notes.md` directly inside a `*.assets/` folder and no other file.
// ---------------------------------------------------------------------------------------------------------------------
describe("the write gate is narrow (review r1 should-fix 3): only a file named ai-notes.md directly in a .assets/ folder", () => {
  const bytes = (s: string) => new Uint8Array(Buffer.from(s));
  const disk = (p: string) => (fs.existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null);
  const rev = async (b: ReturnType<typeof boot>, lib: string, path: string) => (await b.ok<{ rev: string }>("distill:store:read", lib, path)).rev;

  it("another file name in the same .assets/ folder: an AI-origin create is refused, nothing is written", async () => {
    const b = boot();
    const before = treeHash(root);
    for (const path of ["Line 3 guides.assets/notes.md", "Line 3 guides.assets/ai-notes.txt", "Line 3 guides.assets/ai-notes.md.bak", "Line 3 guides.assets/pic.png"]) {
      const r = await b.call("distill:store:create", LOCAL.id, path, bytes("AI wrote this\n"), { origin: "ai" });
      expect(r.ok, path).toBe(false);
      expect(r.error, path).toMatch(/^ai-manual: /);
      expect(disk(path), path).toBeNull();
    }
    expect(treeHash(root)).toBe(before);
  });
  it("an existing user file in a .assets/ folder cannot be overwritten with origin 'ai', and an ai-notes.md in a deeper folder is refused", async () => {
    const b = boot();
    const pic = "Projects/Pump skid notes.assets/pic.png";
    const picBefore = readFileSync(join(root, pic));
    const w = await b.call("distill:store:write", LOCAL.id, pic, bytes("not a png"), { baseRev: await rev(b, LOCAL.id, pic), origin: "ai" });
    expect(w.ok).toBe(false);
    expect(w.error).toMatch(/^ai-manual: /);
    expect(readFileSync(join(root, pic)).equals(picBefore)).toBe(true);
    const deep = await b.call("distill:store:create", LOCAL.id, "Line 3 guides.assets/sub/ai-notes.md", bytes("x\n"), { origin: "ai" });
    expect(deep.ok).toBe(false);
    expect(deep.error).toMatch(/^ai-manual: /);
    expect(disk("Line 3 guides.assets/sub/ai-notes.md")).toBeNull();
  });
  it("an ai-notes.md outside any .assets/ folder is refused too", async () => {
    const b = boot();
    for (const path of ["ai-notes.md", "Projects/ai-notes.md"]) {
      const r = await b.call("distill:store:create", LOCAL.id, path, bytes("x\n"), { origin: "ai" });
      expect(r.ok, path).toBe(false);
      expect(r.error, path).toMatch(/^ai-manual: /);
    }
  });
  it("ai-notes.md in the .assets/ folder of another note is still allowed: the gate sees a path, not the open note (contract, A)", async () => {
    const b = boot();
    const r = await b.call("distill:store:create", LOCAL.id, "Projects/Jam review.assets/ai-notes.md", bytes("x\n"), { origin: "ai" });
    expect(r.ok).toBe(true);
    expect(disk("Projects/Jam review.assets/ai-notes.md")).toBe("x\n");
  });
  it("a Shared library has the same narrow gate: no PUT reaches the host for another file name", async () => {
    const b = boot();
    host.clearWrites();
    const r = await b.call("distill:store:create", SHARED.id, "Handbook.assets/notes.md", bytes("x\n"), { origin: "ai" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^ai-manual: /);
    expect(host.writes().filter((w) => w.method === "PUT")).toEqual([]);
    const ok = await b.call("distill:store:create", SHARED.id, "Handbook.assets/ai-notes.md", bytes("x\n"), { origin: "ai" });
    expect(ok.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Review r1 should-fix 4: a redirect on an AI call is an error and nothing follows it.
// ---------------------------------------------------------------------------------------------------------------------
describe("a redirect on distill:ai:run is an error; nothing is sent to the redirect target (review r1 should-fix 4)", () => {
  let target: FakeClaude;
  beforeEach(async () => {
    target = await startFakeClaude({ key: "FAKE-OTHER-KEY-NOT-REAL" });
  });
  afterEach(async () => {
    await target.stop().catch(() => undefined);
  });

  for (const status of [301, 302, 307, 308] as const) {
    it(`the Claude endpoint answers ${status} to a second server: an error naming Claude, the second server got no request (so no x-api-key), no key in the reply`, async () => {
      const b = boot({ netting: false, claudeEnabled: true });
      claude.setRedirect(`${target.url}/ai/run`, status);
      const r = await b.call(CH("run"), REQ);
      expect(target.requests(), "nothing reaches the redirect target").toEqual([]);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/^(unavailable|invalid): .*claude/i);
      expect(JSON.stringify(r)).not.toContain(T10_CLAUDE_KEY);
      expect(claude.requests()).toHaveLength(1);
    });
  }
  for (const status of [302, 307] as const) {
    it(`the Netting core answers ${status} to a second server: an error naming the core, no request to the second server, and Claude is not tried`, async () => {
      const b = boot({ claudeEnabled: true });
      host.setAiRedirect(`${target.url}/ai/run`, status);
      const r = await b.call(CH("run"), REQ);
      expect(target.requests(), "nothing reaches the redirect target").toEqual([]);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/^unavailable: .*core/i);
      expect(claude.requests()).toEqual([]);
      expect(JSON.stringify(r)).not.toContain(host.token);
    });
  }
  it("a redirect to the same server is an error as well (nothing is followed)", async () => {
    const b = boot({ netting: false, claudeEnabled: true });
    claude.setRedirect(`${claude.url}/ai/run`);
    const r = await b.call(CH("run"), REQ);
    expect(r.ok).toBe(false);
    expect(claude.requests()).toHaveLength(1); // the original request only, not a second one after the redirect
  });
  it("status polls never follow a redirect either: the page still gets { host, claude } and the target sees nothing", async () => {
    const b = boot({ claudeEnabled: true });
    claude.setRedirect(`${target.url}/ai/run`);
    host.setAiRedirect(`${target.url}/ai/run`);
    expect(await b.ok(CH("status"))).toEqual({ host: true, claude: true });
    expect(target.requests()).toEqual([]);
  });
});
