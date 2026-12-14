// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startFilesEnv, closeAll, member, createOk, put, readText, openStream, drain, sha, Item, ItemVersion } from "./helpers";

afterEach(closeAll);

describe("PUT /files/{id} with If-Match (etag = version) - SPEC 2.5, NA6", () => {
  it("correct If-Match: 200 Item, version +1, new content, sha256 and size updated, ETag header", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt", "v1");
    const r = await put(env, m.token, it1.id, 1, "version two");
    expect(r.status).toBe(200);
    expect(Item.parse(r.body)).toMatchObject({ id: it1.id, version: 2, size: 11, sha256: sha("version two"), path: "[doc-1].txt" });
    expect(String(r.headers.etag).replace(/"/g, "")).toBe("2");
    expect(await readText(env, m.token, it1.id)).toBe("version two");
    expect(Date.parse(r.body.modifiedAt)).toBeGreaterThanOrEqual(Date.parse(it1.modifiedAt));
  });
  it("a quoted etag (\"1\") is accepted too (A)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt");
    const r = await env.req("PUT", `/files/${it1.id}`, { token: m.token, headers: { "if-match": '"1"' }, data: "x" });
    expect(r.status).toBe(200);
  });
  it("stale If-Match: 412 { code: 'stale' } (A), message, current version in the body (currentVersion) and the ETag header; file unchanged", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt", "base");
    expect((await put(env, m.token, it1.id, 1, "pc-1 edit")).status).toBe(200);
    const r = await put(env, m.token, it1.id, 1, "pc-2 edit");
    expect(r.status).toBe(412);
    expect(r.body.code).toBe("stale");
    expect(typeof r.body.message).toBe("string");
    expect(r.body.currentVersion).toBe(2);
    expect(String(r.headers.etag).replace(/"/g, "")).toBe("2");
    expect(await readText(env, m.token, it1.id)).toBe("pc-1 edit");
    expect((await env.req("GET", `/files/${it1.id}/meta`, { token: m.token })).body.version).toBe(2);
  });
  it("two writers with the same version: exactly one wins (200) and one gets 412", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt");
    const rs = await Promise.all([put(env, m.token, it1.id, 1, "A"), put(env, m.token, it1.id, 1, "B")]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 412]);
  });
  it("missing If-Match: 428 or 400 (A: 428) with code missing_if_match; file unchanged", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt", "keep");
    const r = await put(env, m.token, it1.id, null, "nope");
    expect([400, 428]).toContain(r.status);
    expect(r.body.code).toBe("missing_if_match");
    expect(await readText(env, m.token, it1.id)).toBe("keep");
  });
  it("PUT on an unknown id is 404; a non-numeric If-Match is 400", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt");
    expect((await put(env, m.token, "nope", 1, "x")).status).toBe(404);
    expect((await put(env, m.token, it1.id, "abc", "x")).status).toBe(400);
  });
  it("PUT on a folder is 400 (A)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const f = await env.req("POST", "/files", { token: m.token, headers: { "idempotency-key": "k-folder-1" }, json: { path: "lib", kind: "folder" } });
    expect((await put(env, m.token, f.body.id, f.body.version, "x")).status).toBe(400);
  });
});

describe("file events on the feed (needs NT05) - NA6: a write shows on the other PCs", () => {
  it("PUT emits file.changed to the user's other device within 1 s, with subject item id and the new version (A: payload.version, payload.path)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const { pairDevice } = await import("./helpers");
    const other = await pairDevice(env, m.userId, { name: "[pc-2]" });
    const it1 = await createOk(env, m.token, "[doc-1].txt");
    const s = await openStream(env.url, other.token, "files");
    const t0 = Date.now();
    await put(env, m.token, it1.id, 1, "from pc-1");
    const f = await s.next((x) => x.event === "file.changed", 1000);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(f.data).toMatchObject({ topic: "files", type: "file.changed", userId: m.userId, subject: { kind: "item", id: it1.id }, payload: { version: 2, path: "[doc-1].txt" } });
  });
  it("create emits file.changed; delete emits file.deleted; restore emits file.restored; a failed (412) PUT emits nothing", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const s = await openStream(env.url, m.token, "files");
    const it1 = await createOk(env, m.token, "[doc-1].txt");
    expect((await s.next(undefined, 1000)).event).toBe("file.changed");
    await put(env, m.token, it1.id, 99, "stale");
    const del = await env.req("DELETE", `/files/${it1.id}`, { token: m.token });
    expect((await s.next(undefined, 1000)).event).toBe("file.deleted");
    await env.req("POST", `/trash/${del.body.id}/restore`, { token: m.token });
    expect((await s.next(undefined, 1000)).event).toBe("file.restored");
    expect(await drain(s, 300)).toEqual([]);
  });
  it("another user does not see these events", async () => {
    const env = await startFilesEnv();
    const a = await member(env, "[member-1]"), b = await member(env, "[member-2]");
    const s = await openStream(env.url, b.token, "files");
    await createOk(env, a.token, "[doc-1].txt");
    expect(await drain(s, 300)).toEqual([]);
  });
});

describe("versions: keep the last 10, restore one - SPEC 2.5 N22", () => {
  async function history(n: number) {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[doc-1].txt", "content-1");
    for (let v = 1; v < n; v++) expect((await put(env, m.token, it1.id, v, `content-${v + 1}`)).status).toBe(200);
    return { env, m, id: it1.id };
  }
  it("lists ItemVersions newest first, current included (A); 5 versions after 4 edits", async () => {
    const { env, m, id } = await history(5);
    const r = await env.req("GET", `/files/${id}/versions`, { token: m.token });
    expect(r.status).toBe(200);
    expect(r.body.items.map((v: any) => v.version)).toEqual([5, 4, 3, 2, 1]);
    for (const v of r.body.items) { ItemVersion.parse(v); expect(v.itemId).toBe(id); expect(v.savedBy).toBeTruthy(); }
    expect(r.body.items[1].sha256).toBe(sha("content-4"));
  });
  it("keeps only the last 10 after 12 versions (versions 3..12)", async () => {
    const { env, m, id } = await history(12);
    const r = await env.req("GET", `/files/${id}/versions`, { token: m.token });
    expect(r.body.items.map((v: any) => v.version)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    expect((await env.req("POST", `/files/${id}/versions/1/restore`, { token: m.token })).status).toBe(404);
  });
  it("restore: the old content comes back as a NEW version (current + 1); nothing is lost", async () => {
    const { env, m, id } = await history(4);
    const r = await env.req("POST", `/files/${id}/versions/2/restore`, { token: m.token });
    expect(r.status).toBe(200);
    expect(Item.parse(r.body)).toMatchObject({ id, version: 5, sha256: sha("content-2") });
    expect(await readText(env, m.token, id)).toBe("content-2");
    const v = await env.req("GET", `/files/${id}/versions`, { token: m.token });
    expect(v.body.items[0].version).toBe(5);
    expect(v.body.items.map((x: any) => x.version)).toContain(4);
  });
  it("restore of an unknown version is 404; another user's file is 404", async () => {
    const { env, m, id } = await history(2);
    expect((await env.req("POST", `/files/${id}/versions/9/restore`, { token: m.token })).status).toBe(404);
    const o = await member(env, "[member-2]");
    expect((await env.req("GET", `/files/${id}/versions`, { token: o.token })).status).toBe(404);
  });
});
