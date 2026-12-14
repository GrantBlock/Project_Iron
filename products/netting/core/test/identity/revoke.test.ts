// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startEnv, closeAll, addUser, pairDevice, fakeHeadscale } from "./helpers";

afterEach(closeAll);

const ok = (s: number) => s === 200 || s === 204;

describe("DELETE /devices/{id} (revoke) - NA5", () => {
  it("the revoked token gets 401 on every call at once (<= 5 s) and Headscale expireNode is called with the node id", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid, { headscaleNodeId: "node-42" });
    const other = await pairDevice(env, uid, { name: "[pc-2]", headscaleNodeId: "node-43" });
    expect((await env.call("GET", "/me", { token: dev.token })).status).toBe(200);

    const t0 = Date.now();
    const del = await env.call("DELETE", `/devices/${dev.deviceId}`, { token: env.adminToken });
    expect(ok(del.status)).toBe(true);
    expect(env.hs.expired).toEqual(["node-42"]);

    const calls: [string, string, unknown?][] = [
      ["GET", "/me"], ["GET", "/devices"], ["PATCH", `/devices/${dev.deviceId}`, { name: "x" }], ["GET", "/files"], ["GET", "/events"],
      ["POST", "/users", { name: "x", role: "member" }], ["DELETE", `/devices/${other.deviceId}`],
    ];
    for (const [m, p, b] of calls) {
      const r = await env.call(m, p, { token: dev.token, body: b });
      expect(r.status, `${m} ${p}`).toBe(401);
      expect(typeof r.body.code).toBe("string");
      expect(r.text).not.toContain(dev.token);
    }
    expect(Date.now() - t0).toBeLessThan(5000);
    // the other device is untouched and was not expired
    expect((await env.call("GET", "/me", { token: other.token })).status).toBe(200);
    expect(env.hs.expired).toEqual(["node-42"]);
  });
  it("a revoked device stays listed with revokedAt (ISO) for the admin; pairing again needs a new code", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid);
    await env.call("DELETE", `/devices/${dev.deviceId}`, { token: env.adminToken });
    const d = (await env.call("GET", "/devices", { token: env.adminToken })).body.items.find((x: any) => x.id === dev.deviceId);
    expect(new Date(d.revokedAt).toISOString()).toBe(d.revokedAt);
    expect((await env.call("GET", "/me", { token: dev.token })).status).toBe(401);
  });
  it("only an admin can revoke: a member gets 403 and the token still works; unknown id is 404", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const a = await pairDevice(env, uid);
    const b = await pairDevice(env, uid, { name: "[pc-2]" });
    expect((await env.call("DELETE", `/devices/${b.deviceId}`, { token: a.token })).status).toBe(403);
    expect((await env.call("GET", "/me", { token: b.token })).status).toBe(200);
    expect(env.hs.expired).toEqual([]);
    expect((await env.call("DELETE", `/devices/nope`, { token: env.adminToken })).status).toBe(404);
  });
  it("revoking twice: the second is 404 and expireNode is not called again (A)", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid, { headscaleNodeId: "node-9" });
    expect(ok((await env.call("DELETE", `/devices/${dev.deviceId}`, { token: env.adminToken })).status)).toBe(true);
    expect((await env.call("DELETE", `/devices/${dev.deviceId}`, { token: env.adminToken })).status).toBe(404);
    expect(env.hs.expired).toEqual(["node-9"]);
  });
  it("if Headscale fails, the token is still revoked and the call succeeds (A)", async () => {
    const hs = fakeHeadscale();
    hs.failWith = new Error("headscale down");
    const env = await startEnv({ hs });
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid, { headscaleNodeId: "node-5" });
    const del = await env.call("DELETE", `/devices/${dev.deviceId}`, { token: env.adminToken });
    expect(ok(del.status)).toBe(true);
    expect(hs.expired).toEqual(["node-5"]);
    expect((await env.call("GET", "/me", { token: dev.token })).status).toBe(401);
  });
  it("revocation survives a restart", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid);
    await env.call("DELETE", `/devices/${dev.deviceId}`, { token: env.adminToken });
    await env.core.close();
    const env2 = await startEnv({ dataDir: env.dataDir, hs: env.hs, clock: env.clock, bootstrapAdmin: false });
    expect((await env2.call("GET", "/me", { token: dev.token })).status).toBe(401);
  });
  it("the admin can revoke their own bootstrap device; its token then gets 401", async () => {
    const env = await startEnv();
    const me = await env.call("GET", "/me", { token: env.adminToken });
    expect(ok((await env.call("DELETE", `/devices/${me.body.device.id}`, { token: env.adminToken })).status)).toBe(true);
    expect((await env.call("GET", "/me", { token: env.adminToken })).status).toBe(401);
  });
});
