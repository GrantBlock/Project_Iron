// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startEnv, closeAll, addUser, pairDevice } from "./helpers";

afterEach(closeAll);

describe("bootstrap (test hook only)", () => {
  it("GET /__netting/bootstrap returns an admin token with testHook + bootstrapAdmin", async () => {
    const env = await startEnv();
    expect(typeof env.adminToken).toBe("string");
    expect(env.adminToken.length).toBeGreaterThanOrEqual(32);
    const me = await env.call("GET", "/me", { token: env.adminToken });
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe("admin");
    expect(me.body.user.id).toBe(env.adminUserId);
  });
  it("is 404 without testHook, even with bootstrapAdmin", async () => {
    const env = await startEnv({ testHook: false, bootstrapAdmin: true });
    expect((await env.call("GET", "/__netting/bootstrap")).status).toBe(404);
  });
  it("is 404 with testHook but no bootstrapAdmin; no tokens exist so every call is 401", async () => {
    const env = await startEnv({ bootstrapAdmin: false });
    expect((await env.call("GET", "/__netting/bootstrap")).status).toBe(404);
    expect((await env.call("GET", "/me")).status).toBe(401);
  });
});

describe("auth basics", () => {
  it("no token, malformed header and unknown token give 401 {code,message}", async () => {
    const env = await startEnv();
    for (const token of [null, "not-a-real-token"]) {
      const r = await env.call("GET", "/me", { token });
      expect(r.status).toBe(401);
      expect(typeof r.body.code).toBe("string");
      expect(typeof r.body.message).toBe("string");
    }
    const res = await env.core.app.inject({ method: "GET", url: "/api/v1/me", headers: { authorization: "Basic abc" } });
    expect(res.statusCode).toBe(401);
  });
  it("GET /health stays public", async () => {
    const env = await startEnv();
    expect((await env.call("GET", "/health")).status).toBe(200);
  });
  it("every other /api/v1 path needs a token (401 before 404)", async () => {
    const env = await startEnv();
    expect((await env.call("GET", "/files")).status).toBe(401);
    expect((await env.call("GET", "/no-such-path")).status).toBe(401);
  });
});

describe("users and roles", () => {
  it("admin creates a member; GET /users lists both without secrets", async () => {
    const env = await startEnv();
    const r = await env.call("POST", "/users", { token: env.adminToken, body: { name: "[member-1]", role: "member" } });
    expect([200, 201]).toContain(r.status);
    expect(r.body).toMatchObject({ name: "[member-1]", role: "member" });
    expect(typeof r.body.id).toBe("string");
    const list = await env.call("GET", "/users", { token: env.adminToken });
    expect(list.status).toBe(200);
    expect(list.body.nextCursor === null || typeof list.body.nextCursor === "string").toBe(true);
    const names = list.body.items.map((u: any) => u.name);
    expect(names).toContain("[member-1]");
    expect(list.body.items.length).toBe(2);
    expect(list.text).not.toMatch(/hash/i);
  });
  it("rejects bad bodies with 400 and duplicate names with 409 (A)", async () => {
    const env = await startEnv();
    for (const body of [{}, { name: "x" }, { name: "x", role: "root" }, { name: "", role: "member" }]) {
      const r = await env.call("POST", "/users", { token: env.adminToken, body });
      expect(r.status).toBe(400);
      expect(typeof r.body.code).toBe("string");
    }
    await addUser(env, "[dup]");
    const dup = await env.call("POST", "/users", { token: env.adminToken, body: { name: "[dup]", role: "member" } });
    expect(dup.status).toBe(409);
  });
  it("PATCH /users/{id} changes role and name; 404 for unknown id; 400 for bad role", async () => {
    const env = await startEnv();
    const id = await addUser(env, "[member-1]");
    const p = await env.call("PATCH", `/users/${id}`, { token: env.adminToken, body: { role: "admin", name: "[renamed]" } });
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ id, role: "admin", name: "[renamed]" });
    expect((await env.call("PATCH", `/users/${id}`, { token: env.adminToken, body: { role: "boss" } })).status).toBe(400);
    expect((await env.call("PATCH", `/users/nope`, { token: env.adminToken, body: { name: "x" } })).status).toBe(404);
  });
  it("a member gets 403 {code,message} on every admin call", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid);
    expect(dev.scopes).not.toContain("admin");
    const other = await addUser(env, "[member-2]");
    const calls: [string, string, unknown?][] = [
      ["GET", "/users"], ["POST", "/users", { name: "[x]", role: "member" }], ["PATCH", `/users/${other}`, { role: "admin" }],
      ["POST", "/pairing-codes", { kind: "pc", userId: uid }],
    ];
    for (const [m, p, b] of calls) {
      const r = await env.call(m, p, { token: dev.token, body: b });
      expect(r.status, `${m} ${p}`).toBe(403);
      expect(typeof r.body.code).toBe("string");
      expect(typeof r.body.message).toBe("string");
      expect(r.text).not.toContain(dev.token);
    }
  });
  it("a member cannot reach admin by claiming the role in a body", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid);
    const r = await env.call("PATCH", `/users/${uid}`, { token: dev.token, body: { role: "admin" } });
    expect(r.status).toBe(403);
    const me = await env.call("GET", "/me", { token: dev.token });
    expect(me.body.user.role).toBe("member");
  });
});
