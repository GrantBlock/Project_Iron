// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startEnv, closeAll, addUser, newCode, pairDevice, MIN, fakeClock } from "./helpers";

afterEach(closeAll);

const body = (code: string, extra: Record<string, unknown> = {}) => ({ code, name: "[pc-1]", kind: "pc", os: "linux", ...extra });

describe("POST /pairing-codes", () => {
  it("admin gets a code and an expiry 10 min ahead (fake clock)", async () => {
    const clock = fakeClock();
    const env = await startEnv({ clock });
    const uid = await addUser(env, "[member-1]");
    const r = await env.call("POST", "/pairing-codes", { token: env.adminToken, body: { kind: "pc", userId: uid } });
    expect([200, 201]).toContain(r.status);
    expect(typeof r.body.code).toBe("string");
    expect(r.body.code.length).toBeGreaterThanOrEqual(6);
    expect(Date.parse(r.body.expiresAt)).toBe(clock.now() + 10 * MIN);
  });
  it("400 for a bad kind, 404 for an unknown user, 401 without a token", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    expect((await env.call("POST", "/pairing-codes", { token: env.adminToken, body: { kind: "toaster", userId: uid } })).status).toBe(400);
    expect((await env.call("POST", "/pairing-codes", { token: env.adminToken, body: { kind: "pc", userId: "nope" } })).status).toBe(404);
    expect((await env.call("POST", "/pairing-codes", { body: { kind: "pc", userId: uid } })).status).toBe(401);
  });
  it("two codes differ", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    expect(await newCode(env, uid)).not.toBe(await newCode(env, uid));
  });
});

describe("POST /devices/pair", () => {
  it("needs no token; returns { deviceId, token, scopes } and the device appears in GET /devices", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const code = await newCode(env, uid, "pc");
    const r = await env.call("POST", "/devices/pair", { body: body(code) });
    expect([200, 201]).toContain(r.status);
    expect(typeof r.body.deviceId).toBe("string");
    expect(typeof r.body.token).toBe("string");
    expect(r.body.token.length).toBeGreaterThanOrEqual(32);
    expect(Array.isArray(r.body.scopes)).toBe(true);
    const list = await env.call("GET", "/devices", { token: r.body.token });
    const d = list.body.items.find((x: any) => x.id === r.body.deviceId);
    expect(d).toMatchObject({ userId: uid, name: "[pc-1]", kind: "pc", os: "linux" });
    expect(d.revokedAt).toBeUndefined();
  });
  it("is single use: the second try with the same code is 401", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const code = await newCode(env, uid);
    expect([200, 201]).toContain((await env.call("POST", "/devices/pair", { body: body(code) })).status);
    const again = await env.call("POST", "/devices/pair", { body: body(code, { name: "[pc-2]" }) });
    expect(again.status).toBe(401);
    expect(typeof again.body.code).toBe("string");
    expect(typeof again.body.message).toBe("string");
  });
  it("expires after 10 min (fake clock): ok at 10:00, 401 after", async () => {
    const clock = fakeClock();
    const env = await startEnv({ clock });
    const uid = await addUser(env, "[member-1]");
    const live = await newCode(env, uid);
    const stale = await newCode(env, uid);
    clock.advance(10 * MIN);
    expect([200, 201]).toContain((await env.call("POST", "/devices/pair", { body: body(live) })).status);
    clock.advance(1);
    expect((await env.call("POST", "/devices/pair", { body: body(stale) })).status).toBe(401);
  });
  it("expired, used and unknown codes are indistinguishable (same status and code) (A)", async () => {
    const clock = fakeClock();
    const env = await startEnv({ clock });
    const uid = await addUser(env, "[member-1]");
    const used = await newCode(env, uid);
    await env.call("POST", "/devices/pair", { body: body(used) });
    const expired = await newCode(env, uid);
    clock.advance(11 * MIN);
    const rs = await Promise.all(["ZZZZZZZZ", used, expired].map((c, i) => env.call("POST", "/devices/pair", { body: body(c), ip: `10.0.1.${i + 1}` })));
    expect(new Set(rs.map((r) => r.status))).toEqual(new Set([401]));
    expect(new Set(rs.map((r) => r.body.code)).size).toBe(1);
  });
  it("wrong code is 401; bad bodies are 400 and do not consume the code", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const code = await newCode(env, uid);
    expect((await env.call("POST", "/devices/pair", { body: body("WRONG-CODE") })).status).toBe(401);
    for (const bad of [{ code }, body(code, { os: "plan9" }), body(code, { kind: "fridge" }), body(code, { name: "" }), {}]) {
      const r = await env.call("POST", "/devices/pair", { body: bad });
      expect(r.status).toBe(400);
      expect(typeof r.body.code).toBe("string");
    }
    expect([200, 201]).toContain((await env.call("POST", "/devices/pair", { body: body(code) })).status);
  });
  it("kind must match the code's kind (A): 400", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const code = await newCode(env, uid, "phone");
    expect((await env.call("POST", "/devices/pair", { body: body(code, { kind: "pc" }) })).status).toBe(400);
  });
  it("brute force: after 5 wrong codes from one address, the next try is 429 or waits >= 1 s (real timers) (A)", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const code = await newCode(env, uid);
    for (let i = 0; i < 5; i++) {
      expect((await env.call("POST", "/devices/pair", { body: body(`BAD-${i}`), ip: "10.9.9.9" })).status).toBe(401);
    }
    const t0 = Date.now();
    const r = await env.call("POST", "/devices/pair", { body: body("BAD-6"), ip: "10.9.9.9" });
    const waited = Date.now() - t0;
    expect(r.status === 429 || (r.status === 401 && waited >= 900)).toBe(true);
    if (r.status === 429) expect(typeof r.body.code).toBe("string");
    // another address is unaffected, and the real code still works there
    const ok = await env.call("POST", "/devices/pair", { body: body(code), ip: "10.8.8.8" });
    expect([200, 201]).toContain(ok.status);
  }, 15_000);
  it("token differs per device; the same user can pair two devices", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const a = await pairDevice(env, uid, { name: "[pc-1]" });
    const b = await pairDevice(env, uid, { name: "[pc-2]" });
    expect(a.token).not.toBe(b.token);
    expect(a.deviceId).not.toBe(b.deviceId);
  });
});
