// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startAi, closeEnvs, ACTIONS, configure, claudeCfg, localCfg, FAKE_KEY_A, dataDirBytes } from "./helpers";

afterEach(closeEnvs);

describe("GET /ai/actions", () => {
  it("lists exactly the 8 SPEC 2.6 actions", async () => {
    const env = await startAi();
    const r = await env.call("GET", "/ai/actions", { token: env.tokA });
    expect(r.status).toBe(200);
    const items: any[] = Array.isArray(r.body) ? r.body : r.body.items;
    const names = items.map((x) => (typeof x === "string" ? x : x.action ?? x.name)).sort();
    expect(names).toEqual([...ACTIONS].sort());
  });
  it("needs a token (401) and the ai scope (403)", async () => {
    const env = await startAi();
    expect((await env.call("GET", "/ai/actions")).status).toBe(401);
  });
});

describe("PUT/GET /ai/config - per user, key in the secret store", () => {
  it("accepts claude, openai and local", async () => {
    const env = await startAi();
    expect((await configure(env, env.tokA, claudeCfg)).status).toBe(200);
    expect((await configure(env, env.tokA, { kind: "openai", model: "model-y", apiKey: "test-key-not-real-O" })).status).toBe(200);
    expect((await configure(env, env.tokA, localCfg)).status).toBe(200);
  });
  it.each([
    [{ kind: "gemini", model: "m", apiKey: "test-key-not-real" }],
    [{ model: "m", apiKey: "test-key-not-real" }],
    [{ kind: "claude", apiKey: "test-key-not-real" }],
    [{ kind: "local", model: "m", apiKey: "" }],
    [{ kind: "claude", model: "m", apiKey: 5 }],
  ])("rejects a bad body %j with 400", async (body) => {
    const env = await startAi();
    expect((await configure(env, env.tokA, body as any)).status).toBe(400);
  });
  it("stores the key through the secrets adapter; GET never returns it; it is not in SQLite", async () => {
    const env = await startAi();
    const put = await configure(env, env.tokA, claudeCfg);
    expect(put.text).not.toContain(FAKE_KEY_A);
    const g = await env.call("GET", "/ai/config", { token: env.tokA });
    expect(g.status).toBe(200);
    expect(g.body).toMatchObject({ kind: "claude", model: "model-x" });
    expect(typeof g.body.credentialRef).toBe("string");
    expect(g.text).not.toContain(FAKE_KEY_A);
    expect(g.body.apiKey).toBeUndefined();
    expect(env.secrets.store.get(g.body.credentialRef)).toBe(FAKE_KEY_A);
    await env.core.close();
    expect(dataDirBytes(env.dataDir)).not.toContain(FAKE_KEY_A);
  });
  it("configs are per user: B's GET does not show A's config; an update without apiKey keeps the stored key", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    const gb = await env.call("GET", "/ai/config", { token: env.tokB });
    expect([404, 200]).toContain(gb.status);
    if (gb.status === 200) expect(gb.body?.kind ?? null).toBeNull();
    await configure(env, env.tokA, { kind: "claude", model: "model-z" });
    const ga = await env.call("GET", "/ai/config", { token: env.tokA });
    expect(ga.body.model).toBe("model-z");
    expect(env.secrets.store.get(ga.body.credentialRef)).toBe(FAKE_KEY_A);
  });
  it("the ai scope is required (403)", async () => {
    const env = await startAi();
    const devs = await env.call("GET", "/devices", { token: env.adminToken });
    const devA = (devs.body.items ?? devs.body).find((d: any) => d.userId === env.userA);
    await env.call("PATCH", `/devices/${devA.id}`, { token: env.adminToken, body: { scopes: ["status"] } });
    expect((await env.call("GET", "/ai/config", { token: env.tokA })).status).toBe(403);
    expect((await configure(env, env.tokA, claudeCfg)).status).toBe(403);
    expect((await env.call("POST", "/ai/config/test", { token: env.tokA, body: {} })).status).toBe(403);
    expect((await env.call("GET", "/ai/actions", { token: env.tokA })).status).toBe(403);
  });
});

describe("POST /ai/config/test", () => {
  it("calls adapter.test with the user's config and stored key, and returns its result", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    const r = await env.call("POST", "/ai/config/test", { token: env.tokA, body: {} });
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(env.ai.tests).toHaveLength(1);
    expect(env.ai.tests[0]).toMatchObject({ kind: "claude", model: "model-x", apiKey: FAKE_KEY_A });
    expect(r.text).not.toContain(FAKE_KEY_A);
    env.ai.testResult = { ok: false, message: "bad key" };
    const bad = await env.call("POST", "/ai/config/test", { token: env.tokA, body: {} });
    expect(bad.body).toMatchObject({ ok: false, message: "bad key" });
  });
  it("with no config -> ai_not_configured and the adapter is not called", async () => {
    const env = await startAi();
    const r = await env.call("POST", "/ai/config/test", { token: env.tokB, body: {} });
    expect([409, 412]).toContain(r.status);
    expect(r.body.code).toBe("ai_not_configured");
    expect(env.ai.tests).toHaveLength(0);
  });
});
