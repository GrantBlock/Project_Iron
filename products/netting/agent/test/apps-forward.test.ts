// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, afterEach } from "vitest";
import { startRig, enrol, register, readyRig, authed, dumpDir, type Rig } from "./helpers";

let r: Rig | undefined;
afterEach(async () => { await r?.stop(); r = undefined; });

const post = (url: string, body: unknown, h: Record<string, string> = {}) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) });

describe("NT10 app registration", () => {
  it("register -> approval callback -> app token, held only in the credentials adapter", async () => {
    r = await startRig();
    await enrol(r);
    const res = await post(r.url + "/api/v1/agent/apps/register", { app: "jolt", version: "0.1.0" });
    expect(res.status).toBe(201);
    const { token } = await res.json();
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(r.os.approvals).toEqual(["jolt"]);
    expect([...r.creds.store.values()]).toContain(token);
    expect(dumpDir(r.dataDir)).not.toContain(token);
    expect(r.logs.join("\n")).not.toContain(token);
  });

  it("denied in the prompt -> 403 and no token", async () => {
    r = await startRig();
    await enrol(r);
    r.os.approve = false;
    const res = await post(r.url + "/api/v1/agent/apps/register", { app: "jolt" });
    expect(res.status).toBe(403);
    expect(JSON.stringify(await res.json())).not.toMatch(/token"\s*:\s*"/);
  });

  it("bad body is 400 and no prompt is shown; unknown app name 400 (A)", async () => {
    r = await startRig();
    await enrol(r);
    expect((await post(r.url + "/api/v1/agent/apps/register", {})).status).toBe(400);
    expect((await post(r.url + "/api/v1/agent/apps/register", { app: "not-an-app" })).status).toBe(400);
    expect(r.os.approvals).toEqual([]);
  });

  it("registering the same app again issues a new token and revokes the old one (A)", async () => {
    const x = await readyRig(); r = x.r;
    const second = await register(r);
    expect(second).not.toBe(x.appToken);
    expect((await fetch(r.url + "/api/v1/agent/clips", { headers: authed(x.appToken) })).status).toBe(401);
    expect((await fetch(r.url + "/api/v1/agent/clips", { headers: authed(second) })).status).toBe(200);
  });

  it("missing or wrong app token is 401 { code, message } on /agent/* (status and register stay open) and on forwarded paths", async () => {
    const x = await readyRig(); r = x.r;
    for (const h of [{}, authed("wrong"), authed(r.core.token)]) {
      for (const p of ["/api/v1/agent/clips", "/api/v1/agent/settings/filter", "/api/v1/files/list", "/api/v1/nodes"]) {
        const res = await fetch(r.url + p, { headers: h });
        expect(res.status, p).toBe(401);
        const b = await res.json();
        expect(Object.keys(b).sort()).toEqual(["code", "message"]);
      }
    }
    expect((await fetch(r.url + "/api/v1/agent/status")).status).toBe(200);
    // nothing was forwarded
    expect(r.core.seen.filter((s) => s.url.startsWith("/api/v1/files") || s.url === "/api/v1/nodes").length).toBe(0);
  });
});

describe("NT10 forwarding to core", () => {
  it("forwards non-/agent paths with the device token and without the app token", async () => {
    const x = await readyRig(); r = x.r;
    r.core.respond = (s) => s.url.startsWith("/api/v1/files") ? { status: 200, body: { items: [{ path: "/a" }] } } : undefined;
    const res = await fetch(r.url + "/api/v1/files/list?path=%2Fa&limit=5", { headers: authed(x.appToken, { "if-match": "etag1" }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [{ path: "/a" }] });
    const s = r.core.seen.filter((q) => q.url.startsWith("/api/v1/files")).at(-1)!;
    expect(s.url).toBe("/api/v1/files/list?path=%2Fa&limit=5");
    expect(s.headers.authorization).toBe(`Bearer ${r.core.token}`);
    expect(s.headers["if-match"]).toBe("etag1");
    expect(JSON.stringify(s.headers)).not.toContain(x.appToken);
  });

  it("forwards method, JSON body and Idempotency-Key unchanged; passes core errors through", async () => {
    const x = await readyRig(); r = x.r;
    r.core.respond = (s) => s.method === "POST" && s.url === "/api/v1/pins" ? { status: 409, body: { code: "conflict", message: "exists" } } : undefined;
    const res = await post(r.url + "/api/v1/pins", { clipId: "c1" }, authed(x.appToken, { "idempotency-key": "k-1" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: "conflict", message: "exists" });
    const s = r.core.seen.filter((q) => q.url === "/api/v1/pins").at(-1)!;
    expect(s.method).toBe("POST");
    expect(JSON.parse(s.body)).toEqual({ clipId: "c1" });
    expect(s.headers["idempotency-key"]).toBe("k-1");
    expect(s.headers.authorization).toBe(`Bearer ${r.core.token}`);
  });

  it("/agent/* is served locally, never forwarded; an unknown /agent path is 404", async () => {
    const x = await readyRig(); r = x.r;
    const before = r.core.seen.length;
    expect((await fetch(r.url + "/api/v1/agent/clips", { headers: authed(x.appToken) })).status).toBe(200);
    expect((await fetch(r.url + "/api/v1/agent/nope", { headers: authed(x.appToken) })).status).toBe(404);
    expect(r.core.seen.slice(before).filter((q) => q.url.includes("/agent/") && q.url !== "/api/v1/agent-link").length).toBe(0);
  });

  it("registering before the PC is enrolled is 409 and shows no prompt (A)", async () => {
    r = await startRig();
    expect((await post(r.url + "/api/v1/agent/apps/register", { app: "jolt" })).status).toBe(409);
    expect(r.os.approvals).toEqual([]);
  });

  it("core unreachable on a forwarded call is 502 { code, message } (A)", async () => {
    const x = await readyRig(); r = x.r;
    await r.core.close();
    const res = await fetch(r.url + "/api/v1/files/list", { headers: authed(x.appToken) });
    expect(res.status).toBe(502);
    expect(Object.keys(await res.json()).sort()).toEqual(["code", "message"]);
    r.core = { close: async () => {} } as any;
  });
});
