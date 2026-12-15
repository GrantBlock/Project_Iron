// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerIpc } from "../src/native/ipc";
import { startFakeAgent, type FakeAgent } from "./fake-agent";
import { startFakeNetting, type FakeNetting } from "./fake-netting";
import { treeHash } from "./t3-helpers";
import { LOCAL, SHARED, SHARED_ROOT, localFiles, sharedFiles } from "./t4-fixtures";
import { PICK_LOCAL, PICK_SHARED, SECRET_TEXT, fragSessions, hostClips } from "./t9-fixtures";

// T9 acceptance (Lydia, before the code): the main process's integration channels through `registerIpc`, against the fake Netting server (core routes) and the
// fake Agent (HTTP on loopback). The page never learns a disk path or a token: it sends { library, path } and the main process resolves the Agent's path
// (`<library root>/<path>`, the host path for a Shared library). Channels: distill:integrations:status | jolt-pick | jolt-reveal | apps-open | clips |
// frag-sessions | frag-session. Replies are { ok, value | error }. Contract: test/T9-CONTRACT.md "Main process".
type Reply = { ok: boolean; value?: unknown; error?: string };
type Handler = (event: unknown, ...args: unknown[]) => Promise<Reply>;
const APP = "distill://app/";
const CH = (n: string) => `distill:integrations:${n}`;

let home: string;
let root: string;
let host: FakeNetting;
let agent: FakeAgent;
const closers: (() => void)[] = [];

function boot(opts: { netting?: boolean; agent?: boolean; agentToken?: string } = {}) {
  const handlers = new Map<string, Handler>();
  const sender = { id: 1, isDestroyed: () => false, send: () => undefined, once: () => undefined };
  const ipc = registerIpc({
    ipcMain: { handle: (c: string, h: Handler) => void handlers.set(c, h) } as never,
    fs,
    settingsDir: home,
    version: "0.1.0",
    isAppUrl: (u: string) => u.startsWith(APP),
    netting: opts.netting === false ? null : { url: host.url, token: host.token },
    agent: opts.agent === false ? null : { url: agent.url, token: opts.agentToken ?? agent.token },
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
  home = mkdtempSync(join(tmpdir(), "distill-t9-ipc-"));
  root = join(home, "Plant Notes");
  for (const [p, v] of Object.entries(localFiles())) {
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
  host.setClips(hostClips());
  host.setFragSessions(fragSessions());
  agent = await startFakeAgent();
});
afterEach(async () => {
  for (const c of closers.splice(0)) c();
  await host.stop().catch(() => undefined);
  await agent.stop().catch(() => undefined);
  rmSync(home, { recursive: true, force: true });
});

describe("the channels", () => {
  it("all seven exist and answer the app's own page only; a foreign page reaches neither the Agent nor the host", async () => {
    const b = boot();
    for (const n of ["status", "jolt-pick", "jolt-reveal", "apps-open", "clips", "frag-sessions", "frag-session"]) expect(b.handlers.has(CH(n)), n).toBe(true);
    host.clearCoreRequests();
    agent.clearCalls();
    const foreign = { senderFrame: { url: "https://example.invalid/" }, sender: { id: 2 } };
    const r1 = await b.handlers.get(CH("apps-open"))!(foreign, { app: "collide", library: LOCAL.id, path: "Index.md" });
    const r2 = await b.handlers.get(CH("clips"))!(foreign, 50);
    const r3 = await b.handlers.get(CH("jolt-pick"))!(foreign, { types: ["*"] });
    for (const r of [r1, r2, r3]) {
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/not the Distill window/);
    }
    expect(agent.calls()).toEqual([]);
    expect(host.coreRequests()).toEqual([]);
  });
});

describe("status", () => {
  it("agent and host both answer: { agent: true, host: true }", async () => {
    expect(await boot().ok(CH("status"))).toEqual({ agent: true, host: true });
  });
  it("neither is configured: { agent: false, host: false }, and nothing is called", async () => {
    agent.clearCalls();
    expect(await boot({ netting: false, agent: false }).ok(CH("status"))).toEqual({ agent: false, host: false });
    expect(agent.calls()).toEqual([]);
  });
  it("the Agent probe is GET /agent/status with the app token; an Agent that went away is false, never a rejection", async () => {
    const b = boot();
    await b.ok(CH("status"));
    const probe = agent.callsOf("status");
    expect(probe.length).toBeGreaterThanOrEqual(1);
    expect(probe.every((c) => c.authorized)).toBe(true);
    agent.setDown(true);
    expect(await b.ok(CH("status"))).toEqual({ agent: false, host: true });
    await agent.stop();
    expect(await b.ok(CH("status"))).toEqual({ agent: false, host: true });
  });
  it("a host that is offline is host: false", async () => {
    const b = boot();
    host.setOffline(true);
    expect(await b.ok(CH("status"))).toEqual({ agent: true, host: false });
  });
  it("an Agent that refuses the token is agent: false", async () => {
    expect(await boot({ agentToken: "other-token-0000" }).ok(CH("status"))).toEqual({ agent: false, host: true });
  });
});

describe("Jolt through the Agent", () => {
  it("jolt-pick sends POST /agent/jolt/pick with exactly { types } and the token, and returns the pick (or null)", async () => {
    const b = boot();
    agent.answerPick(PICK_SHARED, PICK_LOCAL, null);
    expect(await b.ok(CH("jolt-pick"), { types: ["*"] })).toEqual(PICK_SHARED);
    expect(await b.ok(CH("jolt-pick"), { types: ["*"] })).toEqual(PICK_LOCAL);
    expect(await b.ok(CH("jolt-pick"), { types: ["*"] })).toBeNull();
    const calls = agent.callsOf("pick");
    expect(calls.map((c) => c.body)).toEqual([{ types: ["*"] }, { types: ["*"] }, { types: ["*"] }]);
    expect(calls.every((c) => c.authorized)).toBe(true);
  });
  it("a pick whose path climbs out ('..') or is not a Jolt path is refused, not returned", async () => {
    const b = boot();
    agent.answerPick({ scope: "shared", path: "A/../../x", name: "x" });
    const r = await b.call(CH("jolt-pick"), { types: ["*"] });
    expect(r.ok).toBe(false);
  });
  it("jolt-reveal of a Local note sends { path } only, the note's absolute path under the library root", async () => {
    const b = boot();
    await b.ok(CH("jolt-reveal"), { library: LOCAL.id, path: "Projects/Pump skid notes.md" });
    expect(agent.callsOf("reveal").map((c) => c.body)).toEqual([{ path: `${root}/Projects/Pump skid notes.md` }]);
  });
  it("a folder and a library root reveal the same way (the root is the library's root itself)", async () => {
    const b = boot();
    await b.ok(CH("jolt-reveal"), { library: LOCAL.id, path: "Projects" });
    await b.ok(CH("jolt-reveal"), { library: LOCAL.id, path: "" });
    expect(agent.callsOf("reveal").map((c) => c.body)).toEqual([{ path: `${root}/Projects` }, { path: root }]);
  });
  it("a Shared note reveals its host path: <library root on the host>/<path>", async () => {
    const b = boot();
    await b.ok(CH("jolt-reveal"), { library: SHARED.id, path: "Specs/Drive spec.md" });
    expect(agent.callsOf("reveal").map((c) => c.body)).toEqual([{ path: `${SHARED_ROOT}/Specs/Drive spec.md` }]);
  });
  it("an unknown library, or a path that climbs out of its library, is refused before the Agent is called", async () => {
    const b = boot();
    for (const arg of [{ library: "lib-nope", path: "a.md" }, { library: LOCAL.id, path: "../outside.md" }, { library: LOCAL.id, path: "A/../../x.md" }, { library: LOCAL.id, path: "/etc/hosts" }]) {
      const r = await b.call(CH("jolt-reveal"), arg);
      expect(r.ok, JSON.stringify(arg)).toBe(false);
    }
    expect(agent.calls().filter((c) => c.call === "reveal")).toEqual([]);
  });
  it("with no Agent configured every Agent call rejects 'unavailable' and names the Agent; an Agent that is gone rejects the same", async () => {
    const none = boot({ agent: false });
    for (const [ch, arg] of [[CH("jolt-pick"), { types: ["*"] }], [CH("jolt-reveal"), { library: LOCAL.id, path: "Index.md" }], [CH("apps-open"), { app: "collide", library: LOCAL.id, path: "Index.md" }]] as const) {
      const r = await none.call(ch, arg);
      expect(r.ok, ch).toBe(false);
      expect(r.error, ch).toMatch(/^unavailable: .*agent/i);
    }
    const gone = boot();
    await agent.stop();
    const r = await gone.call(CH("jolt-reveal"), { library: LOCAL.id, path: "Index.md" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^unavailable: .*agent/i);
  });
});

describe("Send to Collide (O12): one way, the path and nothing else", () => {
  it("apps-open sends POST /agent/apps/open with exactly { app: 'collide', path } (the note's absolute path)", async () => {
    const b = boot();
    await b.ok(CH("apps-open"), { app: "collide", library: LOCAL.id, path: "Line 3 guides.md" });
    const calls = agent.callsOf("open");
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ app: "collide", path: `${root}/Line 3 guides.md` });
    expect(Object.keys(calls[0].body as object).sort()).toEqual(["app", "path"]);
    expect(calls[0].authorized).toBe(true);
  });
  it("a Shared note is sent by its host path", async () => {
    const b = boot();
    await b.ok(CH("apps-open"), { app: "collide", library: SHARED.id, path: "Handbook.md" });
    expect(agent.callsOf("open").map((c) => c.body)).toEqual([{ app: "collide", path: `${SHARED_ROOT}/Handbook.md` }]);
  });
  it("any app but collide is refused, and the Agent is not called", async () => {
    const b = boot();
    const r = await b.call(CH("apps-open"), { app: "shatter", library: LOCAL.id, path: "Index.md" });
    expect(r.ok).toBe(false);
    expect(agent.callsOf("open")).toEqual([]);
  });
  it("nothing is read back: whatever the Agent answers is not returned, and no file on disk or on the host changes", async () => {
    const b = boot();
    agent.setOpenReply({ callouts: ["Move the guide"], markup: "data:image/png;base64,AAAA", text: "changed text" });
    const disk = treeHash(root);
    host.clearWrites();
    const r = await b.call(CH("apps-open"), { app: "collide", library: LOCAL.id, path: "Line 3 guides.md" });
    expect(r.ok).toBe(true);
    expect(r.value ?? null).toBeNull();
    expect(JSON.stringify(r)).not.toContain("Move the guide");
    expect(treeHash(root)).toBe(disk);
    expect(host.writes()).toEqual([]);
  });
});

describe("clips and Frag from the core", () => {
  it("clips asks GET /jolt/clips?limit=50 (the limit the page sends) and nothing else", async () => {
    const b = boot();
    await b.ok(CH("clips"), 50);
    await b.ok(CH("clips"), 10);
    const reqs = host.coreRequests().filter((r) => r.route === "/jolt/clips");
    expect(reqs.map((r) => r.query)).toEqual(["limit=50", "limit=10"]);
  });
  it("a clip the host lists but flags secret is dropped here, so its text never leaves the main process (A: the host already filters; defence in depth)", async () => {
    const b = boot();
    host.setHostFiltersSecrets(false);
    const unfiltered = await b.ok<{ id: string }[]>(CH("clips"), 50);
    expect(unfiltered.map((c) => c.id)).toEqual(["clip-text", "clip-image", "clip-code", "clip-md", "clip-image-2", "clip-hoard"]);
    expect(JSON.stringify(unfiltered)).not.toContain(SECRET_TEXT);
    host.setHostFiltersSecrets(true);
    const filtered = await b.ok<{ id: string }[]>(CH("clips"), 50);
    expect(filtered.map((c) => c.id)).toEqual(unfiltered.map((c) => c.id));
  });
  it("an image clip's bytes arrive as the host sent them (base64 or bytes, equal on decode)", async () => {
    const b = boot();
    const clips = await b.ok<{ id: string; kind: string; dataBase64?: string; bytes?: Uint8Array }[]>(CH("clips"), 50);
    const img = clips.find((c) => c.id === "clip-image")!;
    const got = img.dataBase64 !== undefined ? Buffer.from(img.dataBase64, "base64") : Buffer.from(img.bytes!);
    expect(got.equals(Buffer.from(hostClips().find((c) => c.id === "clip-image")!.dataBase64!, "base64"))).toBe(true);
  });
  it("frag-sessions asks GET /frag/sessions; frag-session asks GET /frag/sessions/{id} and returns the summary and the shots", async () => {
    const b = boot();
    const list = await b.ok<{ id: string; shots: number }[]>(CH("frag-sessions"));
    expect(list.map((s) => [s.id, s.shots])).toEqual([["L3-jam", 2], ["L3-drive", 0]]);
    const one = await b.ok<{ summary: string; shots: { id: string; name: string }[] }>(CH("frag-session"), "L3-jam");
    expect(one.summary).toBe(fragSessions()[0].summary);
    expect(one.shots.map((s) => s.name)).toEqual(["jam-shot-1.png", "jam-shot-2.png"]);
    expect(host.coreRequests().map((r) => r.route)).toEqual(["/frag/sessions", "/frag/sessions/L3-jam"]);
  });
  it("an unknown session rejects not-found; an empty id is refused before the host is asked", async () => {
    const b = boot();
    host.clearCoreRequests();
    const r = await b.call(CH("frag-session"), "nope");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^not-found/);
    const bad = await b.call(CH("frag-session"), "");
    expect(bad.ok).toBe(false);
    expect(host.coreRequests().map((x) => x.route)).toEqual(["/frag/sessions/nope"]);
  });
  it("with no host configured the core channels reject 'unavailable' and name the host; no request is made", async () => {
    const b = boot({ netting: false });
    host.clearCoreRequests();
    for (const [ch, arg] of [[CH("clips"), 50], [CH("frag-sessions"), undefined], [CH("frag-session"), "L3-jam"]] as const) {
      const r = arg === undefined ? await b.call(ch) : await b.call(ch, arg);
      expect(r.ok, ch).toBe(false);
      expect(r.error, ch).toMatch(/^unavailable: .*host/i);
    }
    expect(host.coreRequests()).toEqual([]);
  });
  it("a host that is offline rejects 'unavailable' too", async () => {
    const b = boot();
    host.setOffline(true);
    const r = await b.call(CH("clips"), 50);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/^unavailable/i);
  });
});

describe("no secret reaches a reply", () => {
  it("neither the Agent's token nor the host's token appears in any reply, error or not", async () => {
    const b = boot();
    const replies: Reply[] = [];
    replies.push(await b.call(CH("status")), await b.call(CH("clips"), 50), await b.call(CH("frag-sessions")), await b.call(CH("frag-session"), "nope"), await b.call(CH("jolt-reveal"), { library: "lib-nope", path: "a.md" }));
    await agent.stop();
    replies.push(await b.call(CH("jolt-reveal"), { library: LOCAL.id, path: "Index.md" }), await b.call(CH("jolt-pick"), { types: ["*"] }));
    const text = JSON.stringify(replies);
    expect(text).not.toContain(agent.token);
    expect(text).not.toContain(host.token);
  });
});
