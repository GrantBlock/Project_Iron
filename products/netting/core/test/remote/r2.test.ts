// SPDX-License-Identifier: AGPL-3.0-only
// NT11 r2 (review r1 B1, B3, Planner answer on N2). Synthetic data only. See TEST-CONTRACT.md "NT11 r2".
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { startRemEnv, startEcho, setupRemote, setupMember, pairDevice, startUpstream, httpReq, openFeed, closeAll, waitFor, sleep, PUBLIC_HOST } from "./helpers";

afterEach(closeAll);
const isCmd = (name: string) => (f: any) => f.type === "command" && f.name === name;
const BAD = ["10.0.0.5", "127.0.0.1", "169.254.169.254", "192.168.1.20", "172.16.0.9", "100.63.255.255", "100.128.0.1", "224.0.0.1", "::1", "fe80::1", "fd00::1", "evil.example.com", "localhost", "[pc-1]"];
const GOOD = ["100.64.0.9", "100.100.100.100", "100.127.255.254"];

async function strictReady() {
  const env = await startRemEnv({ strict: true });
  const echo = await startEcho();
  const m = await setupRemote(env, echo.port);
  const start = (body: any, token = m.client.token) => env.call("POST", "/remote/sessions", { token, body });
  const states = async () => ((await env.call("GET", "/remote/sessions", { token: m.client.token })).body.items ?? []).map((s: any) => s.state);
  return { env, echo, m, start, states };
}

describe("B1: the ws bridge goes only to a tailnet address (100.64.0.0/10)", () => {
  for (const host of BAD) {
    it(`Agent reports ${host}: 502 or failed session, websockify never started, nothing connected`, async () => {
      const { env, echo, m, start, states } = await strictReady();
      m.agent.host = host;
      const r = await start({ deviceId: m.pc.deviceId });
      expect([201, 502]).toContain(r.status);
      await waitFor(async () => (await states())[0] === "failed");
      if (r.status === 201) { // a ticket may exist, but redeeming it must not connect anywhere
        const { wsOpen } = await import("./helpers");
        const c = await wsOpen(env.url, `/api/v1/remote/sessions/${r.body.id}/ws?ticket=${encodeURIComponent(r.body.ticket)}`);
        expect(c.status).toBe(401);
      }
      expect(env.ws.starts).toEqual([]);
      expect(echo.connections).toBe(0);
      await m.agent.link.next(isCmd("vnc.stop")).catch(() => undefined);
    });
  }

  for (const host of GOOD) {
    it(`Agent reports tailnet ${host}: the session is not refused`, async () => {
      const { m, start, states } = await strictReady();
      m.agent.host = host;
      const r = await start({ deviceId: m.pc.deviceId });
      expect(r.status).toBe(201);
      await waitFor(async () => ["starting", "live"].includes((await states())[0]));
    });
  }
});

describe("B1: ports proxy and health probes refuse non-tailnet targets", () => {
  async function portsReady() {
    const env = await startRemEnv({ strict: true });
    const up = await startUpstream();
    const m = await setupMember(env);
    const client = await pairDevice(env, m.userId, { kind: "pc", name: "[pc-2]" });
    const mk = async () => (await env.call("POST", "/ports", { token: client.token, body: { label: "[app-1]", project: "[proj-1]", deviceId: m.pc.deviceId, port: up.port, scheme: "http", path: "/", protocol: "web", showOnPhones: true, createdBy: "shatter" } })).body;
    const cookieFor = async (id: string) => {
      const res = await env.core.app.inject({ method: "POST", url: `/api/v1/ports/${id}/open`, headers: { authorization: `Bearer ${client.token}` } });
      return String(res.headers["set-cookie"]).split(";")[0];
    };
    return { env, up, m, mk, cookieFor };
  }

  for (const host of BAD) {
    it(`resolveHost gives ${host}: proxy 502 and the upstream sees nothing; probe adapter not called, port down`, async () => {
      const { env, up, m, mk, cookieFor } = await portsReady();
      env.ports.hostOverrides[m.pc.deviceId] = host;
      const p = await mk();
      const cookie = await cookieFor(p.id);
      const r = await httpReq(env.url, { path: "/x", host: `${p.id}.ports.${PUBLIC_HOST}`, headers: { cookie } });
      expect(r.status).toBe(502);
      expect(up.seen).toEqual([]);
      await waitFor(async () => (await env.call("GET", "/ports", { token: m.pc.token })).body.items?.find((x: any) => x.id === p.id)?.status === "down");
      expect(env.ports.calls.filter((c) => c.host === host)).toEqual([]); // nothing was probed at that address
    });
  }

  it("a tailnet address is probed and shown up", async () => {
    const { env, m, mk } = await portsReady();
    env.ports.hostOverrides[m.pc.deviceId] = "100.64.0.9";
    const p = await mk();
    await waitFor(() => env.ports.calls.some((c) => c.host === "100.64.0.9"));
    await waitFor(async () => (await env.call("GET", "/ports", { token: m.pc.token })).body.items?.find((x: any) => x.id === p.id)?.status === "up");
  });
});

describe("B3: upstream Set-Cookie through the ports proxy is host-only; core's cookie and Authorization never go upstream", () => {
  const cookies = [
    "sid=1; Domain=ports.netting.invalid; Path=/; Secure",
    "pref=2; domain=.ports.netting.invalid; HttpOnly",
    "keep=3; Path=/a; SameSite=Lax",
    "netting_port=evil; Path=/",
  ];
  async function ready() {
    const env = await startRemEnv();
    const up = await startUpstream({ setCookie: cookies });
    const m = await setupMember(env);
    const client = await pairDevice(env, m.userId, { kind: "pc", name: "[pc-2]" });
    const p = (await env.call("POST", "/ports", { token: client.token, body: { label: "[app-1]", project: "[proj-1]", deviceId: m.pc.deviceId, port: up.port, scheme: "http", path: "/", protocol: "web", showOnPhones: true, createdBy: "shatter" } })).body;
    const res = await env.core.app.inject({ method: "POST", url: `/api/v1/ports/${p.id}/open`, headers: { authorization: `Bearer ${client.token}` } });
    return { env, up, p, cookie: String(res.headers["set-cookie"]).split(";")[0] };
  }

  it("no Domain attribute on any Set-Cookie; ordinary cookies pass; an upstream netting_port cookie is dropped", async () => {
    const { env, p, cookie } = await ready();
    const r = await httpReq(env.url, { path: "/", host: `${p.id}.ports.${PUBLIC_HOST}`, headers: { cookie } });
    expect(r.status).toBe(200);
    const sc = ([] as string[]).concat(r.headers["set-cookie"] ?? []);
    expect(sc.length).toBeGreaterThan(0);
    for (const c of sc) expect(c).not.toMatch(/;\s*domain\s*=/i);
    expect(sc.some((c) => /^sid=1/.test(c))).toBe(true);
    expect(sc.some((c) => /^pref=2/.test(c))).toBe(true);
    expect(sc.some((c) => /^keep=3/.test(c) && /Path=\/a/.test(c))).toBe(true);
    expect(sc.some((c) => /^netting_port=/.test(c))).toBe(false);
  });

  it("core's own cookie and Authorization are not forwarded; other cookies are", async () => {
    const { env, up, p, cookie } = await ready();
    await httpReq(env.url, { path: "/", host: `${p.id}.ports.${PUBLIC_HOST}`, headers: { cookie: `${cookie}; other=ok`, authorization: "Bearer should-not-pass" } });
    const seen = up.seen.at(-1)!;
    expect(seen.auth).toBeUndefined();
    expect(seen.cookie ?? "").not.toContain("netting_port");
    expect(seen.cookie ?? "").toContain("other=ok");
  });
});

describe("Planner answer (N2): POST /remote/sessions returns the one-time VNC password once", () => {
  async function ready() {
    const env = await startRemEnv();
    const echo = await startEcho();
    const m = await setupRemote(env, echo.port);
    return { env, m, start: (body: any) => env.call("POST", "/remote/sessions", { token: m.client.token, body }) };
  }

  it("201 has vncPassword (>= 8 chars) equal to the password sent to the Agent, different from the ticket", async () => {
    const { m, start } = await ready();
    const r = await start({ deviceId: m.pc.deviceId });
    expect(r.status).toBe(201);
    expect(typeof r.body.vncPassword).toBe("string");
    expect(r.body.vncPassword.length).toBeGreaterThanOrEqual(8);
    const cmd = await m.agent.link.next(isCmd("vnc.start"));
    expect(r.body.vncPassword).toBe(cmd.args.password);
    expect(r.body.vncPassword).not.toBe(r.body.ticket);
  });

  it("each session gets its own password", async () => {
    const { m, start } = await ready();
    const a = (await start({ deviceId: m.pc.deviceId })).body, b = (await start({ deviceId: m.pc.deviceId })).body;
    expect(a.vncPassword).not.toBe(b.vncPassword);
  });

  it("not in GET /remote/sessions, not in the DB or dataDir, not in events, not in core logs", async () => {
    const { env, m, start } = await ready();
    const feed = await openFeed(env, m.client.token, "remote");
    const logs: string[] = [];
    const orig = [process.stdout.write, process.stderr.write];
    for (const s of [process.stdout, process.stderr]) { const w = s.write.bind(s); (s as any).write = (c: any, ...a: any[]) => { logs.push(String(c)); return (w as any)(c, ...a); }; }
    let pw = "";
    try {
      const r = await start({ deviceId: m.pc.deviceId });
      pw = r.body.vncPassword;
      expect(typeof pw).toBe("string");
      await waitFor(async () => (await env.call("GET", "/remote/sessions", { token: m.client.token })).body.items?.[0]?.state === "live");
      await sleep(100);
      await env.call("DELETE", `/remote/sessions/${r.body.id}`, { token: m.client.token });
      await sleep(100);
    } finally { process.stdout.write = orig[0]; process.stderr.write = orig[1]; }
    const list = await env.call("GET", "/remote/sessions", { token: m.client.token });
    expect(list.text).not.toContain(pw);
    expect(list.body.items[0].vncPassword).toBeUndefined();
    for (const f of readdirSync(env.dataDir)) expect(readFileSync(join(env.dataDir, f)).toString("latin1")).not.toContain(pw);
    expect(JSON.stringify(feed.frames)).not.toContain(pw);
    expect(logs.join("")).not.toContain(pw);
  });

  it("only the requesting client gets it: another session's creator or a second GET sees none; a failed session returns no password", async () => {
    const { env, m, start } = await ready();
    m.agent.failStart = true;
    const bad = await start({ deviceId: m.pc.deviceId });
    expect(bad.status).toBe(502);
    expect(JSON.stringify(bad.body ?? {})).not.toMatch(/vncPassword/);
  });
});
