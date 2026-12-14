// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startDevEnv, closeAll, setupMember, connectAgent, openFeed, report, sleep } from "./helpers";

afterEach(closeAll);
const DAY = 86_400_000;

describe("GET /nodes: Headscale presence merged with the agent link (SPEC 2.2)", () => {
  it("lists a Headscale-only device with its Headscale online, lastSeen and tags", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    env.hs.nodes[0] = { id: "node-42", online: true, lastSeen: "2026-01-01T00:00:00.000Z", tags: ["tag:pc"] };
    const r = await env.call("GET", "/nodes", { token: m.browser.token });
    expect(r.status).toBe(200);
    const n = r.body.items.find((x: any) => x.id === m.pc.deviceId);
    expect(n).toMatchObject({ name: "[pc-1]", kind: "pc", online: true, headscaleNodeId: "node-42", tags: ["tag:pc"] });
    expect(n.lastSeen).toBe("2026-01-01T00:00:00.000Z");
    expect((await env.call("GET", "/nodes")).status).toBe(401);
  });

  it("offline in Headscale and no link -> online false; GET /nodes/{id} same, unknown id 404", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    const r = await env.call("GET", `/nodes/${m.pc.deviceId}`, { token: m.browser.token });
    expect(r.status).toBe(200);
    expect(r.body.online).toBe(false);
    expect((await env.call("GET", "/nodes/nope", { token: m.browser.token })).status).toBe(404);
  });

  it("agent link + heartbeat: online within 5 s, last report and path shown, device.status event on the feed", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    const feed = await openFeed(env, m.browser.token, "devices");
    expect(feed.status).toBe(200);
    const t0 = Date.now();
    const { link } = await connectAgent(env, m.pc.token);
    expect(link).toBeTruthy();
    link!.send({ type: "heartbeat", path: "relayed", agentVersion: "0.1.0", capabilities: ["vnc"], report: report() });
    const ev = await feed.next((f) => f.event === "device.status", 5000);
    expect(ev.data).toMatchObject({ topic: "devices", type: "device.status", userId: m.userId, subject: { kind: "device", id: m.pc.deviceId } });
    expect(ev.data.payload.online).toBe(true);
    expect(Date.now() - t0).toBeLessThan(5000);
    const r = await env.call("GET", `/nodes/${m.pc.deviceId}`, { token: m.browser.token });
    expect(r.body).toMatchObject({ online: true, path: "relayed", agentVersion: "0.1.0", capabilities: ["vnc"] });
    expect(r.body.apps ?? r.body.appsRunning ?? r.body.report?.appsRunning).toBeTruthy();
  });

  it("link closed (and Headscale offline) -> online false with a device.status event", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    const feed = await openFeed(env, m.browser.token, "devices");
    const { link } = await connectAgent(env, m.pc.token);
    link!.send({ type: "heartbeat", report: report() });
    await feed.next((f) => f.event === "device.status" && f.data.payload.online === true, 3000);
    link!.close();
    const off = await feed.next((f) => f.event === "device.status" && f.data.payload.online === false, 5000);
    expect(off.data.subject.id).toBe(m.pc.deviceId);
    const r = await env.call("GET", `/nodes/${m.pc.deviceId}`, { token: m.browser.token });
    expect(r.body.online).toBe(false);
  });
});

describe("reports history, 7-day pruning (fake clock)", () => {
  it("GET /nodes/{id}/reports?from&to returns DeviceReports in the range, oldest first", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    const { link } = await connectAgent(env, m.pc.token);
    const stamps: string[] = [];
    for (const cpu of [10, 20, 30]) {
      link!.send({ type: "heartbeat", report: report({ cpuPct: cpu }) });
      await sleep(150); // let core store it before the clock moves
      stamps.push(new Date(env.clock.now()).toISOString());
      env.clock.advance(10_000);
    }
    const all = await env.call("GET", `/nodes/${m.pc.deviceId}/reports?from=2025-12-31T00:00:00.000Z&to=2026-01-02T00:00:00.000Z`, { token: m.browser.token });
    expect(all.status).toBe(200);
    expect(all.body.items.map((x: any) => x.cpuPct)).toEqual([10, 20, 30]);
    expect(all.body.items[0]).toMatchObject({ deviceId: m.pc.deviceId, at: stamps[0], ram: { total: 32_000_000_000 } });
    const some = await env.call("GET", `/nodes/${m.pc.deviceId}/reports?from=${stamps[1]}&to=${stamps[1]}`, { token: m.browser.token });
    expect(some.body.items.map((x: any) => x.cpuPct)).toEqual([20]);
    expect((await env.call("GET", `/nodes/${m.pc.deviceId}/reports?from=bad`, { token: m.browser.token })).status).toBe(400);
    expect((await env.call("GET", `/nodes/${m.pc.deviceId}/reports`)).status).toBe(401);
  });

  it("reports older than 7 days are pruned, newer ones kept", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    const { link } = await connectAgent(env, m.pc.token);
    link!.send({ type: "heartbeat", report: report({ cpuPct: 1 }) }); await sleep(150);
    env.clock.advance(3 * DAY);
    link!.send({ type: "heartbeat", report: report({ cpuPct: 2 }) }); await sleep(150);
    env.clock.advance(4 * DAY + 60_000); // first is now 7d + 1 min old, second 4d + 1 min
    link!.send({ type: "heartbeat", report: report({ cpuPct: 3 }) }); await sleep(150);
    const r = await env.call("GET", `/nodes/${m.pc.deviceId}/reports?from=2025-01-01T00:00:00.000Z&to=2027-01-01T00:00:00.000Z`, { token: m.browser.token });
    expect(r.body.items.map((x: any) => x.cpuPct)).toEqual([2, 3]);
  });
});

describe("watch cadence (A: a watcher is an open SSE stream with ?watch=<nodeId>)", () => {
  it("tells the agent 60000 ms on open, 10000 while watched, 60000 after the watcher leaves", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    const { link } = await connectAgent(env, m.pc.token);
    expect((await link!.next((f) => f.type === "cadence")).everyMs).toBe(60000);
    const watch = await openFeed(env, m.browser.token, "devices", m.pc.deviceId);
    expect(watch.status).toBe(200);
    expect((await link!.next((f) => f.type === "cadence", 1500)).everyMs).toBe(10000);
    watch.close();
    expect((await link!.next((f) => f.type === "cadence", 3000)).everyMs).toBe(60000);
  });

  it("an unwatched stream (no ?watch) or another node's watch does not change cadence; two watchers need both to leave", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    const { link } = await connectAgent(env, m.pc.token);
    await link!.next((f) => f.type === "cadence");
    await openFeed(env, m.browser.token, "devices");
    await openFeed(env, m.browser.token, "devices", "some-other-node");
    await sleep(400);
    expect(link!.frames.filter((f) => f.type === "cadence").length).toBe(1);
    const w1 = await openFeed(env, m.browser.token, "devices", m.pc.deviceId);
    expect((await link!.next((f) => f.type === "cadence", 1500)).everyMs).toBe(10000);
    const w2 = await openFeed(env, m.browser.token, "devices", m.pc.deviceId);
    w1.close(); await sleep(500);
    expect(link!.frames.filter((f) => f.type === "cadence" && f.everyMs === 60000).length).toBe(1); // only the initial one
    w2.close();
    expect((await link!.next((f) => f.type === "cadence" && f.everyMs === 60000, 3000)).everyMs).toBe(60000);
  });

  it("a watcher that is already open when the link opens gets 10000 straight away", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    await openFeed(env, m.browser.token, "devices", m.pc.deviceId);
    const { link } = await connectAgent(env, m.pc.token);
    expect((await link!.next((f) => f.type === "cadence")).everyMs).toBe(10000);
  });
});

describe("agent link auth (SPEC 3.2 agent-link row)", () => {
  it("no token, unknown token -> 401 on upgrade", async () => {
    const env = await startDevEnv();
    await setupMember(env);
    expect((await connectAgent(env, null)).status).toBe(401);
    expect((await connectAgent(env, "nope")).status).toBe(401);
  });

  it("a revoked device's token is refused (401) and an open link is closed within 5 s", async () => {
    const env = await startDevEnv();
    const m = await setupMember(env);
    const { link } = await connectAgent(env, m.pc.token);
    expect(link).toBeTruthy();
    const d = await env.call("DELETE", `/devices/${m.pc.deviceId}`, { token: env.adminToken });
    expect([200, 204]).toContain(d.status);
    expect(await link!.closed(5000)).not.toBeNull();
    expect((await connectAgent(env, m.pc.token)).status).toBe(401);
  });
});
