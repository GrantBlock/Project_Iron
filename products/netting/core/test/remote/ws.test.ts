// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { startRemEnv, startEcho, setupRemote, wsOpen, closeAll, waitFor, sleep, MIN } from "./helpers";

afterEach(closeAll);
const wsPath = (id: string, ticket: string) => `/api/v1/remote/sessions/${id}/ws?ticket=${encodeURIComponent(ticket)}`;

async function live() {
  const env = await startRemEnv();
  const echo = await startEcho();
  const m = await setupRemote(env, echo.port);
  const mk = async () => (await env.call("POST", "/remote/sessions", { token: m.client.token, body: { deviceId: m.pc.deviceId } })).body;
  return { env, echo, m, mk };
}

describe("remote ws bridge (websockify per session, single-use ticket)", () => {
  it("bridges bytes both ways to the VNC target (noVNC subprotocol `binary`), no bearer token needed", async () => {
    const { env, echo, m, mk } = await live();
    const s = await mk();
    const c = await wsOpen(env.url, wsPath(s.id, s.ticket), {}, ["binary"]);
    expect(c.status).toBeUndefined();
    expect(c.ws!.protocol).toBe("binary");
    const payload = Buffer.from([0x52, 0x46, 0x42, 0x20, 0x00, 0xff, 0x80, 0x01]);
    c.ws!.send(payload);
    expect((await c.next()).equals(payload)).toBe(true);
    expect(Buffer.concat(echo.received).equals(payload)).toBe(true);
    expect(env.ws.starts).toEqual([{ sessionId: s.id, target: { host: "127.0.0.1", port: echo.port } }]);
    expect(echo.connections).toBe(1);
    expect(m.agent.started.length).toBe(1);
  });

  it("a reused ticket is 401 (also while the first connection is still open)", async () => {
    const { env, mk } = await live();
    const s = await mk();
    const a = await wsOpen(env.url, wsPath(s.id, s.ticket));
    expect(a.status).toBeUndefined();
    const b = await wsOpen(env.url, wsPath(s.id, s.ticket));
    expect(b.status).toBe(401);
    a.ws!.close();
    const c = await wsOpen(env.url, wsPath(s.id, s.ticket));
    expect(c.status).toBe(401);
  });

  it("wrong, missing or other-session ticket is 401; unknown session 404 or 401", async () => {
    const { env, mk } = await live();
    const s1 = await mk(), s2 = await mk();
    expect((await wsOpen(env.url, wsPath(s1.id, "nope"))).status).toBe(401);
    expect((await wsOpen(env.url, `/api/v1/remote/sessions/${s1.id}/ws`)).status).toBe(401);
    expect((await wsOpen(env.url, wsPath(s1.id, s2.ticket))).status).toBe(401);
    expect([401, 404]).toContain((await wsOpen(env.url, wsPath("nope", s1.ticket))).status);
    expect((await wsOpen(env.url, wsPath(s1.id, s1.ticket))).status).toBeUndefined(); // the failed tries did not burn it
  });

  it("an expired ticket (60 s, fake clock) is 401", async () => {
    const { env, mk } = await live();
    const ok = await mk(), late = await mk();
    env.clock.advance(59_000);
    expect((await wsOpen(env.url, wsPath(ok.id, ok.ticket))).status).toBeUndefined();
    env.clock.advance(2_000);
    const r = await wsOpen(env.url, wsPath(late.id, late.ticket));
    expect(r.status).toBe(401);
  });

  it("an ended session's ticket is 401", async () => {
    const { env, m, mk } = await live();
    const s = await mk();
    await env.call("DELETE", `/remote/sessions/${s.id}`, { token: m.client.token });
    expect((await wsOpen(env.url, wsPath(s.id, s.ticket))).status).toBe(401);
  });

  it("the client closing the WebSocket ends the session (user): target closed, websockify stopped, vnc.stop sent", async () => {
    const { env, m, mk } = await live();
    const s = await mk();
    const c = await wsOpen(env.url, wsPath(s.id, s.ticket));
    c.ws!.send(Buffer.from("hi"));
    await c.next();
    c.ws!.close();
    await waitFor(() => env.ws.stops.includes(s.id));
    await waitFor(() => m.agent.stopped.find((a) => a.sessionId === s.id));
    const list = await env.call("GET", "/remote/sessions", { token: m.client.token });
    expect(list.body.items[0]).toMatchObject({ state: "ended", endReason: "user" });
  });

  it("ending the session (DELETE or idle) closes the open WebSocket", async () => {
    const { env, m, mk } = await live();
    const a = await mk();
    const ca = await wsOpen(env.url, wsPath(a.id, a.ticket));
    await env.call("DELETE", `/remote/sessions/${a.id}`, { token: m.client.token });
    expect(await ca.closeCode()).not.toBeNull();
    const b = await mk();
    const cb = await wsOpen(env.url, wsPath(b.id, b.ticket));
    env.clock.advance(31 * MIN);
    expect(await cb.closeCode(5000)).not.toBeNull();
  });

  it("traffic keeps a session alive: bytes within 30 min reset the idle timer", async () => {
    const { env, m, mk } = await live();
    const s = await mk();
    const c = await wsOpen(env.url, wsPath(s.id, s.ticket));
    env.clock.advance(20 * MIN);
    c.ws!.send(Buffer.from("tick")); await c.next();
    env.clock.advance(20 * MIN);
    await sleep(150);
    const item = (await env.call("GET", "/remote/sessions", { token: m.client.token })).body.items[0];
    expect(item.state).toBe("live"); // 40 min since start, 20 since last bytes
    expect(env.ws.stops).toEqual([]);
  });
});
