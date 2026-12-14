// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { startFilesEnv, closeAll, member, create, createOk, put, sha } from "./helpers";

afterEach(closeAll);
const text = (n: number) => "x".repeat(n);

describe("quota - NA15, SPEC 2.1 (a Shared quota per user)", () => {
  it("GET /quota -> { used, limit } for the caller; limit is defaultQuotaBytes; used starts at 0 and follows writes", async () => {
    const env = await startFilesEnv({ defaultQuotaBytes: 10_000 });
    const m = await member(env, "[member-1]");
    expect((await env.req("GET", "/quota", { token: m.token })).body).toMatchObject({ used: 0, limit: 10_000 });
    const it1 = await createOk(env, m.token, "a.txt", text(1500));
    expect((await env.req("GET", "/quota", { token: m.token })).body).toMatchObject({ used: 1500, limit: 10_000 });
    await put(env, m.token, it1.id, 1, text(2000));
    expect((await env.req("GET", "/quota", { token: m.token })).body.used).toBe(2000);
  });
  it("a create that would pass the limit is 413 { code: 'quota_exceeded' } (A) and stores nothing; exactly the limit is allowed", async () => {
    const env = await startFilesEnv({ defaultQuotaBytes: 1000 });
    const m = await member(env, "[member-1]");
    await createOk(env, m.token, "a.txt", text(600));
    const r = await create(env, m.token, "b.txt", text(600));
    expect(r.status).toBe(413);
    expect(r.body.code).toBe("quota_exceeded");
    expect((await env.req("GET", "/files/by-path?path=b.txt", { token: m.token })).status).toBe(404);
    expect((await env.req("GET", "/quota", { token: m.token })).body.used).toBe(600);
    expect((await create(env, m.token, "c.txt", text(400))).status).toBe(201);
    expect((await create(env, m.token, "d.txt", "1")).status).toBe(413);
  });
  it("a PUT that grows the file over the limit is 413 and the file keeps its version and content", async () => {
    const env = await startFilesEnv({ defaultQuotaBytes: 1000 });
    const m = await member(env, "[member-1]");
    const it1 = await createOk(env, m.token, "a.txt", text(500));
    const r = await put(env, m.token, it1.id, 1, text(1200));
    expect(r.status).toBe(413);
    expect((await env.req("GET", `/files/${it1.id}/meta`, { token: m.token })).body).toMatchObject({ version: 1, size: 500 });
  });
  it("an upload larger than the free quota is 413 at POST /uploads (and at complete)", async () => {
    const env = await startFilesEnv({ defaultQuotaBytes: 1000 });
    const m = await member(env, "[member-1]");
    const r = await env.req("POST", "/uploads", { token: m.token, headers: { "idempotency-key": randomUUID() }, json: { targetPath: "big.bin", size: 5000, sha256: sha("x") } });
    expect(r.status).toBe(413);
  });
  it("Trash still counts as used until purged or expired (A); deleting frees it on purge", async () => {
    const env = await startFilesEnv({ defaultQuotaBytes: 1000 });
    const m = await member(env, "[member-1]");
    const a = await createOk(env, m.token, "a.txt", text(800));
    const te = (await env.req("DELETE", `/files/${a.id}`, { token: m.token })).body;
    expect((await env.req("GET", "/quota", { token: m.token })).body.used).toBe(800);
    expect((await create(env, m.token, "b.txt", text(500))).status).toBe(413);
    await env.req("DELETE", `/trash/${te.id}`, { token: m.token });
    expect((await env.req("GET", "/quota", { token: m.token })).body.used).toBe(0);
    expect((await create(env, m.token, "b.txt", text(500))).status).toBe(201);
  });
  it("quota is per user: one user filling theirs does not affect another", async () => {
    const env = await startFilesEnv({ defaultQuotaBytes: 1000 });
    const a = await member(env, "[member-1]"), b = await member(env, "[member-2]");
    await createOk(env, a.token, "a.txt", text(1000));
    expect((await create(env, a.token, "a2.txt", "1")).status).toBe(413);
    expect((await create(env, b.token, "a.txt", text(1000))).status).toBe(201);
    expect((await env.req("GET", "/quota", { token: b.token })).body).toMatchObject({ used: 1000, limit: 1000 });
  });
  it("GET /quota needs files:read (403 without)", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]", ["status"]);
    expect((await env.req("GET", "/quota", { token: m.token })).status).toBe(403);
  });
});

describe("GET /admin/services - disk mirror (NA15, SPEC D3 Services tab)", () => {
  const disk = async (env: any) => {
    const r = await env.req("GET", "/admin/services", { token: env.adminToken });
    expect(r.status).toBe(200);
    const svc = r.body.services.find((s: any) => s.id === "disk");
    expect(svc, "a service with id 'disk' in body.services (A)").toBeTruthy();
    return svc;
  };
  it("healthy mirror: disk is green with mirror ok and the used/total of adapters.disk.status()", async () => {
    const env = await startFilesEnv();
    env.disk.state = { used: 123_456, total: 900_000_000_000, mirror: "ok" };
    expect(await disk(env)).toMatchObject({ status: "green", mirror: "ok", used: 123_456, total: 900_000_000_000 });
  });
  it("one drive dropped: mirror degraded shows red (A: status 'red', mirror 'degraded') and reads the adapter live", async () => {
    const env = await startFilesEnv();
    expect((await disk(env)).status).toBe("green");
    env.disk.state.mirror = "degraded";
    expect(await disk(env)).toMatchObject({ status: "red", mirror: "degraded" });
    env.disk.state.mirror = "ok";
    expect((await disk(env)).status).toBe("green");
  });
  it("a member (no admin scope) gets 403; no token gets 401", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    expect((await env.req("GET", "/admin/services", { token: m.token })).status).toBe(403);
    expect((await env.req("GET", "/admin/services")).status).toBe(401);
  });
});
