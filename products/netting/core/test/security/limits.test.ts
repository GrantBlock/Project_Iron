// SPDX-License-Identifier: AGPL-3.0-only
// NT15: body cap (413), brute-force limits and a bounded failure map, last-admin guard (ISSUES 8).
import { afterEach, describe, expect, it } from "vitest";
import { closeAll, pair, start } from "./helpers";

afterEach(closeAll);

describe("NT15 body cap (A: 1 MB JSON)", () => {
  it("JSON over 1 MB on a normal route is 413 {code,message} (A: code \"too_large\")", async () => {
    const s = await start();
    const r = await s.call("POST", "/users", { token: s.adminToken, raw: JSON.stringify({ name: "a".repeat(1_100_000), role: "member" }) });
    expect(r.status).toBe(413);
    expect(typeof r.body.code).toBe("string");
    expect(Object.keys(r.body).sort()).toEqual(["code", "message"]);
  });
  it("413 on the unauthenticated pairing route too (cap applies before auth)", async () => {
    const s = await start();
    const r = await s.call("POST", "/devices/pair", { raw: JSON.stringify({ code: "x".repeat(1_100_000) }) });
    expect(r.status).toBe(413);
  });
  it("a normal body just under the cap is not 413", async () => {
    const s = await start();
    const r = await s.call("POST", "/users", { token: s.adminToken, raw: JSON.stringify({ name: "ok", role: "member", pad: "a".repeat(100_000) }) });
    expect(r.status).not.toBe(413);
  });
});

describe("NT15 brute force on pairing (SPEC 6; NT03 429 (A))", () => {
  const wrong = (s: Awaited<ReturnType<typeof start>>, ip: string) =>
    s.call("POST", "/devices/pair", { ip, body: { code: "WRONG123", name: "[pc-1]", kind: "pc", os: "linux" } });

  it("5 wrong codes from one address -> the 6th is 429 {code,message}; other addresses are unaffected", async () => {
    const s = await start();
    for (let i = 0; i < 5; i++) expect((await wrong(s, "10.9.9.9")).status).toBe(401);
    const r = await wrong(s, "10.9.9.9");
    expect(r.status).toBe(429);
    expect(typeof r.body.code).toBe("string");
    expect((await wrong(s, "10.9.9.10")).status).toBe(401);
  });
  it("a valid code from a blocked address is still refused (the block is not bypassed by a right guess)", async () => {
    const s = await start();
    const c = await s.call("POST", "/pairing-codes", { token: s.adminToken, body: { kind: "pc", userId: s.adminUserId } });
    for (let i = 0; i < 5; i++) await wrong(s, "10.9.9.9");
    const r = await s.call("POST", "/devices/pair", { ip: "10.9.9.9", body: { code: c.body.code, name: "[pc-1]", kind: "pc", os: "linux" } });
    expect(r.status).toBe(429);
  });
  it("a valid code with the wrong kind counts as a failure (ISSUES 8): 5 of them block the address", async () => {
    const s = await start();
    for (let i = 0; i < 5; i++) {
      const c = await s.call("POST", "/pairing-codes", { token: s.adminToken, body: { kind: "pc", userId: s.adminUserId } });
      const r = await s.call("POST", "/devices/pair", { ip: "10.8.8.8", body: { code: c.body.code, name: "[pc-1]", kind: "phone", os: "ios" } });
      expect([400, 401]).toContain(r.status);
    }
    expect((await wrong(s, "10.8.8.8")).status).toBe(429);
  });
  it("the failure map is bounded: after 10,500 distinct addresses fail once, core reports at most 10,000 tracked addresses (A: core.stats().bruteForceEntries)", async () => {
    const s = await start();
    for (let i = 0; i < 10_500; i++) await wrong(s, `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`);
    const n = (s.core as any).stats().bruteForceEntries as number;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(10_000);
    // still serving, and a fresh offender is still limited after eviction
    for (let i = 0; i < 5; i++) await wrong(s, "172.16.0.1");
    expect((await wrong(s, "172.16.0.1")).status).toBe(429);
  }, 120_000);
  it("brute-force state is not keyed by X-Forwarded-For: a spoofed header does not dodge the limit (A: trustProxy off)", async () => {
    const s = await start();
    for (let i = 0; i < 5; i++) await s.call("POST", "/devices/pair", { ip: "10.7.7.7", headers: { "x-forwarded-for": `1.1.1.${i}` }, body: { code: "WRONG123", name: "[pc-1]", kind: "pc", os: "linux" } });
    const r = await s.call("POST", "/devices/pair", { ip: "10.7.7.7", headers: { "x-forwarded-for": "9.9.9.9" }, body: { code: "WRONG123", name: "[pc-1]", kind: "pc", os: "linux" } });
    expect(r.status).toBe(429);
  });
});

describe("NT15 last admin (ISSUES 8)", () => {
  it("demoting the only admin is 409", async () => {
    const s = await start();
    const r = await s.call("PATCH", `/users/${s.adminUserId}`, { token: s.adminToken, body: { role: "member" } });
    expect(r.status).toBe(409);
    expect(typeof r.body.code).toBe("string");
    expect((await s.call("GET", "/me", { token: s.adminToken })).body.user.role).toBe("admin");
  });
  it("deleting the only admin is 409 (A: DELETE /users/{id}; 404/405 is accepted until that route exists)", async () => {
    const s = await start();
    const r = await s.call("DELETE", `/users/${s.adminUserId}`, { token: s.adminToken });
    expect([409, 404, 405]).toContain(r.status);
    expect((await s.call("GET", "/me", { token: s.adminToken })).status).toBe(200);
  });
  it("with a second admin the first can be demoted; then the second (now last) cannot", async () => {
    const s = await start();
    const u2 = (await s.call("POST", "/users", { token: s.adminToken, body: { name: "[member-1]", role: "admin" } })).body.id;
    const t2 = (await pair(s, u2)).token;
    // member-1's pc device has no admin scope; grant it so the second admin can act
    const dev = (await s.call("GET", "/devices", { token: s.adminToken })).body.items.find((d: any) => d.userId === u2);
    await s.call("PATCH", `/devices/${dev.id}`, { token: s.adminToken, body: { scopes: ["status", "admin"] } });
    expect((await s.call("PATCH", `/users/${s.adminUserId}`, { token: t2, body: { role: "member" } })).status).toBe(200);
    expect((await s.call("PATCH", `/users/${u2}`, { token: t2, body: { role: "member" } })).status).toBe(409);
  });
  it("a no-op PATCH that keeps the last admin an admin is fine", async () => {
    const s = await start();
    expect((await s.call("PATCH", `/users/${s.adminUserId}`, { token: s.adminToken, body: { role: "admin" } })).status).toBe(200);
  });
});

describe("NT15 HEAD /health needs no token (ISSUES 8)", () => {
  it("HEAD /api/v1/health is 200 without Authorization", async () => {
    const s = await start();
    const res = await s.core.app.inject({ method: "HEAD", url: "/api/v1/health", headers: { host: "127.0.0.1" } });
    expect(res.statusCode).toBe(200);
  });
});
