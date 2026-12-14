// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { startEnv, closeAll, addUser, newCode, pairDevice, dataDirBytes } from "./helpers";

afterEach(closeAll);

describe("default scopes by kind (A)", () => {
  it("every kind gets status and never admin; pc gets clips, remote and ports; phone gets no ports; browser gets no clips", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const pc = await pairDevice(env, uid, { kind: "pc" });
    const phone = await pairDevice(env, uid, { kind: "phone", os: "ios", name: "[phone-1]" });
    const browser = await pairDevice(env, uid, { kind: "browser", name: "[browser-1]" });
    for (const d of [pc, phone, browser]) { expect(d.scopes).toContain("status"); expect(d.scopes).not.toContain("admin"); }
    expect(pc.scopes).toEqual(expect.arrayContaining(["clips", "remote", "ports", "files:read", "files:write", "sessions"]));
    expect(phone.scopes).not.toContain("ports");
    expect(browser.scopes).not.toContain("clips");
  });
  it("the bootstrap admin token has every scope including admin", async () => {
    const env = await startEnv();
    const me = await env.call("GET", "/me", { token: env.adminToken });
    expect(me.body.device.scopes).toEqual(expect.arrayContaining(["status", "admin", "files:read", "files:write"]));
  });
});

describe("GET /me and GET /devices", () => {
  it("GET /me returns the user and device of the token, no secrets", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid, { name: "[pc-7]" });
    const r = await env.call("GET", "/me", { token: dev.token });
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ id: uid, name: "[member-1]", role: "member" });
    expect(r.body.device).toMatchObject({ id: dev.deviceId, name: "[pc-7]", kind: "pc", userId: uid });
    expect(r.body.device.scopes).toEqual(dev.scopes);
    expect(r.text).not.toContain(dev.token);
    expect(r.text).not.toMatch(/hash/i);
  });
  it("GET /devices: admin sees all, member only own; Page shape; no tokens or hashes (A)", async () => {
    const env = await startEnv();
    const u1 = await addUser(env, "[member-1]");
    const u2 = await addUser(env, "[member-2]");
    const d1 = await pairDevice(env, u1, { name: "[pc-1]" });
    const d2 = await pairDevice(env, u2, { name: "[pc-2]" });
    const all = await env.call("GET", "/devices", { token: env.adminToken });
    expect(all.status).toBe(200);
    expect(all.body.nextCursor === null || typeof all.body.nextCursor === "string").toBe(true);
    const ids = all.body.items.map((x: any) => x.id);
    expect(ids).toEqual(expect.arrayContaining([d1.deviceId, d2.deviceId]));
    const own = await env.call("GET", "/devices", { token: d1.token });
    expect(own.body.items.map((x: any) => x.id)).toEqual([d1.deviceId]);
    for (const r of [all, own]) {
      expect(r.text).not.toContain(d1.token);
      expect(r.text).not.toContain(d2.token);
      expect(r.text).not.toMatch(/token_?hash/i);
    }
  });
  it("device JSON has the SPEC 4 fields (pairedAt ISO, headscaleNodeId, scopes, tags, capabilities)", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid, { headscaleNodeId: "node-17" });
    const d = (await env.call("GET", "/devices", { token: dev.token })).body.items[0];
    expect(d.headscaleNodeId).toBe("node-17");
    expect(new Date(d.pairedAt).toISOString()).toBe(d.pairedAt);
    expect(Array.isArray(d.scopes)).toBe(true);
    expect(Array.isArray(d.tags)).toBe(true);
    expect(Array.isArray(d.capabilities)).toBe(true);
  });
});

describe("scope enforcement", () => {
  it("PATCH /devices/{id} (admin) narrows scopes at once; a call needing a missing scope is 403, not 401", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid);
    expect((await env.call("GET", "/me", { token: dev.token })).status).toBe(200);
    const p = await env.call("PATCH", `/devices/${dev.deviceId}`, { token: env.adminToken, body: { scopes: ["files:read"] } });
    expect(p.status).toBe(200);
    expect(p.body.scopes).toEqual(["files:read"]);
    for (const [m, path] of [["GET", "/me"], ["GET", "/devices"]] as const) {
      const r = await env.call(m, path, { token: dev.token });
      expect(r.status, path).toBe(403);
      expect(typeof r.body.code).toBe("string");
      expect(typeof r.body.message).toBe("string");
      expect(r.text).not.toContain(dev.token);
    }
  });
  it("PATCH /devices/{id}: rename ok, bad scope 400, member 403, unknown id 404", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid);
    const ok = await env.call("PATCH", `/devices/${dev.deviceId}`, { token: env.adminToken, body: { name: "[pc-renamed]" } });
    expect(ok.status).toBe(200);
    expect(ok.body.name).toBe("[pc-renamed]");
    expect((await env.call("PATCH", `/devices/${dev.deviceId}`, { token: env.adminToken, body: { scopes: ["root"] } })).status).toBe(400);
    expect((await env.call("PATCH", `/devices/${dev.deviceId}`, { token: dev.token, body: { scopes: ["admin"] } })).status).toBe(403);
    expect((await env.call("PATCH", `/devices/nope`, { token: env.adminToken, body: { name: "x" } })).status).toBe(404);
  });
});

describe("secrets are stored as hashes only", () => {
  it("tokens and pairing codes never appear in the database files; hash columns exist and differ from the plaintext", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const code = await newCode(env, uid);
    const r = await env.call("POST", "/devices/pair", { body: { code, name: "[pc-1]", kind: "pc", os: "linux" } });
    const token: string = r.body.token;
    const unused = await newCode(env, uid);
    const bytes = () => dataDirBytes(env.dataDir);
    for (const secret of [token, code, unused, env.adminToken]) {
      expect(bytes()).not.toContain(secret);
    }
    await env.core.close();
    for (const secret of [token, code, unused, env.adminToken]) {
      expect(bytes()).not.toContain(secret);
    }
    const db = new DatabaseSync(join(env.dataDir, "netting.db"), { readOnly: true });
    try {
      const toks = db.prepare("SELECT token_hash FROM device_tokens").all() as { token_hash: string }[];
      expect(toks.length).toBeGreaterThanOrEqual(2);
      for (const t of toks) { expect(t.token_hash.length).toBeGreaterThan(0); expect([token, env.adminToken]).not.toContain(t.token_hash); }
      const codes = db.prepare("SELECT code_hash FROM pairing_codes").all() as { code_hash: string }[];
      expect(codes.length).toBe(2);
      for (const c of codes) { expect(c.code_hash.length).toBeGreaterThan(0); expect([code, unused]).not.toContain(c.code_hash); }
    } finally { db.close(); }
  });
  it("a token still works after the core restarts on the same data dir (hash lookup persisted)", async () => {
    const env = await startEnv();
    const uid = await addUser(env, "[member-1]");
    const dev = await pairDevice(env, uid);
    await env.core.close();
    const env2 = await startEnv({ dataDir: env.dataDir, hs: env.hs, clock: env.clock, bootstrapAdmin: false });
    expect((await env2.call("GET", "/me", { token: dev.token })).status).toBe(200);
  });
  it("error bodies never echo the presented token", async () => {
    const env = await startEnv();
    const probe = "nt_probe_secret_0123456789abcdef0123456789abcdef";
    for (const [m, p] of [["GET", "/me"], ["GET", "/files"], ["POST", "/users"], ["DELETE", "/devices/x"]] as const) {
      const r = await env.call(m, p, { token: probe, body: m === "POST" ? {} : undefined });
      expect(r.status).toBe(401);
      expect(r.text).not.toContain(probe);
      expect(Object.keys(r.body).sort()).toEqual(["code", "message"]);
    }
  });
});
