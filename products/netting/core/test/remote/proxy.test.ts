// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startRemEnv, setupMember, pairDevice, startUpstream, httpReq, wsOpen, closeAll, PUBLIC_HOST } from "./helpers";

afterEach(closeAll);

async function ready() {
  const env = await startRemEnv();
  const up = await startUpstream();
  const m = await setupMember(env);
  const client = await pairDevice(env, m.userId, { kind: "pc", name: "[pc-2]" });
  const mk = async (over: Record<string, unknown> = {}) =>
    (await env.call("POST", "/ports", { token: client.token, body: { label: "[app-1]", project: "[proj-1]", deviceId: m.pc.deviceId, port: up.port, scheme: "http", path: "/", protocol: "web", showOnPhones: true, createdBy: "shatter", ...over } })).body;
  const open = (id: string, token = client.token) => env.call("POST", `/ports/${id}/open`, { token });
  return { env, up, m, client, mk, open };
}
const host = (id: string) => `${id}.ports.${PUBLIC_HOST}`;
const cookieOf = (setCookie: string) => setCookie.split(";")[0];

describe("POST /ports/{id}/open: proxy cookie scoped per port host (A)", () => {
  it("sets a host-only (no Domain), HttpOnly, Secure cookie and returns the proxyUrl", async () => {
    const { env, mk, client } = await ready();
    const p = await mk();
    const res = await env.core.app.inject({ method: "POST", url: `/api/v1/ports/${p.id}/open`, headers: { authorization: `Bearer ${client.token}` } });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).url ?? JSON.parse(res.body).proxyUrl).toBe(`https://${host(p.id)}/`);
    const sc = String(res.headers["set-cookie"]);
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/Secure/i);
    expect(sc).toMatch(/SameSite=(Lax|Strict)/i);
    expect(sc).not.toMatch(/Domain=/i); // host-only: the cookie goes to this port's host and no other
    expect(sc).not.toContain(client.token); // not the bearer token itself
  });

  it("not for ports that are not shown on phones (404), unknown ports (404), no token (401)", async () => {
    const { env, mk, open } = await ready();
    const hidden = await mk({ showOnPhones: false });
    expect((await open(hidden.id)).status).toBe(404);
    expect((await open("nope")).status).toBe(404);
    expect((await env.call("POST", `/ports/${hidden.id}/open`)).status).toBe(401);
  });
});

async function cookieFor(env: any, id: string, token: string): Promise<string> {
  const res = await env.core.app.inject({ method: "POST", url: `/api/v1/ports/${id}/open`, headers: { authorization: `Bearer ${token}` } });
  expect(res.statusCode).toBe(200);
  return cookieOf(String(res.headers["set-cookie"]));
}

describe("port proxy at <id>.ports.[netting-host] (HTTP and WebSocket)", () => {
  it("forwards HTTP by Host header with the cookie: method, path, query and body reach the upstream; the response comes back", async () => {
    const { env, up, mk, client } = await ready();
    const p = await mk();
    const cookie = await cookieFor(env, p.id, client.token);
    const r = await httpReq(env.url, { method: "POST", path: "/api/thing?x=1", host: host(p.id), headers: { cookie, "content-type": "text/plain" }, body: "payload" });
    expect(r.status).toBe(200);
    expect(r.text).toBe("hello from [app-1] /api/thing?x=1");
    expect(r.headers["x-upstream"]).toBe("yes");
    expect(up.seen.at(-1)).toMatchObject({ method: "POST", url: "/api/thing?x=1", body: "payload" });
  });

  it("never forwards the Netting cookie or Authorization to the upstream", async () => {
    const { env, up, mk, client } = await ready();
    const p = await mk();
    const cookie = await cookieFor(env, p.id, client.token);
    await httpReq(env.url, { path: "/", host: host(p.id), headers: { cookie: cookie + "; app=1", authorization: "Bearer " + client.token } });
    const seen = up.seen.at(-1)!;
    expect(seen.cookie ?? "").not.toContain(cookie.split("=")[1]);
    expect(seen.cookie ?? "").toContain("app=1");
    expect(seen.auth).toBeUndefined();
  });

  it("no cookie, a garbage cookie, or another port's cookie is 401 and never reaches the upstream", async () => {
    const { env, up, mk, client } = await ready();
    const a = await mk(), b = await mk({ label: "[app-2]" });
    const cookieA = await cookieFor(env, a.id, client.token);
    expect((await httpReq(env.url, { path: "/", host: host(a.id) })).status).toBe(401);
    expect((await httpReq(env.url, { path: "/", host: host(a.id), headers: { cookie: cookieA.split("=")[0] + "=garbage" } })).status).toBe(401);
    expect((await httpReq(env.url, { path: "/", host: host(b.id), headers: { cookie: cookieA } })).status).toBe(401);
    expect(up.seen.length).toBe(0);
  });

  it("unknown port id, a port not shown on phones, and an unrelated Host are not proxied (404)", async () => {
    const { env, up, mk, client } = await ready();
    const p = await mk();
    const cookie = await cookieFor(env, p.id, client.token);
    expect((await httpReq(env.url, { path: "/", host: host("nope"), headers: { cookie } })).status).toBe(404);
    await env.call("PATCH", `/ports/${p.id}`, { token: client.token, body: { showOnPhones: false } });
    expect((await httpReq(env.url, { path: "/", host: host(p.id), headers: { cookie } })).status).toBe(404);
    expect(up.seen.length).toBe(0);
  });

  it("an upstream that is down gives 502 (A)", async () => {
    const { env, mk, client } = await ready();
    const p = await mk({ port: 1 });
    const cookie = await cookieFor(env, p.id, client.token);
    expect((await httpReq(env.url, { path: "/", host: host(p.id), headers: { cookie } })).status).toBe(502);
  });

  it("proxies WebSockets by Host header and cookie; without the cookie the upgrade is 401", async () => {
    const { env, mk, client } = await ready();
    const p = await mk();
    const cookie = await cookieFor(env, p.id, client.token);
    const bad = await wsOpen(env.url, "/live", { host: host(p.id) });
    expect(bad.status).toBe(401);
    const c = await wsOpen(env.url, "/live", { host: host(p.id), cookie });
    expect(c.status).toBeUndefined();
    c.ws!.send("ping-1");
    expect((await c.next()).toString()).toBe("ping-1");
  });

  it("a revoked device's cookie stops working (A: the cookie is bound to the issuing device)", async () => {
    const { env, mk, client } = await ready();
    const p = await mk();
    const cookie = await cookieFor(env, p.id, client.token);
    expect((await httpReq(env.url, { path: "/", host: host(p.id), headers: { cookie } })).status).toBe(200);
    await env.call("DELETE", `/devices/${client.deviceId}`, { token: env.adminToken });
    expect((await httpReq(env.url, { path: "/", host: host(p.id), headers: { cookie } })).status).toBe(401);
  });
});
