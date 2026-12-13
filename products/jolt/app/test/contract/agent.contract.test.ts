// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T2 contract tests for the fake Netting Agent (Lydia, written before the code). Contract: ../CONTRACT-TESTS.md.
// The Agent is started with the fake core's URL and relays core calls under /v1/core/* (Jolt never calls core).
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  AgentEventSchema,
  AgentStatusSchema,
  ClipSchema,
  ClipsResponseSchema,
  FilterSettingsSchema,
  FsListResponseSchema,
  ItemSchema,
  JoltListResponseSchema,
  LocalListResponseSchema,
  LocalRootsResponseSchema,
  AppRegisterResponseSchema,
  PickResultSchema,
} from "../../src/contract";
import { start as startAgent } from "../fakes/fakeAgent";
import { start as startCore } from "../fakes/fakeCore";
import { b64, del, enc, eventAfter, expectError, expectSchema, get, makeClip, post, put, q, stubClip, until } from "./helpers";

vi.setConfig({ testTimeout: 15000 });

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
let token = "";

beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});

describe("fake agent: lifecycle, status, register", () => {
  it("listens on 127.0.0.1 on a free port", () => {
    expect(agent.port).toBeGreaterThan(0);
    expect(agent.url).toBe(`http://127.0.0.1:${agent.port}`);
  });

  it("GET /v1/status passes AgentStatusSchema with no token; this device is pc-1; core is reachable", async () => {
    const r = await get(agent.url, "/v1/status");
    expect(r.status).toBe(200);
    const s = expectSchema(AgentStatusSchema, r.json);
    expect(s.device.name).toBe("pc-1");
    expect(s.coreReachable).toBe(true);
    expect(s.tailnetUp).toBe(true);
  });

  it("allows cross-origin reads (the browser build runs on another port): CORS * and OPTIONS preflight", async () => {
    const r = await get(agent.url, "/v1/status", { headers: { origin: "http://localhost:1420" } });
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    const pre = await fetch(agent.url + "/v1/status", { method: "OPTIONS", headers: { origin: "http://localhost:1420", "access-control-request-method": "GET" } });
    expect(pre.status).toBeLessThan(300);
    expect(pre.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("POST /v1/apps/register issues a token; a bad app name is 400", async () => {
    const r = await post(agent.url, "/v1/apps/register", { app: "frag" });
    expect(r.status).toBe(200);
    const reg = expectSchema(AppRegisterResponseSchema, r.json);
    expect(reg.app).toBe("frag");
    expect(reg.token.length).toBeGreaterThanOrEqual(16);
    token = reg.token;
    expectError(await post(agent.url, "/v1/apps/register", { app: "not-an-app" }), 400);
    expectError(await post(agent.url, "/v1/apps/register", {}), 400);
  });
});

describe("fake agent: /v1/jolt/* needs an app token", () => {
  const pick = {
    requestId: "r-1",
    hostApp: "frag",
    purpose: "Add photo",
    mode: "pick",
    accept: ["image/*"],
    sources: ["recent", "clipboard"],
    multiple: false,
  };
  const calls: [string, string, unknown][] = [
    ["POST", "/v1/jolt/pick", pick],
    ["POST", "/v1/jolt/save", { ...pick, mode: "save", saveAs: { name: "a.png", mime: "image/png", blobRef: "b-1" } }],
    ["POST", "/v1/jolt/put", { name: "a.png", scope: "shared", folder: "/Photos", contentBase64: b64("hi") }],
    ["GET", "/v1/jolt/list" + q({ scope: "shared", limit: "5" }), undefined],
    ["POST", "/v1/jolt/open", { itemId: "item-1" }],
  ];

  it("no token and a wrong token are 401 on every /v1/jolt/* call", async () => {
    for (const [m, p, body] of calls) {
      const none = await (m === "GET" ? get(agent.url, p) : post(agent.url, p, body));
      expectError(none, 401);
      const bad = await (m === "GET" ? get(agent.url, p, { token: "not-a-registered-token-0000" }) : post(agent.url, p, body, { token: "not-a-registered-token-0000" }));
      expectError(bad, 401);
    }
  });

  it("a registered token is not 401, and answers JSON that passes its schema", async () => {
    const pickRes = await post(agent.url, "/v1/jolt/pick", pick, { token });
    expect(pickRes.status).toBe(200);
    const pr = expectSchema(PickResultSchema, pickRes.json);
    expect(pr.requestId).toBe("r-1"); // the stub answers cancelled (T8 fills it)
    expect(pr.status).toBe("cancelled");

    const saveRes = await post(agent.url, "/v1/jolt/save", calls[1]![2], { token });
    expect(saveRes.status).toBe(200);
    expectSchema(PickResultSchema, saveRes.json);

    const putRes = await post(agent.url, "/v1/jolt/put", calls[2]![2], { token });
    expect(putRes.status).toBe(200);
    expect(expectSchema(ItemSchema, putRes.json).scope).toBe("shared");

    const listRes = await get(agent.url, calls[3]![1], { token });
    expect(listRes.status).toBe(200);
    expectSchema(JoltListResponseSchema, listRes.json);

    const openRes = await post(agent.url, "/v1/jolt/open", calls[4]![2], { token });
    expect(openRes.status).toBe(200);
    expect((openRes.json as { ok?: unknown }).ok).toBe(true);
  });

  it("bad bodies with a valid token are 400 (not 401)", async () => {
    expectError(await post(agent.url, "/v1/jolt/pick", { ...pick, mode: "open" }, { token }), 400);
    expectError(await post(agent.url, "/v1/jolt/pick", {}, { token }), 400);
    expectError(await post(agent.url, "/v1/jolt/save", { requestId: "x" }, { token }), 400);
    expectError(await post(agent.url, "/v1/jolt/put", { name: "x" }, { token }), 400);
    expectError(await post(agent.url, "/v1/jolt/open", {}, { token }), 400);
    expectError(await get(agent.url, "/v1/jolt/list" + q({ scope: "nowhere" }), { token }), 400);
  });

  it("the other endpoints need no token (status, clips, local, settings)", async () => {
    for (const p of ["/v1/status", "/v1/clips", "/v1/local/roots", "/v1/settings/filter"]) {
      expect((await get(agent.url, p)).status).toBe(200);
    }
  });
});

describe("fake agent: clips", () => {
  const old = makeClip({ id: "clip-old", capturedAt: "2026-12-12T09:00:00.000Z", content: "old", preview: "old" });
  const fresh = makeClip({ id: "clip-fresh", capturedAt: "2026-12-12T12:00:00.000Z", content: "fresh", preview: "fresh" });
  const img = makeClip({ id: "clip-img", type: "image", blobRef: "blob-img", capturedAt: "2026-12-12T11:00:00.000Z", preview: "thumb" });
  delete (img as { content?: string }).content;
  const png = new Uint8Array([137, 80, 78, 71, 9, 8, 7, 6]);
  const masked = stubClip("masked", { id: "clip-masked", blobRef: undefined });
  const blocked = stubClip("blocked", { id: "clip-blocked" });

  beforeAll(async () => {
    await agent.capture(old);
    await agent.capture(fresh);
    await agent.capture(img, png);
    await agent.capture(masked, png);
    await agent.capture(blocked, png);
  });

  it("GET /v1/clips passes ClipsResponseSchema, newest first", async () => {
    const r = await get(agent.url, "/v1/clips");
    expect(r.status).toBe(200);
    const { clips } = expectSchema(ClipsResponseSchema, r.json);
    const ids = clips.map((c) => c.id);
    for (const id of ["clip-old", "clip-fresh", "clip-img", "clip-masked", "clip-blocked"]) expect(ids).toContain(id);
    const times = clips.map((c) => Date.parse(c.capturedAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it("limit, since and type filters; bad values are 400", async () => {
    const one = expectSchema(ClipsResponseSchema, (await get(agent.url, "/v1/clips" + q({ limit: "1" }))).json);
    expect(one.clips.length).toBe(1);
    const since = expectSchema(ClipsResponseSchema, (await get(agent.url, "/v1/clips" + q({ since: "2026-12-12T11:30:00.000Z" }))).json);
    expect(since.clips.map((c) => c.id)).toContain("clip-fresh");
    expect(since.clips.map((c) => c.id)).not.toContain("clip-old");
    const imgs = expectSchema(ClipsResponseSchema, (await get(agent.url, "/v1/clips" + q({ type: "image" }))).json);
    expect(imgs.clips.length).toBeGreaterThan(0);
    for (const c of imgs.clips) expect(c.type).toBe("image");
    expectError(await get(agent.url, "/v1/clips" + q({ limit: "abc" })), 400);
    expectError(await get(agent.url, "/v1/clips" + q({ type: "bogus" })), 400);
    expectError(await get(agent.url, "/v1/clips" + q({ since: "yesterday" })), 400);
  });

  it("GET /v1/clips/:id returns the Clip; masked and blocked clip JSON has no content", async () => {
    const c = expectSchema(ClipSchema, (await get(agent.url, "/v1/clips/clip-fresh")).json);
    expect(c.content).toBe("fresh");
    for (const id of ["clip-masked", "clip-blocked"]) {
      const r = await get(agent.url, `/v1/clips/${id}`);
      expect(r.status).toBe(200);
      const stub = expectSchema(ClipSchema, r.json);
      expect(stub.filter.status).not.toBe("clean");
      expect("content" in (r.json as object)).toBe(false);
      expect(r.text).not.toContain('"content"');
    }
    const list = await get(agent.url, "/v1/clips");
    for (const c2 of expectSchema(ClipsResponseSchema, list.json).clips) if (c2.filter.status !== "clean") expect("content" in c2).toBe(false);
    expectError(await get(agent.url, "/v1/clips/no-such-clip"), 404);
  });

  it("GET /v1/clips/:id/blob: clean blob is 200 with the bytes; masked and blocked are refused (403); missing is 404", async () => {
    const ok = await get(agent.url, "/v1/clips/clip-img/blob");
    expect(ok.status).toBe(200);
    expect(Array.from(ok.bytes)).toEqual(Array.from(png));
    // The refusal comes before the blob lookup, even though a blob was stored for these two.
    expectError(await get(agent.url, "/v1/clips/clip-masked/blob"), 403);
    expectError(await get(agent.url, "/v1/clips/clip-blocked/blob"), 403);
    expectError(await get(agent.url, "/v1/clips/clip-fresh/blob"), 404); // text clip: no blob
    expectError(await get(agent.url, "/v1/clips/no-such-clip/blob"), 404);
  });

  it("GET /v1/events delivers clip.captured after capture()", async () => {
    const c = makeClip({ content: "live", preview: "live" });
    const ev = await eventAfter(agent.url, () => agent.capture(c), (e) => e.type === "clip.captured");
    expectSchema(AgentEventSchema, ev);
    expect((ev.clip as { id: string }).id).toBe(c.id);
  });

  it("DELETE /v1/clips/:id deletes one (clip.deleted event); DELETE /v1/clips clears history", async () => {
    const c = makeClip({ content: "bye", preview: "bye" });
    await agent.capture(c);
    const ev = await eventAfter(
      agent.url,
      async () => {
        const r = await del(agent.url, `/v1/clips/${c.id}`);
        expect(r.status).toBe(200);
        expect((r.json as { ok?: unknown }).ok).toBe(true);
      },
      (e) => e.type === "clip.deleted",
    );
    expectSchema(AgentEventSchema, ev);
    expect(ev.id).toBe(c.id);
    expectError(await get(agent.url, `/v1/clips/${c.id}`), 404);
    expectError(await del(agent.url, `/v1/clips/${c.id}`), 404);

    const all = await del(agent.url, "/v1/clips");
    expect(all.status).toBe(200);
    expect((all.json as { ok?: unknown }).ok).toBe(true);
    expect(expectSchema(ClipsResponseSchema, (await get(agent.url, "/v1/clips")).json).clips).toEqual([]);
  });
});

describe("fake agent: local files (rooted in a temp folder; protected folders never listed)", () => {
  const root = () => agent.localRoot;
  const names = async (path: string) => expectSchema(LocalListResponseSchema, (await get(agent.url, "/v1/local/list" + q({ path }))).json).items.map((i) => i.name);

  beforeAll(() => {
    mkdirSync(join(root(), ".ssh"), { recursive: true });
    writeFileSync(join(root(), ".ssh", "id_t2_fake"), "synthetic placeholder, not a key");
    mkdirSync(join(root(), "AppData", "Roaming", "Microsoft", "Credentials"), { recursive: true });
    writeFileSync(join(root(), "AppData", "Roaming", "Microsoft", "Credentials", "blob"), "synthetic");
    mkdirSync(join(root(), "Documents"), { recursive: true });
    writeFileSync(join(root(), "Documents", "note.txt"), "hello local");
    mkdirSync(agent.dataDir, { recursive: true });
    writeFileSync(join(agent.dataDir, "agent.db"), "synthetic");
  });

  it("GET /v1/local/roots passes LocalRootsResponseSchema and includes the fake's temp root", async () => {
    const r = await get(agent.url, "/v1/local/roots");
    expect(r.status).toBe(200);
    const { roots } = expectSchema(LocalRootsResponseSchema, r.json);
    expect(roots.some((x) => x.path === root())).toBe(true);
  });

  it("GET /v1/local/list passes the schema and lists scope-local Items with absolute paths", async () => {
    const r = await get(agent.url, "/v1/local/list" + q({ path: root() }));
    expect(r.status).toBe(200);
    const l = expectSchema(LocalListResponseSchema, r.json);
    expect(l.path).toBe(root());
    expect(l.items.map((i) => i.name)).toContain("Documents");
    for (const i of l.items) {
      expect(i.scope).toBe("local");
      expect(i.path.startsWith(root())).toBe(true);
    }
  });

  it("never lists .ssh, AppData/Roaming/Microsoft/Credentials or the Agent data folder, even though they exist", async () => {
    expect(await names(root())).not.toContain(".ssh");
    expect(await names(join(root(), "AppData", "Roaming", "Microsoft"))).not.toContain("Credentials");
    expect(await names(dirOf(agent.dataDir))).not.toContain(basename(agent.dataDir));
    // Asking for them directly is refused (403), and so is reading a file inside them.
    expectError(await get(agent.url, "/v1/local/list" + q({ path: join(root(), ".ssh") })), 403);
    expectError(await get(agent.url, "/v1/local/list" + q({ path: join(root(), "AppData", "Roaming", "Microsoft", "Credentials") })), 403);
    expectError(await get(agent.url, "/v1/local/list" + q({ path: agent.dataDir })), 403);
    expectError(await get(agent.url, "/v1/local/file" + q({ path: join(root(), ".ssh", "id_t2_fake") })), 403);
    expectError(await post(agent.url, "/v1/local/write", { path: join(root(), ".ssh", "new"), contentBase64: b64("x") }), 403);
  });

  it("paths outside every root are 403; a missing path under the root is 404", async () => {
    expectError(await get(agent.url, "/v1/local/list" + q({ path: "/etc" })), 403);
    expectError(await get(agent.url, "/v1/local/list" + q({ path: join(root(), "..", "..") })), 403);
    expectError(await get(agent.url, "/v1/local/list" + q({ path: join(root(), "no-such-folder") })), 404);
  });

  it("GET /v1/local/file returns the bytes", async () => {
    const r = await get(agent.url, "/v1/local/file" + q({ path: join(root(), "Documents", "note.txt") }));
    expect(r.status).toBe(200);
    expect(r.text).toBe("hello local");
  });

  it("write, rename and trash change the temp root and answer schema-valid JSON", async () => {
    const path = join(root(), "Documents", "made.txt");
    const w = await post(agent.url, "/v1/local/write", { path, contentBase64: b64("made by write") });
    expect(w.status).toBe(200);
    const item = expectSchema(ItemSchema, w.json);
    expect([item.scope, item.path, item.size]).toEqual(["local", path, 13]);
    expect((await get(agent.url, "/v1/local/file" + q({ path }))).text).toBe("made by write");

    const renamed = await post(agent.url, "/v1/local/rename", { path, newName: "renamed.txt" });
    expect(renamed.status).toBe(200);
    expect(expectSchema(ItemSchema, renamed.json).name).toBe("renamed.txt");
    expect(await names(join(root(), "Documents"))).toEqual(expect.arrayContaining(["renamed.txt", "note.txt"]));
    expect(await names(join(root(), "Documents"))).not.toContain("made.txt");

    const t = await post(agent.url, "/v1/local/trash", { path: join(root(), "Documents", "renamed.txt") });
    expect(t.status).toBe(200);
    expect((t.json as { ok?: unknown }).ok).toBe(true);
    expect(await names(join(root(), "Documents"))).not.toContain("renamed.txt");
  });

  it("symlinks inside the root that point outside it or at a protected folder are 403 on every local call", async () => {
    const outside = mkdtempSync(join(tmpdir(), "jolt-t2-outside-"));
    writeFileSync(join(outside, "secret.txt"), "outside the root");
    symlinkSync(outside, join(root(), "linkout"), "dir");
    symlinkSync(join(root(), ".ssh"), join(root(), "linkssh"), "dir");
    symlinkSync(join(root(), "AppData", "Roaming", "Microsoft", "Credentials"), join(root(), "linkcred"), "dir");
    symlinkSync(join(outside, "secret.txt"), join(root(), "linkfile.txt"), "file");
    const targets: [string, string][] = [
      ["linkout", "secret.txt"],
      ["linkssh", "id_t2_fake"],
      ["linkcred", "blob"],
    ];
    for (const [link, inner] of targets) {
      const dir = join(root(), link);
      const file = join(dir, inner);
      expectError(await get(agent.url, "/v1/local/list" + q({ path: dir })), 403);
      expectError(await get(agent.url, "/v1/local/file" + q({ path: file })), 403);
      expectError(await post(agent.url, "/v1/local/write", { path: join(dir, "new-t2.txt"), contentBase64: b64("x") }), 403);
      expectError(await post(agent.url, "/v1/local/write", { path: file, contentBase64: b64("x") }), 403);
      expectError(await post(agent.url, "/v1/local/rename", { path: file, newName: "renamed-t2" }), 403);
      expectError(await post(agent.url, "/v1/local/trash", { path: file }), 403);
      // The link itself as the target of rename or trash.
      expectError(await post(agent.url, "/v1/local/rename", { path: dir, newName: "renamed-link" }), 403);
      expectError(await post(agent.url, "/v1/local/trash", { path: dir }), 403);
    }
    expectError(await get(agent.url, "/v1/local/file" + q({ path: join(root(), "linkfile.txt") })), 403);
    expectError(await post(agent.url, "/v1/local/write", { path: join(root(), "linkfile.txt"), contentBase64: b64("x") }), 403);
    expectError(await post(agent.url, "/v1/local/trash", { path: join(root(), "linkfile.txt") }), 403);
    // Nothing was written outside, and the links are not listed as readable folders.
    expect((await get(agent.url, "/v1/local/list" + q({ path: outside }))).status).toBe(403);
    const listed = expectSchema(LocalListResponseSchema, (await get(agent.url, "/v1/local/list" + q({ path: root() }))).json).items.map((i) => i.name);
    for (const n of ["linkout", "linkssh", "linkcred", "linkfile.txt"]) expect(listed).not.toContain(n);
  });

  it("bad input is 400", async () => {
    expectError(await get(agent.url, "/v1/local/list"), 400);
    expectError(await get(agent.url, "/v1/local/file"), 400);
    expectError(await post(agent.url, "/v1/local/write", {}), 400);
    expectError(await post(agent.url, "/v1/local/rename", { path: join(root(), "Documents", "note.txt") }), 400);
    expectError(await post(agent.url, "/v1/local/rename", { path: join(root(), "Documents", "note.txt"), newName: "a/b" }), 400);
    expectError(await post(agent.url, "/v1/local/trash", {}), 400);
  });
});

function dirOf(p: string): string {
  return p.slice(0, Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\")));
}

describe("fake agent: filter settings", () => {
  it("GET and PUT /v1/settings/filter round-trip; a bad body is 400", async () => {
    const first = expectSchema(FilterSettingsSchema, (await get(agent.url, "/v1/settings/filter")).json);
    expect(Array.isArray(first.denylist)).toBe(true);
    const next = { denylist: [...first.denylist, "t2-test-app.exe"], extraPatterns: ["t2-pattern"] };
    const r = await put(agent.url, "/v1/settings/filter", next);
    expect(r.status).toBe(200);
    expect(expectSchema(FilterSettingsSchema, r.json)).toEqual(next);
    expect(expectSchema(FilterSettingsSchema, (await get(agent.url, "/v1/settings/filter")).json)).toEqual(next);
    expectError(await put(agent.url, "/v1/settings/filter", { denylist: "x" }), 400);
    expectError(await put(agent.url, "/v1/settings/filter", {}), 400);
  });
});

describe("fake agent: relays core calls under /v1/core/*", () => {
  it("GET /v1/core/fs/list equals the core's own answer", async () => {
    const direct = await get(core.url, "/v1/fs/list" + q({ path: "/" }));
    const relayed = await get(agent.url, "/v1/core/fs/list" + q({ path: "/" }));
    expect(relayed.status).toBe(200);
    expect(expectSchema(FsListResponseSchema, relayed.json)).toEqual(expectSchema(FsListResponseSchema, direct.json));
  });

  it("writes, Range, 409 and 400 pass through with the same status and body", async () => {
    const dir = "/T2-relay";
    const mk = await post(agent.url, "/v1/core/fs/mkdir", { path: dir });
    expect(mk.status).toBe(200);
    expect(expectSchema(ItemSchema, (await get(core.url, "/v1/fs/stat" + q({ path: dir }))).json).kind).toBe("folder");
    const file = "/v1/core/fs/file" + q({ path: `${dir}/r.txt` });
    expect((await put(agent.url, file, enc("0123456789"), { headers: { "content-type": "application/octet-stream" } })).status).toBe(200);
    const range = await get(agent.url, file, { headers: { range: "bytes=2-5" } });
    expect(range.status).toBe(206);
    expect(new TextDecoder().decode(range.bytes)).toBe("2345");
    const stale = await put(agent.url, "/v1/core/fs/file" + q({ path: `${dir}/r.txt`, ifVersion: "0" }), enc("x"), { headers: { "content-type": "application/octet-stream" } });
    expect(stale.status).toBe(409);
    expect((stale.json as { current?: { version?: number } }).current?.version).toBe(1);
    expectError(await post(agent.url, "/v1/core/fs/mkdir", {}), 400);
    expectError(await get(agent.url, "/v1/core/nope"), 404);
  });

  it("emits item.changed on its own /v1/events after a core fs change made through it", async () => {
    const ev = await eventAfter(
      agent.url,
      () => post(agent.url, "/v1/core/fs/mkdir", { path: `/T2-relay/ev-${Date.now()}` }),
      (e) => e.type === "item.changed",
    );
    expectSchema(AgentEventSchema, ev);
  });

  it("stopping the core: status says coreReachable:false, core.status event, relay is 502 core_unreachable; start() recovers", async () => {
    try {
      const ev = await eventAfter(agent.url, () => core.stop(), (e) => e.type === "core.status" && e.coreReachable === false, 5000);
      expectSchema(AgentEventSchema, ev);
      await until(async () => expectSchema(AgentStatusSchema, (await get(agent.url, "/v1/status")).json).coreReachable === false, 5000, "coreReachable false");
      const s = await get(agent.url, "/v1/status");
      expect(s.status).toBe(200); // the Agent itself stays up
      expectError(await get(agent.url, "/v1/core/fs/list" + q({ path: "/" })), 502, "core_unreachable");
    } finally {
      await core.start();
    }
    await until(async () => expectSchema(AgentStatusSchema, (await get(agent.url, "/v1/status")).json).coreReachable === true, 5000, "coreReachable true");
    expect((await get(agent.url, "/v1/core/fs/list" + q({ path: "/" }))).status).toBe(200);
  });
});

describe("fake agent: stop() and start()", () => {
  it("stop() closes the port; start() reopens the same port", async () => {
    const port = agent.port;
    await agent.stop();
    await expect(fetch(agent.url + "/v1/status")).rejects.toThrow();
    await agent.start();
    expect(agent.port).toBe(port);
    await until(async () => (await get(agent.url, "/v1/status").catch(() => ({ status: 0 }))).status === 200, 3000, "agent back up");
  });
});
