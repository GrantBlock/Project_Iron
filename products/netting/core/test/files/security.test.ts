// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { startFilesEnv, closeAll, member, create, createOk, put, sharedHas, listShared } from "./helpers";

afterEach(closeAll);
const BAD = ["../x.txt", "a/../../x.txt", "a/../b.txt", "..", "/etc/passwd", "\\windows\\x", "C:\\x.txt", "a\u0000b.txt", "a\u0000", "a//b.txt"];

describe("path safety: nothing escapes <dataDir>/shared/<userId>/ - SPEC 6", () => {
  it("POST /files with ..  / absolute / backslash / drive / NUL / empty segment -> 400 { code } and nothing written", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    for (const p of BAD) {
      const r = await create(env, m.token, p, "evil-marker-9");
      expect(r.status, JSON.stringify(p)).toBe(400);
      expect(typeof r.body.code).toBe("string");
    }
    expect(sharedHas(env.dataDir, m.userId, "evil-marker-9")).toBe(false);
    expect(listShared(env.dataDir, m.userId)).toEqual([]);
    expect(readdirSync(env.dataDir).filter((n) => n.startsWith("x"))).toEqual([]);
    expect(readdirSync(join(env.dataDir, "shared"))).not.toContain("x.txt");
  });
  it("GET /files/by-path, GET /files?path=, move and copy targets reject the same paths with 400", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "ok.txt");
    for (const p of BAD) {
      expect((await env.req("GET", `/files/by-path?path=${encodeURIComponent(p)}`, { token: m.token })).status, "by-path " + JSON.stringify(p)).toBe(400);
      expect((await env.req("GET", `/files?path=${encodeURIComponent(p)}`, { token: m.token })).status, "list " + JSON.stringify(p)).toBe(400);
      expect((await env.req("POST", `/files/${it1.id}/move`, { token: m.token, json: { path: p } })).status, "move " + JSON.stringify(p)).toBe(400);
      expect((await env.req("POST", `/files/${it1.id}/copy`, { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { path: p } })).status, "copy " + JSON.stringify(p)).toBe(400);
    }
    expect((await env.req("GET", `/files/${it1.id}/meta`, { token: m.token })).body.path).toBe("ok.txt");
  });
  it("encoded traversal in the URL (%2e%2e) is rejected, not resolved", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const r = await env.req("GET", "/files/by-path?path=%2e%2e%2f%2e%2e%2fnetting.db", { token: m.token });
    expect(r.status).toBe(400);
  });
  it("a user whose id is used as a directory never reaches another user's directory (names with dots are just names)", async () => {
    const env = await startFilesEnv();
    const a = await member(env, "[member-1]"), b = await member(env, "[member-2]");
    await createOk(env, a.token, "..hidden", "dots-marker-3");
    expect(sharedHas(env.dataDir, a.userId, "dots-marker-3")).toBe(true);
    expect(sharedHas(env.dataDir, b.userId, "dots-marker-3")).toBe(false);
  });
});

describe("users cannot see each other's files (404, not 403) - SPEC 2.1", () => {
  it("every call on another user's item or upload is 404; lists, search and Trash are per user; the same path is free for each; admin too (A)", async () => {
    const env = await startFilesEnv();
    const a = await member(env, "[member-1]"), b = await member(env, "[member-2]");
    const it1 = await createOk(env, a.token, "private/[doc-1].txt", "secret-marker-5");
    for (const [m, p, o] of [
      ["GET", `/files/${it1.id}`], ["GET", `/files/${it1.id}/meta`], ["GET", `/files/${it1.id}/versions`],
      ["PUT", `/files/${it1.id}`, { headers: { "if-match": "1" }, data: "hack" }],
      ["POST", `/files/${it1.id}/move`, { json: { path: "mine.txt" } }],
      ["POST", `/files/${it1.id}/copy`, { headers: { "idempotency-key": randomUUID() }, json: { path: "mine.txt" } }],
      ["POST", `/files/${it1.id}/export`, { json: { target: "pdf", purpose: "hoard" } }],
      ["DELETE", `/files/${it1.id}`],
    ] as Array<[string, string, any?]>) {
      for (const token of [b.token, env.adminToken]) {
        const r = await env.req(m, p, { token, ...(o ?? {}) });
        expect(r.status, `${m} ${p}`).toBe(404);
      }
    }
    expect((await env.req("GET", "/files/by-path?path=private%2F%5Bdoc-1%5D.txt", { token: b.token })).status).toBe(404);
    expect((await env.req("GET", "/files?q=doc", { token: b.token })).body.items).toEqual([]);
    expect((await create(env, b.token, "private/[doc-1].txt", "b's own")).status).toBe(201);
    // a's item is intact
    expect((await env.req("GET", `/files/${it1.id}`, { token: a.token })).raw.toString()).toBe("secret-marker-5");
    // trash per user
    const te = (await env.req("DELETE", `/files/${it1.id}`, { token: a.token })).body;
    expect((await env.req("GET", "/trash", { token: b.token })).body.items).toEqual([]);
    expect((await env.req("POST", `/trash/${te.id}/restore`, { token: b.token })).status).toBe(404);
    expect((await env.req("DELETE", `/trash/${te.id}`, { token: b.token })).status).toBe(404);
    expect(sharedHas(env.dataDir, b.userId, "secret-marker-5")).toBe(false);
  });
  it("401 without a token on every files call", async () => {
    const env = await startFilesEnv();
    for (const [m, p] of [["GET", "/files"], ["POST", "/files"], ["GET", "/quota"], ["GET", "/trash"], ["POST", "/uploads"]]) {
      expect((await env.req(m, p)).status, `${m} ${p}`).toBe(401);
    }
  });
});

describe("scopes: files:read and files:write are enforced", () => {
  it("read-only token (status + files:read): reads and export OK, every write and Trash/versions call is 403", async () => {
    const env = await startFilesEnv();
    const w = await member(env, "[member-1]");
    const it1 = await createOk(env, w.token, "a.txt", "ro");
    const { pairDevice } = await import("./helpers");
    const ro = await pairDevice(env, w.userId, { name: "[pc-ro]" });
    expect((await env.call("PATCH", `/devices/${ro.deviceId}`, { token: env.adminToken, body: { scopes: ["status", "files:read"] } })).status).toBe(200);
    const t = ro.token;
    for (const p of [`/files/${it1.id}`, `/files/${it1.id}/meta`, "/files/by-path?path=a.txt", "/files", "/quota"]) expect((await env.req("GET", p, { token: t })).status, p).toBe(200);
    expect((await env.req("POST", `/files/${it1.id}/export`, { token: t, json: { target: "pdf", purpose: "hoard" } })).status).not.toBe(403);
    for (const [m, p, o] of [
      ["POST", "/files", { headers: { "idempotency-key": randomUUID() }, json: { path: "n.txt", kind: "file", body: "x" } }],
      ["PUT", `/files/${it1.id}`, { headers: { "if-match": "1" }, data: "x" }],
      ["POST", `/files/${it1.id}/move`, { json: { path: "m.txt" } }],
      ["POST", `/files/${it1.id}/copy`, { headers: { "idempotency-key": randomUUID() }, json: { path: "m.txt" } }],
      ["DELETE", `/files/${it1.id}`], ["GET", "/trash"], ["GET", `/files/${it1.id}/versions`],
      ["POST", `/files/${it1.id}/versions/1/restore`], ["POST", "/uploads", { headers: { "idempotency-key": randomUUID() }, json: { targetPath: "u.bin", size: 1, sha256: "0".repeat(64) } }],
    ] as Array<[string, string, any?]>) expect((await env.req(m, p, { token: t, ...(o ?? {}) })).status, `${m} ${p}`).toBe(403);
    expect((await env.req("GET", `/files/${it1.id}/meta`, { token: w.token })).body.version).toBe(1);
  });
  it("write-only token (status + files:write): writes OK, reads and quota are 403", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]", ["status", "files:write"]);
    const c = await create(env, m.token, "a.txt", "wo");
    expect(c.status).toBe(201);
    expect((await put(env, m.token, c.body.id, 1, "wo2")).status).toBe(200);
    for (const p of [`/files/${c.body.id}`, `/files/${c.body.id}/meta`, "/files/by-path?path=a.txt", "/files", "/quota"]) expect((await env.req("GET", p, { token: m.token })).status, p).toBe(403);
  });
  it("a token with only status gets 403 on files; scope changes apply at once", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    expect((await env.req("GET", "/files", { token: m.token })).status).toBe(200);
    await env.call("PATCH", `/devices/${m.deviceId}`, { token: env.adminToken, body: { scopes: ["status"] } });
    expect((await env.req("GET", "/files", { token: m.token })).status).toBe(403);
  });
});

describe("export stub: POST /files/{id}/export - SPEC 2.5 (renderers stay stubs until J-F3)", () => {
  it("returns 501 or a body { status: 'stub' } (A); unknown id 404; bad body 400", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "[part-1].jolt", "{}");
    const r = await env.req("POST", `/files/${it1.id}/export`, { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { target: "pdf", purpose: "hoard" } });
    expect(r.status === 501 || (r.status < 300 && r.body?.status === "stub")).toBe(true);
    expect(typeof r.body).toBe("object");
    expect((await env.req("POST", "/files/nope/export", { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { target: "pdf", purpose: "hoard" } })).status).toBe(404);
    expect((await env.req("POST", `/files/${it1.id}/export`, { token: m.token, headers: { "idempotency-key": randomUUID() }, json: {} })).status).toBe(400);
  });
});
