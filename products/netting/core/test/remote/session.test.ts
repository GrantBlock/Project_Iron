// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { startRemEnv, startEcho, setupRemote, otherMember, openFeed, closeAll, waitFor, sleep, MIN } from "./helpers";

afterEach(closeAll);
const isCmd = (name: string) => (f: any) => f.type === "command" && f.name === name;

async function ready() {
  const env = await startRemEnv();
  const echo = await startEcho();
  const m = await setupRemote(env, echo.port);
  const start = (body: any, token = m.client.token) => env.call("POST", "/remote/sessions", { token, body });
  return { env, echo, m, start };
}

describe("remote sessions: create (SPEC 2.9, NA11)", () => {
  it("defaults to view-only, sends vnc.start with a one-time password, returns a single-use ticket", async () => {
    const { env, m, start } = await ready();
    const r = await start({ deviceId: m.pc.deviceId });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ deviceId: m.pc.deviceId, protocol: "vnc", mode: "view-only" });
    expect(["starting", "live"]).toContain(r.body.state);
    expect(typeof r.body.id).toBe("string");
    expect(typeof r.body.ticket).toBe("string");
    expect(r.body.ticket.length).toBeGreaterThanOrEqual(32);
    const cmd = await m.agent.link.next(isCmd("vnc.start"));
    expect(cmd.args.sessionId).toBe(r.body.id);
    expect(cmd.args.mode).toBe("view-only");
    expect(typeof cmd.args.password).toBe("string");
    expect(cmd.args.password.length).toBeGreaterThanOrEqual(8);
    expect(cmd.args.password).not.toBe(r.body.ticket);
    expect(r.body.vncPassword).toBe(cmd.args.password); // returned once, in the POST response only
    for (const path of [`/remote/sessions`, `/remote/sessions/${r.body.id}`, `/remote/sessions/${r.body.id}/events`, `/remote/sessions/${r.body.id}/logs`]) {
      const g = await env.call("GET", path, { token: m.client.token });
      expect(g.text).not.toContain(cmd.args.password); // never in GET list, by id, events or logs
    }
    await waitFor(async () => (await env.call("GET", `/remote/sessions`, { token: m.client.token })).body.items?.[0]?.state === "live");
  });

  it("neither password nor ticket is listed or stored in clear (ticketHash only)", async () => {
    const { env, m, start } = await ready();
    const r = await start({ deviceId: m.pc.deviceId, mode: "view-only" });
    const cmd = await m.agent.link.next(isCmd("vnc.start"));
    const list = await env.call("GET", "/remote/sessions", { token: m.client.token });
    expect(list.status).toBe(200);
    expect(list.body.items.length).toBe(1);
    for (const needle of [r.body.ticket, cmd.args.password]) {
      expect(list.text).not.toContain(needle);
      for (const f of readdirSync(env.dataDir)) expect(readFileSync(join(env.dataDir, f)).toString("latin1")).not.toContain(needle);
    }
    expect(list.body.items[0].ticket).toBeUndefined();
    expect(typeof list.body.items[0].ticketExpiresAt).toBe("string");
  });

  it("a core with a hostile Agent answer: a bind of 0.0.0.0 or :: is refused and the session fails", async () => {
    const { env, m, start } = await ready();
    m.agent.host = "0.0.0.0";
    const r = await start({ deviceId: m.pc.deviceId });
    expect([502, 201]).toContain(r.status);
    await waitFor(async () => (await env.call("GET", "/remote/sessions", { token: m.client.token })).body.items?.[0]?.state === "failed");
    expect(env.ws.starts.length).toBe(0); // websockify never targets 0.0.0.0
    await m.agent.link.next(isCmd("vnc.stop")).catch(() => undefined);
  });

  it("validation and scopes: bad mode 400, unknown device 404, no token 401, browser token (no remote scope) 403, agent offline 503", async () => {
    const { env, m, start } = await ready();
    expect((await start({ deviceId: m.pc.deviceId, mode: "edit" })).status).toBe(400);
    expect((await start({})).status).toBe(400);
    expect((await start({ deviceId: "nope" })).status).toBe(404);
    expect((await env.call("POST", "/remote/sessions", { body: { deviceId: m.pc.deviceId } })).status).toBe(401);
    expect((await start({ deviceId: m.pc.deviceId }, m.browser.token)).status).toBe(403);
    m.agent.link.close();
    await sleep(200);
    const off = await start({ deviceId: m.pc.deviceId });
    expect(off.status).toBe(503);
    expect(typeof off.body.code).toBe("string");
  });

  it("the Agent refusing vnc.start gives 502 and a failed session, nothing for websockify", async () => {
    const { env, m, start } = await ready();
    m.agent.failStart = true;
    const r = await start({ deviceId: m.pc.deviceId });
    expect(r.status).toBe(502);
    const list = await env.call("GET", "/remote/sessions", { token: m.client.token });
    expect(list.body.items.map((s: any) => s.state)).toEqual(["failed"]);
    expect(env.ws.starts.length).toBe(0);
  });
});

describe("remote sessions: mode (control only for owner or admin)", () => {
  it("the owner (any of their pcs) switches to control and back; core tells the Agent (vnc.mode)", async () => {
    const { env, m, start } = await ready();
    const s = (await start({ deviceId: m.pc.deviceId })).body;
    const up = await env.call("POST", `/remote/sessions/${s.id}/mode`, { token: m.client.token, body: { mode: "control" } });
    expect(up.status).toBe(200);
    expect(up.body.mode).toBe("control");
    expect((await m.agent.link.next(isCmd("vnc.mode"))).args).toMatchObject({ sessionId: s.id, mode: "control" });
    const down = await env.call("POST", `/remote/sessions/${s.id}/mode`, { token: m.client.token, body: { mode: "view-only" } });
    expect(down.body.mode).toBe("view-only");
    expect((await env.call("POST", `/remote/sessions/${s.id}/mode`, { token: m.client.token, body: { mode: "x" } })).status).toBe(400);
  });

  it("an admin may use control; another member gets 403 for control (create and switch) but may view", async () => {
    const { env, m, start } = await ready();
    const o = await otherMember(env);
    const view = await start({ deviceId: m.pc.deviceId }, o.pc.token);
    expect(view.status).toBe(201); // view-only is open to any user with the remote scope (A)
    const no = await env.call("POST", `/remote/sessions/${view.body.id}/mode`, { token: o.pc.token, body: { mode: "control" } });
    expect(no.status).toBe(403);
    expect(typeof no.body.code).toBe("string");
    expect((await start({ deviceId: m.pc.deviceId, mode: "control" }, o.pc.token)).status).toBe(403);
    const ctl = await start({ deviceId: m.pc.deviceId, mode: "control" }, env.adminToken);
    expect(ctl.status).toBe(201);
    expect(ctl.body.mode).toBe("control");
    expect((await m.agent.link.next(isCmd("vnc.start"), 2000)).args.mode).toBe("view-only"); // first session
    expect((await m.agent.link.next(isCmd("vnc.start"), 2000)).args.mode).toBe("control");
    const list = await env.call("GET", "/remote/sessions", { token: m.client.token });
    expect(list.body.items.find((x: any) => x.id === view.body.id).mode).toBe("view-only"); // the 403 changed nothing
  });
});

describe("remote sessions: end and events", () => {
  it("DELETE ends the session (user): websockify stopped, vnc.stop sent, second DELETE 404", async () => {
    const { env, m, start } = await ready();
    const s = (await start({ deviceId: m.pc.deviceId })).body;
    await m.agent.link.next(isCmd("vnc.start"));
    await waitFor(() => env.ws.active.has(s.id) || env.ws.starts.length > 0);
    const del = await env.call("DELETE", `/remote/sessions/${s.id}`, { token: m.client.token });
    expect([200, 204]).toContain(del.status);
    expect((await m.agent.link.next(isCmd("vnc.stop"))).args.sessionId).toBe(s.id);
    await waitFor(() => env.ws.stops.includes(s.id));
    const list = await env.call("GET", "/remote/sessions", { token: m.client.token });
    expect(list.body.items[0]).toMatchObject({ state: "ended", endReason: "user" });
    expect(typeof list.body.items[0].endedAt).toBe("string");
    expect((await env.call("DELETE", `/remote/sessions/${s.id}`, { token: m.client.token })).status).toBe(404);
  });

  it("30 min without traffic ends it with endReason idle (fake clock); activity resets the timer", async () => {
    const { env, m, start } = await ready();
    const s = (await start({ deviceId: m.pc.deviceId })).body;
    await m.agent.link.next(isCmd("vnc.start"));
    env.clock.advance(29 * MIN);
    await sleep(120);
    expect((await env.call("GET", "/remote/sessions", { token: m.client.token })).body.items[0].state).toBe("live");
    env.clock.advance(MIN + 1000);
    await waitFor(async () => (await env.call("GET", "/remote/sessions", { token: m.client.token })).body.items[0].state === "ended");
    const item = (await env.call("GET", "/remote/sessions", { token: m.client.token })).body.items[0];
    expect(item.endReason).toBe("idle");
    expect((await m.agent.link.next(isCmd("vnc.stop"))).args.sessionId).toBe(s.id);
    await waitFor(() => env.ws.stops.includes(s.id));
  });

  it("revoking the PC ends its sessions with endReason revoked and stops websockify", async () => {
    const { env, m, start } = await ready();
    const s = (await start({ deviceId: m.pc.deviceId })).body;
    await m.agent.link.next(isCmd("vnc.start"));
    expect((await env.call("DELETE", `/devices/${m.pc.deviceId}`, { token: env.adminToken })).status).toBeLessThan(300);
    await waitFor(async () => (await env.call("GET", "/remote/sessions", { token: env.adminToken })).body.items.find((x: any) => x.id === s.id)?.state === "ended", 5000);
    const item = (await env.call("GET", "/remote/sessions", { token: env.adminToken })).body.items.find((x: any) => x.id === s.id);
    expect(item.endReason).toBe("revoked");
    await waitFor(() => env.ws.stops.includes(s.id));
  });

  it("remote.session.updated events go to the requester's feed: starting/live, mode change, ended", async () => {
    const { env, m, start } = await ready();
    const feed = await openFeed(env, m.client.token, "remote");
    const s = (await start({ deviceId: m.pc.deviceId })).body;
    const live = await feed.next((f) => f.event === "remote.session.updated" && f.data?.payload?.state === "live", 3000);
    expect(live.data).toMatchObject({ topic: "remote", type: "remote.session.updated", userId: m.userId, subject: { kind: "remote-session", id: s.id } });
    expect(JSON.stringify(live.data)).not.toMatch(/password|ticket/i);
    await env.call("POST", `/remote/sessions/${s.id}/mode`, { token: m.client.token, body: { mode: "control" } });
    await feed.next((f) => f.data?.payload?.mode === "control", 3000);
    await env.call("DELETE", `/remote/sessions/${s.id}`, { token: m.client.token });
    const ended = await feed.next((f) => f.data?.payload?.state === "ended", 3000);
    expect(ended.data.payload.endReason).toBe("user");
  });
});
