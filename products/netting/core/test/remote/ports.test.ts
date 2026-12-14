// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startRemEnv, setupMember, pairDevice, openFeed, closeAll, waitFor, sleep } from "./helpers";

afterEach(closeAll);
const body = (deviceId: string, over: Record<string, unknown> = {}) => ({ label: "[app-1]", project: "[proj-1]", deviceId, port: 5173, scheme: "http", path: "/", protocol: "web", showOnPhones: true, createdBy: "shatter", ...over });

async function ready() {
  const env = await startRemEnv();
  const m = await setupMember(env);
  const client = await pairDevice(env, m.userId, { kind: "pc", name: "[pc-2]" }); // pcs carry the `ports` scope
  const add = (over: Record<string, unknown> = {}, token = client.token) => env.call("POST", "/ports", { token, body: body(m.pc.deviceId, over) });
  return { env, m, client, add };
}

describe("port registry (SPEC 2.9, 4)", () => {
  it("POST /ports stores a Port: id, status unknown, userId, no proxyUrl unless showOnPhones", async () => {
    const { env, m, client, add } = await ready();
    const r = await add();
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ label: "[app-1]", project: "[proj-1]", deviceId: m.pc.deviceId, port: 5173, scheme: "http", path: "/", protocol: "web", showOnPhones: true, createdBy: "shatter", userId: m.userId });
    expect(["unknown", "up", "down"]).toContain(r.body.status);
    expect(r.body.proxyUrl).toBe(`https://${r.body.id}.ports.netting.invalid/`);
    const hidden = await add({ label: "[app-2]", showOnPhones: false, port: 3000 });
    expect(hidden.status).toBe(201);
    expect(hidden.body.proxyUrl).toBeUndefined();
    expect((await env.call("GET", `/ports`, { token: client.token })).body.items.length).toBe(2);
  });

  it("validation and scopes: bad port or scheme 400, unknown device 404, no token 401, browser token 403", async () => {
    const { env, m, client, add } = await ready();
    expect((await add({ port: 0 })).status).toBe(400);
    expect((await add({ port: 70000 })).status).toBe(400);
    expect((await add({ scheme: "ftp" })).status).toBe(400);
    expect((await add({ deviceId: "nope" })).status).toBe(404);
    expect((await env.call("POST", "/ports", { body: body(m.pc.deviceId) })).status).toBe(401);
    expect((await add({}, m.browser.token)).status).toBe(403);
    expect(client.token).toBeTruthy();
  });

  it("GET /ports?mobile=1 returns only showOnPhones ports; without it all", async () => {
    const { env, client, add } = await ready();
    const a = (await add({ label: "[a]" })).body, b = (await add({ label: "[b]", showOnPhones: false })).body;
    const mobile = await env.call("GET", "/ports?mobile=1", { token: client.token });
    expect(mobile.body.items.map((p: any) => p.id)).toEqual([a.id]);
    const all = await env.call("GET", "/ports", { token: client.token });
    expect(all.body.items.map((p: any) => p.id).sort()).toEqual([a.id, b.id].sort());
  });

  it("PATCH changes label and showOnPhones (proxyUrl follows); DELETE removes (204, then 404)", async () => {
    const { env, client, add } = await ready();
    const p = (await add({ showOnPhones: false })).body;
    const patch = await env.call("PATCH", `/ports/${p.id}`, { token: client.token, body: { label: "[renamed]", showOnPhones: true } });
    expect(patch.status).toBe(200);
    expect(patch.body).toMatchObject({ label: "[renamed]", showOnPhones: true });
    expect(patch.body.proxyUrl).toContain(`${p.id}.ports.`);
    expect((await env.call("PATCH", `/ports/${p.id}`, { token: client.token, body: { port: -1 } })).status).toBe(400);
    expect((await env.call("DELETE", `/ports/${p.id}`, { token: client.token })).status).toBe(204);
    expect((await env.call("DELETE", `/ports/${p.id}`, { token: client.token })).status).toBe(404);
    expect((await env.call("PATCH", `/ports/${p.id}`, { token: client.token, body: { label: "x" } })).status).toBe(404);
  });

  it("events on topic ports: port.added, port.removed", async () => {
    const { env, client, add } = await ready();
    const feed = await openFeed(env, client.token, "ports");
    const p = (await add()).body;
    const added = await feed.next((f) => f.event === "port.added", 3000);
    expect(added.data).toMatchObject({ topic: "ports", type: "port.added", subject: { kind: "port", id: p.id } });
    await env.call("DELETE", `/ports/${p.id}`, { token: client.token });
    expect((await feed.next((f) => f.event === "port.removed", 3000)).data.subject.id).toBe(p.id);
  });
});

describe("health probes (every 15 s, fake clock and fake probe adapter)", () => {
  it("probes through the adapter; up/down set status and lastChecked; port.status only on change", async () => {
    const { env, m, client, add } = await ready();
    const feed = await openFeed(env, client.token, "ports");
    env.ports.up = true;
    const p = (await add()).body;
    await waitFor(() => env.ports.calls.length >= 1);
    expect(env.ports.calls[0]).toMatchObject({ deviceId: m.pc.deviceId, host: "127.0.0.1", port: 5173, scheme: "http", path: "/" });
    await waitFor(async () => (await env.call("GET", "/ports", { token: client.token })).body.items[0].status === "up");
    const one = (await env.call("GET", "/ports", { token: client.token })).body.items[0];
    expect(one.lastChecked).toBe(new Date(env.clock.now()).toISOString());
    const up = await feed.next((f) => f.event === "port.status", 3000);
    expect(up.data.payload.status).toBe("up");
    expect(up.data.subject.id).toBe(p.id);

    env.ports.up = false;
    env.clock.advance(14_000);
    await sleep(150);
    expect(env.ports.calls.length).toBe(1); // not before 15 s
    env.clock.advance(1_000);
    await waitFor(() => env.ports.calls.length === 2);
    await waitFor(async () => (await env.call("GET", "/ports", { token: client.token })).body.items[0].status === "down");
    expect((await feed.next((f) => f.event === "port.status", 3000)).data.payload.status).toBe("down");

    env.clock.advance(15_000); // still down: probed again, no new port.status
    await waitFor(() => env.ports.calls.length === 3);
    await expect(feed.next((f) => f.event === "port.status", 400)).rejects.toThrow();
    env.ports.up = true;
    env.clock.advance(15_000);
    await waitFor(async () => (await env.call("GET", "/ports", { token: client.token })).body.items[0].status === "up");
  });

  it("a probe that throws counts as down; a deleted port is no longer probed", async () => {
    const { env, client, add } = await ready();
    env.ports.probe = async () => { throw new Error("ECONNREFUSED"); };
    const p = (await add()).body;
    await waitFor(async () => (await env.call("GET", "/ports", { token: client.token })).body.items[0]?.status === "down");
    await env.call("DELETE", `/ports/${p.id}`, { token: client.token });
    let n = 0; env.ports.probe = async () => { n++; return true; };
    env.clock.advance(60_000); await sleep(150);
    expect(n).toBe(0);
  });
});
