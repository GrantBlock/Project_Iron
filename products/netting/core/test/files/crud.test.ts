// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { startFilesEnv, closeAll, member, create, createOk, readText, listShared, sharedHas, sha, Item } from "./helpers";

afterEach(closeAll);

describe("create (POST /files) - SPEC 3.2 Files, 2.5", () => {
  it("creates a plain file: 201 Item (validates with @netting/api), version 1 (A), sha256 and size of the body, storage under <dataDir>/shared/<userId>/", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const r = await create(env, m.token, "docs/[doc-1].txt", "marker-alpha-1");
    expect(r.status).toBe(201);
    const item = Item.parse(r.body);
    expect(item).toMatchObject({ userId: m.userId, scope: "shared", kind: "file", path: "docs/[doc-1].txt", name: "[doc-1].txt", format: "plain", trashed: false, version: 1, sourceDevice: m.deviceId, sourceApp: "jolt", size: 14, sha256: sha("marker-alpha-1") });
    expect(listShared(env.dataDir, m.userId).length).toBeGreaterThan(0);
    expect(sharedHas(env.dataDir, m.userId, "marker-alpha-1")).toBe(true);
  });
  it("a .jolt file has format jolt (A)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const r = await create(env, m.token, "[part-1].jolt", "{}");
    expect(Item.parse(r.body).format).toBe("jolt");
  });
  it("creates a folder; parents of a file path are created on the way (A)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const f = await env.req("POST", "/files", { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { path: "lib", kind: "folder", sourceApp: "jolt" } });
    expect(f.status).toBe(201);
    expect(Item.parse(f.body)).toMatchObject({ kind: "folder", path: "lib", size: 0 });
    await createOk(env, m.token, "deep/er/[doc-2].txt");
    const l = await env.req("GET", "/files?path=deep", { token: m.token });
    expect(l.body.items.map((i: any) => i.path)).toEqual(["deep/er"]);
    expect(l.body.nextCursor === null || typeof l.body.nextCursor === "string").toBe(true);
  });
  it("same Idempotency-Key replays the same item (same id, no second item, no 409)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const key = randomUUID();
    const a = await create(env, m.token, "[doc-1].txt", "one", {}, { "idempotency-key": key });
    const b = await create(env, m.token, "[doc-1].txt", "one", {}, { "idempotency-key": key });
    expect(a.status).toBe(201);
    expect([200, 201]).toContain(b.status);
    expect(b.body.id).toBe(a.body.id);
    expect(b.body.version).toBe(1);
    const l = await env.req("GET", "/files?path=", { token: m.token });
    expect(l.body.items).toHaveLength(1);
  });
  it("a name clash without a key match is 409 { code, message }", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    await createOk(env, m.token, "[doc-1].txt");
    const r = await create(env, m.token, "[doc-1].txt", "other");
    expect(r.status).toBe(409);
    expect(typeof r.body.code).toBe("string"); expect(typeof r.body.message).toBe("string");
    expect(await readText(env, m.token, (await env.req("GET", "/files/by-path?path=%5Bdoc-1%5D.txt", { token: m.token })).body.id)).toBe("hello");
  });
  it("a bad body (no path, bad kind) is 400", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    for (const json of [{ kind: "file", body: "x" }, { path: "a", kind: "socket" }, { path: "", kind: "file" }]) {
      const r = await env.req("POST", "/files", { token: m.token, headers: { "idempotency-key": randomUUID() }, json });
      expect(r.status, JSON.stringify(json)).toBe(400);
    }
  });
});

describe("read", () => {
  it("by id (bytes, ETag = version, Accept-Ranges), by path (Item JSON) and /meta (Item JSON) (A: by-path returns metadata)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "a/[doc-1].txt", "0123456789");
    const g = await env.req("GET", `/files/${it1.id}`, { token: m.token });
    expect(g.status).toBe(200);
    expect(g.raw.toString()).toBe("0123456789");
    expect(String(g.headers.etag).replace(/"/g, "")).toBe("1");
    expect(g.headers["accept-ranges"]).toBe("bytes");
    const bp = await env.req("GET", "/files/by-path?path=a%2F%5Bdoc-1%5D.txt", { token: m.token });
    expect(bp.status).toBe(200);
    expect(Item.parse(bp.body).id).toBe(it1.id);
    const meta = await env.req("GET", `/files/${it1.id}/meta`, { token: m.token });
    expect(Item.parse(meta.body)).toEqual(Item.parse(bp.body));
  });
  it("unknown id and unknown path are 404 { code, message }", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    for (const p of ["/files/nope", "/files/nope/meta", "/files/by-path?path=missing.txt"]) {
      const r = await env.req("GET", p, { token: m.token });
      expect(r.status, p).toBe(404); expect(typeof r.body.code).toBe("string");
    }
  });
  it("Range: bytes=2-5 -> 206 with Content-Range; open end; suffix; out of range -> 416", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt", "0123456789");
    const r = async (range: string) => env.req("GET", `/files/${it1.id}`, { token: m.token, headers: { range } });
    const a = await r("bytes=2-5");
    expect(a.status).toBe(206); expect(a.raw.toString()).toBe("2345"); expect(a.headers["content-range"]).toBe("bytes 2-5/10");
    expect((await r("bytes=7-")).raw.toString()).toBe("789");
    expect((await r("bytes=-3")).raw.toString()).toBe("789");
    expect((await r("bytes=50-60")).status).toBe(416);
  });
  it("GET /files lists a folder and searches names with ?q=, paged by cursor", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    for (const p of ["d/a-1.txt", "d/a-2.txt", "d/b-1.txt", "other.txt"]) await createOk(env, m.token, p);
    const l = await env.req("GET", "/files?path=d", { token: m.token });
    expect(l.body.items.map((i: any) => i.path).sort()).toEqual(["d/a-1.txt", "d/a-2.txt", "d/b-1.txt"]);
    for (const i of l.body.items) Item.parse(i);
    const q = await env.req("GET", "/files?q=a-", { token: m.token });
    expect(q.body.items.map((i: any) => i.path).sort()).toEqual(["d/a-1.txt", "d/a-2.txt"]);
    const p1 = await env.req("GET", "/files?path=d&limit=2", { token: m.token });
    expect(p1.body.items).toHaveLength(2); expect(typeof p1.body.nextCursor).toBe("string");
    const p2 = await env.req("GET", `/files?path=d&limit=2&cursor=${encodeURIComponent(p1.body.nextCursor)}`, { token: m.token });
    expect(p2.body.items).toHaveLength(1); expect(p2.body.nextCursor).toBeNull();
  });
});
