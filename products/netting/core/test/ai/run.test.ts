// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startAi, closeEnvs, configure, claudeCfg, localCfg, run, until, FAKE_KEY_A, FAKE_KEY_B } from "./helpers";

afterEach(closeEnvs);

describe("POST /ai/run", () => {
  it("unknown action -> 400, and the adapter is not called", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    expect((await run(env, env.tokA, "frag.nope")).status).toBe(400);
    expect((await env.call("POST", "/ai/run", { token: env.tokA, body: { input: "x" } })).status).toBe(400);
    expect(env.ai.calls).toHaveLength(0);
  });
  it("no ai scope -> 403; no token -> 401", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    expect((await run(env, "")).status).toBe(401);
    const devs = await env.call("GET", "/devices", { token: env.adminToken });
    const devA = (devs.body.items ?? devs.body).find((d: any) => d.userId === env.userA);
    await env.call("PATCH", `/devices/${devA.id}`, { token: env.adminToken, body: { scopes: ["status"] } });
    expect((await run(env, env.tokA)).status).toBe(403);
    expect(env.ai.calls).toHaveLength(0);
  });
  it("no config -> 409 or 412 {code:'ai_not_configured'} (A)", async () => {
    const env = await startAi();
    const r = await run(env, env.tokA);
    expect([409, 412]).toContain(r.status);
    expect(r.body).toMatchObject({ code: "ai_not_configured" });
    expect(env.ai.calls).toHaveLength(0);
  });
  it("streams plain chunked text (200, text/plain; the body is the fake's chunks in order, not SSE)", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    const res = await env.core.app.inject({
      method: "POST", url: "/api/v1/ai/run", headers: { authorization: `Bearer ${env.tokA}` },
      payload: { action: "frag.ask", input: "synthetic question 1", stream: true },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/plain/);
    expect(res.headers["x-request-id"] ?? res.headers["x-netting-request-id"]).toBeTruthy();
    expect(res.body).toBe("claude:alpha claude:beta claude:gamma");
  });
  it("passes kind, model, endpoint, the stored key, action and input to the adapter", async () => {
    const env = await startAi();
    await configure(env, env.tokB, localCfg);
    await run(env, env.tokB, "distill.summarize", "synthetic text 2");
    expect(env.ai.calls[0]).toMatchObject({ kind: "local", model: "model-local", endpoint: "http://[local-endpoint]/v1", apiKey: FAKE_KEY_B, action: "distill.summarize", input: "synthetic text 2" });
  });
  it("routes each request only to its own user's configured service (NA8)", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    await configure(env, env.tokB, localCfg);
    const [ra, rb] = await Promise.all([run(env, env.tokA, "frag.ask", "synthetic A"), run(env, env.tokB, "frag.ask", "synthetic B")]);
    expect(ra.text).toMatch(/^claude:/);
    expect(rb.text).toMatch(/^local:/);
    const a = env.ai.calls.find((c) => c.input === "synthetic A")!;
    const b = env.ai.calls.find((c) => c.input === "synthetic B")!;
    expect(a).toMatchObject({ kind: "claude", apiKey: FAKE_KEY_A });
    expect(b).toMatchObject({ kind: "local", apiKey: FAKE_KEY_B });
    expect(env.ai.calls).toHaveLength(2);
    // switching A to openai changes only A
    await configure(env, env.tokA, { kind: "openai", model: "model-y", apiKey: "test-key-not-real-O" });
    await run(env, env.tokA, "frag.ask", "synthetic A2");
    expect(env.ai.calls.at(-1)).toMatchObject({ kind: "openai", apiKey: "test-key-not-real-O" });
  });
});

describe("queue: 2 at a time per user", () => {
  it("the 3rd waits (does not fail) until one finishes; other users are unaffected", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    await configure(env, env.tokB, localCfg);
    env.ai.hold = true;
    const a = [1, 2, 3].map((i) => run(env, env.tokA, "frag.ask", `synthetic A${i}`));
    await until(() => env.ai.active === 2);
    await new Promise((r) => setTimeout(r, 150));
    expect(env.ai.active).toBe(2);
    expect(env.ai.calls.filter((c) => String(c.input).startsWith("synthetic A"))).toHaveLength(2);
    // user B proceeds while A is saturated
    const b = run(env, env.tokB, "frag.ask", "synthetic B1");
    await until(() => env.ai.calls.some((c) => c.input === "synthetic B1"));
    expect(env.ai.active).toBe(3);
    env.ai.gates.shift()!.release(); // release one of A's (oldest)
    await until(() => env.ai.calls.filter((c) => String(c.input).startsWith("synthetic A")).length === 3);
    env.ai.hold = false; env.ai.releaseAll();
    await until(() => env.ai.active === 0);
    const results = await Promise.all([...a, b]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    // per-user cap respected: A never above 2 (total max is 3 = 2 A + 1 B)
    expect(env.ai.maxActive).toBeLessThanOrEqual(3);
  });
});

describe("logging: ids and counts only, never bodies (SPEC 2.6, section 6)", () => {
  const PROMPT = "synthetic-prompt-body-zq81";
  it("each request logs id, user, device, app, action, service, timing and token counts; no prompt or response text anywhere (log, test route, SQLite bytes)", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    env.ai.chunks = ["synthetic-response-body-", "kx92"];
    const res = await run(env, env.tokA, "distill.summarize", PROMPT, { app: "distill" });
    expect(res.status).toBe(200);
    const me = (await env.call("GET", "/me", { token: env.tokA })).body;
    const r = await env.call("GET", "/__netting/ai-requests");
    expect(r.status).toBe(200);
    const rows: any[] = r.body.items ?? r.body;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: env.userA, deviceId: me.device.id, app: "distill", action: "distill.summarize",
      service: "claude", status: "ok", tokensIn: 11, tokensOut: 7,
    });
    expect(typeof rows[0].id).toBe("string");
    expect(Number.isNaN(Date.parse(rows[0].startedAt))).toBe(false);
    expect(Number.isNaN(Date.parse(rows[0].endedAt))).toBe(false);
    expect(env.log.length).toBeGreaterThan(0);
    expect(env.log.some((e) => e.action === "distill.summarize" && e.userId === env.userA && e.tokensIn === 11)).toBe(true);
    const blob = JSON.stringify(env.log) + r.text;
    for (const secret of [PROMPT, "synthetic-response-body-", "kx92", FAKE_KEY_A]) expect(blob).not.toContain(secret);
    await env.core.close();
    const { dataDirBytes } = await import("./helpers");
    const bytes = dataDirBytes(env.dataDir);
    for (const secret of [PROMPT, "synthetic-response-body-", "kx92", FAKE_KEY_A]) expect(bytes).not.toContain(secret);
  });
  it("app defaults to the action's prefix when the body omits it (A)", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    await run(env, env.tokA, "voice.turn", "synthetic turn");
    const rows: any[] = (await env.call("GET", "/__netting/ai-requests")).body.items ?? [];
    expect(rows[0].app).toBe("voice");
  });
  it("a failing service is logged with status 'error' and still no bodies", async () => {
    const env = await startAi();
    await configure(env, env.tokA, claudeCfg);
    env.ai.run = () => ({ [Symbol.asyncIterator]: async function* () { throw new Error("boom synthetic-error-body-77"); } }) as any;
    const r = await run(env, env.tokA, "frag.ask", "synthetic-prompt-body-zq81");
    expect([200, 502]).toContain(r.status);
    const rows: any[] = (await env.call("GET", "/__netting/ai-requests")).body.items ?? [];
    expect(rows[0].status).toBe("error");
    expect(JSON.stringify(rows) + JSON.stringify(env.log)).not.toContain("synthetic-prompt-body-zq81");
  });
});
