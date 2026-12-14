// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// T2 contract tests for the fake Netting core (Lydia, written before the code). Contract: ../CONTRACT-TESTS.md.
// Every endpoint of SPEC "Netting core" answers JSON that passes its zod schema (src/contract/index.ts);
// successes are 200 (206 for Range); errors are { error: { code, message } } with 400 / 403 / 404 / 409.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  ConflictSchema,
  CoreEventSchema,
  DevicesResponseSchema,
  FsListResponseSchema,
  ItemSchema,
  PeerPullResponseSchema,
  PinnedClipSchema,
  PinsResponseSchema,
  QuotaSchema,
  SearchResponseSchema,
  TrashResponseSchema,
} from "../../src/contract";
import { start as startCore } from "../fakes/fakeCore";
import { b64, call, del, enc, eventAfter, expectError, expectSchema, get, makeClip, post, put, q, stubClip, until } from "./helpers";

vi.setConfig({ testTimeout: 15000 });

let core: Awaited<ReturnType<typeof startCore>>;
beforeAll(async () => {
  core = await startCore({});
});
afterAll(async () => {
  await core.stop();
});

const DIR = "/T2-core";

describe("fake core: lifecycle", () => {
  it("listens on a free port and answers on 127.0.0.1", () => {
    expect(core.port).toBeGreaterThan(0);
    expect(core.url).toBe(`http://127.0.0.1:${core.port}`);
  });
});

describe("fake core: devices", () => {
  it("GET /v1/devices passes DevicesResponseSchema and has at least 3 devices", async () => {
    const r = await get(core.url, "/v1/devices");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type") ?? "").toMatch(/application\/json/);
    const d = expectSchema(DevicesResponseSchema, r.json);
    expect(d.devices.length).toBeGreaterThanOrEqual(3);
  });

  it("setOnline flips the device in /v1/devices and emits device.offline / device.online", async () => {
    const devices = expectSchema(DevicesResponseSchema, (await get(core.url, "/v1/devices")).json).devices;
    const dev = devices.find((x) => x.online)!;
    const ev = await eventAfter(core.url, () => core.setOnline(dev.id, false), (e) => e.type === "device.offline");
    expectSchema(CoreEventSchema, ev);
    expect(ev.deviceId).toBe(dev.id);
    const after = expectSchema(DevicesResponseSchema, (await get(core.url, "/v1/devices")).json).devices;
    expect(after.find((x) => x.id === dev.id)!.online).toBe(false);
    const ev2 = await eventAfter(core.url, () => core.setOnline(dev.id, true), (e) => e.type === "device.online");
    expectSchema(CoreEventSchema, ev2);
    expect(expectSchema(DevicesResponseSchema, (await get(core.url, "/v1/devices")).json).devices.find((x) => x.id === dev.id)!.online).toBe(true);
  });
});

describe("fake core: fs read", () => {
  it("GET /v1/fs/list?path=/ lists a seeded Shared tree of scope shared", async () => {
    const r = await get(core.url, "/v1/fs/list" + q({ path: "/" }));
    expect(r.status).toBe(200);
    const l = expectSchema(FsListResponseSchema, r.json);
    expect(l.path).toBe("/");
    expect(l.items.length).toBeGreaterThan(0);
    expect(l.items.some((i) => i.kind === "folder")).toBe(true);
    for (const i of l.items) {
      expect(i.scope).toBe("shared");
      expect(i.path.startsWith("/")).toBe(true);
    }
  });

  it("GET /v1/fs/stat returns the Item for a listed entry", async () => {
    const l = expectSchema(FsListResponseSchema, (await get(core.url, "/v1/fs/list" + q({ path: "/" }))).json);
    const first = l.items[0]!;
    const r = await get(core.url, "/v1/fs/stat" + q({ path: first.path }));
    expect(r.status).toBe(200);
    expect(expectSchema(ItemSchema, r.json)).toEqual(first);
  });

  it("unknown paths are 404", async () => {
    expectError(await get(core.url, "/v1/fs/list" + q({ path: "/nope-" + Date.now() })), 404);
    expectError(await get(core.url, "/v1/fs/stat" + q({ path: "/nope-" + Date.now() })), 404);
    expectError(await get(core.url, "/v1/fs/file" + q({ path: "/nope-" + Date.now() + ".txt" })), 404);
  });
});

describe("fake core: fs write", () => {
  it("POST /v1/fs/mkdir creates a folder and emits fs.changed", async () => {
    const ev = await eventAfter(
      core.url,
      async () => {
        const r = await post(core.url, "/v1/fs/mkdir", { path: DIR });
        expect(r.status).toBe(200);
        const item = expectSchema(ItemSchema, r.json);
        expect([item.kind, item.path, item.scope, item.trashed]).toEqual(["folder", DIR, "shared", false]);
      },
      (e) => e.type === "fs.changed",
    );
    expectSchema(CoreEventSchema, ev);
    expect(typeof ev.path).toBe("string");
    const l = expectSchema(FsListResponseSchema, (await get(core.url, "/v1/fs/list" + q({ path: "/" }))).json);
    expect(l.items.some((i) => i.path === DIR)).toBe(true);
  });

  const FILE = `${DIR}/range.txt`;
  const url = (extra: Record<string, string> = {}) => "/v1/fs/file" + q({ path: FILE, ...extra });

  it("PUT /v1/fs/file creates (version 1), then ifVersion=1 updates (version 2)", async () => {
    const a = await put(core.url, url(), enc("0123456789"), { headers: { "content-type": "application/octet-stream" } });
    expect(a.status).toBe(200);
    const created = expectSchema(ItemSchema, a.json);
    expect([created.path, created.kind, created.size, created.version]).toEqual([FILE, "file", 10, 1]);
    const b = await put(core.url, url({ ifVersion: "1" }), enc("0123456789ABCDEF"), { headers: { "content-type": "application/octet-stream" } });
    expect(b.status).toBe(200);
    const updated = expectSchema(ItemSchema, b.json);
    expect([updated.size, updated.version]).toEqual([16, 2]);
  });

  it("PUT with a stale ifVersion is 409 and carries the current Item", async () => {
    const r = await put(core.url, url({ ifVersion: "1" }), enc("someone else was first"), { headers: { "content-type": "application/octet-stream" } });
    expect(r.status).toBe(409);
    const c = expectSchema(ConflictSchema, r.json);
    expect(c.error.code).toBe("conflict");
    expect(c.current.path).toBe(FILE);
    expect(c.current.version).toBe(2);
    expect(c.current.size).toBe(16);
    // The file was not overwritten.
    expect(new TextDecoder().decode((await get(core.url, url())).bytes)).toBe("0123456789ABCDEF");
  });

  it("GET /v1/fs/file with Range is 206 with the right bytes and Content-Range", async () => {
    const r = await get(core.url, url(), { headers: { range: "bytes=2-5" } });
    expect(r.status).toBe(206);
    expect(new TextDecoder().decode(r.bytes)).toBe("2345");
    expect(r.headers.get("content-range")).toBe("bytes 2-5/16");
    const open = await get(core.url, url(), { headers: { range: "bytes=10-" } });
    expect(open.status).toBe(206);
    expect(new TextDecoder().decode(open.bytes)).toBe("ABCDEF");
    const whole = await get(core.url, url());
    expect(whole.status).toBe(200);
    expect(whole.bytes.length).toBe(16);
  });

  it("move, copy, trash, restore and delete-from-trash", async () => {
    const moved = await post(core.url, "/v1/fs/move", { from: FILE, to: `${DIR}/moved.txt` });
    expect(moved.status).toBe(200);
    expect(expectSchema(ItemSchema, moved.json).path).toBe(`${DIR}/moved.txt`);
    expectError(await get(core.url, "/v1/fs/stat" + q({ path: FILE })), 404);

    const copied = await post(core.url, "/v1/fs/copy", { from: `${DIR}/moved.txt`, to: `${DIR}/copy.txt` });
    expect(copied.status).toBe(200);
    const copy = expectSchema(ItemSchema, copied.json);
    expect(copy.path).toBe(`${DIR}/copy.txt`);
    expect(copy.id).not.toBe(expectSchema(ItemSchema, moved.json).id);

    const trashed = await post(core.url, "/v1/fs/trash", { path: `${DIR}/copy.txt` });
    expect(trashed.status).toBe(200);
    const t = expectSchema(TrashResponseSchema, trashed.json);
    expect(t.item.trashed).toBe(true);
    expectError(await get(core.url, "/v1/fs/stat" + q({ path: `${DIR}/copy.txt` })), 404);

    const restored = await post(core.url, "/v1/fs/restore", { id: t.id });
    expect(restored.status).toBe(200);
    const back = expectSchema(ItemSchema, restored.json);
    expect([back.path, back.trashed]).toEqual([`${DIR}/copy.txt`, false]);

    const t2 = expectSchema(TrashResponseSchema, (await post(core.url, "/v1/fs/trash", { path: `${DIR}/copy.txt` })).json);
    const gone = await del(core.url, `/v1/fs/trash/${encodeURIComponent(t2.id)}`);
    expect(gone.status).toBe(200);
    expect((gone.json as { ok?: unknown }).ok).toBe(true);
    expectError(await post(core.url, "/v1/fs/restore", { id: t2.id }), 404);
    expectError(await del(core.url, `/v1/fs/trash/${encodeURIComponent(t2.id)}`), 404);
  });

  it("GET /v1/fs/search?q finds a file by name (case-insensitive)", async () => {
    const r = await get(core.url, "/v1/fs/search" + q({ q: "MOVED" }));
    expect(r.status).toBe(200);
    const s = expectSchema(SearchResponseSchema, r.json);
    expect(s.q).toBe("MOVED");
    expect(s.items.some((i) => i.path === `${DIR}/moved.txt`)).toBe(true);
    const none = expectSchema(SearchResponseSchema, (await get(core.url, "/v1/fs/search" + q({ q: "zzz-no-such-name-zzz" }))).json);
    expect(none.items).toEqual([]);
  });
});

describe("fake core: pins and peer pull", () => {
  it("POST /v1/pins pins a clean text clip; GET lists it; pin.added and pin.removed events", async () => {
    const clip = makeClip({ content: "pin me", preview: "pin me" });
    let pinId = "";
    const added = await eventAfter(
      core.url,
      async () => {
        const r = await post(core.url, "/v1/pins", { clip, pinnedBy: "dev-test", label: "L", sessionRef: "s-1" });
        expect(r.status).toBe(200);
        const pin = expectSchema(PinnedClipSchema, r.json);
        pinId = pin.id;
        expect([pin.clipId, pin.type, pin.content, pin.pinnedBy, pin.label, pin.sessionRef]).toEqual([clip.id, "text", "pin me", "dev-test", "L", "s-1"]);
      },
      (e) => e.type === "pin.added",
    );
    expectSchema(CoreEventSchema, added);
    const list = expectSchema(PinsResponseSchema, (await get(core.url, "/v1/pins")).json);
    expect(list.pins.some((p) => p.id === pinId)).toBe(true);
    const removed = await eventAfter(
      core.url,
      async () => {
        const r = await del(core.url, `/v1/pins/${encodeURIComponent(pinId)}`);
        expect(r.status).toBe(200);
        expect((r.json as { ok?: unknown }).ok).toBe(true);
      },
      (e) => e.type === "pin.removed",
    );
    expectSchema(CoreEventSchema, removed);
    expect(removed.id).toBe(pinId);
    expect(expectSchema(PinsResponseSchema, (await get(core.url, "/v1/pins")).json).pins.some((p) => p.id === pinId)).toBe(false);
    expectError(await del(core.url, `/v1/pins/${encodeURIComponent(pinId)}`), 404);
  });

  it("an image pin keeps its blob: GET /v1/pins/:id/blob returns the bytes", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
    const clip = makeClip({ type: "image", blobRef: "blob-t2", preview: "thumb" });
    delete (clip as { content?: string }).content;
    const r = await post(core.url, "/v1/pins", { clip, pinnedBy: "dev-test", blobBase64: b64(bytes) });
    expect(r.status).toBe(200);
    const pin = expectSchema(PinnedClipSchema, r.json);
    expect(typeof pin.blobRef).toBe("string");
    const blob = await get(core.url, `/v1/pins/${encodeURIComponent(pin.id)}/blob`);
    expect(blob.status).toBe(200);
    expect(Array.from(blob.bytes)).toEqual(Array.from(bytes));
    expectError(await get(core.url, "/v1/pins/no-such-pin/blob"), 404);
  });

  it("a masked or blocked clip can never be pinned (403)", async () => {
    expectError(await post(core.url, "/v1/pins", { clip: stubClip("masked"), pinnedBy: "dev-test" }), 403);
    expectError(await post(core.url, "/v1/pins", { clip: stubClip("blocked"), pinnedBy: "dev-test" }), 403);
  });

  it("POST /v1/peer/pull returns another PC's clean clip, refuses masked (403), unknown (404), offline device (409)", async () => {
    const ok = await post(core.url, "/v1/peer/pull", { deviceId: core.peerClip.deviceId, clipId: core.peerClip.id });
    expect(ok.status).toBe(200);
    const pulled = expectSchema(PeerPullResponseSchema, ok.json);
    expect(pulled.clip.id).toBe(core.peerClip.id);
    expect(pulled.clip.filter.status).toBe("clean");

    expectError(await post(core.url, "/v1/peer/pull", { deviceId: core.maskedPeerClip.deviceId, clipId: core.maskedPeerClip.id }), 403);
    expectError(await post(core.url, "/v1/peer/pull", { deviceId: core.peerClip.deviceId, clipId: "no-such-clip" }), 404);

    await core.setOnline(core.peerClip.deviceId, false);
    try {
      expectError(await post(core.url, "/v1/peer/pull", { deviceId: core.peerClip.deviceId, clipId: core.peerClip.id }), 409, "device_offline");
    } finally {
      await core.setOnline(core.peerClip.deviceId, true);
    }
  });
});

describe("fake core: quota", () => {
  it("GET /v1/quota passes QuotaSchema with used <= limit", async () => {
    const r = await get(core.url, "/v1/quota");
    expect(r.status).toBe(200);
    const qu = expectSchema(QuotaSchema, r.json);
    expect(qu.limitBytes).toBeGreaterThan(0);
    expect(qu.usedBytes).toBeLessThanOrEqual(qu.limitBytes);
  });
});

describe("fake core: bad input is 400", () => {
  it("missing or malformed query parameters", async () => {
    expectError(await get(core.url, "/v1/fs/list"), 400);
    expectError(await get(core.url, "/v1/fs/stat"), 400);
    expectError(await get(core.url, "/v1/fs/file"), 400);
    expectError(await get(core.url, "/v1/fs/search"), 400);
    expectError(await put(core.url, "/v1/fs/file", enc("x")), 400);
    expectError(await put(core.url, "/v1/fs/file" + q({ path: `${DIR}/bad.txt`, ifVersion: "abc" }), enc("x")), 400);
    expectError(await get(core.url, "/v1/fs/list" + q({ path: "relative/path" })), 400);
    expectError(await get(core.url, "/v1/fs/list" + q({ path: "/../etc" })), 400);
  });

  it("missing fields, wrong types and invalid JSON in POST bodies", async () => {
    for (const p of ["/v1/fs/mkdir", "/v1/fs/move", "/v1/fs/copy", "/v1/fs/trash", "/v1/fs/restore", "/v1/pins", "/v1/peer/pull"]) {
      expectError(await post(core.url, p, {}), 400);
    }
    expectError(await post(core.url, "/v1/fs/mkdir", { path: 5 }), 400);
    expectError(await call(core.url, "POST", "/v1/fs/mkdir", { body: "{not json", headers: { "content-type": "application/json" } }), 400);
    expectError(await post(core.url, "/v1/pins", { clip: { id: "x" }, pinnedBy: "d" }), 400);
  });

  it("unknown route is 404 with the error shape", async () => {
    expectError(await get(core.url, "/v1/nope"), 404);
  });
});

describe("fake core: stop() and start()", () => {
  it("stop() refuses connections, start() brings the same port and the same data back", async () => {
    const port = core.port;
    await core.stop();
    await expect(fetch(core.url + "/v1/quota")).rejects.toThrow();
    await core.start();
    expect(core.port).toBe(port);
    await until(async () => (await get(core.url, "/v1/quota").catch(() => ({ status: 0 }))).status === 200, 3000, "core back up");
    const l = expectSchema(FsListResponseSchema, (await get(core.url, "/v1/fs/list" + q({ path: "/" }))).json);
    expect(l.items.some((i) => i.path === DIR)).toBe(true);
  });
});
