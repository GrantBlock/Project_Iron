// SPDX-License-Identifier: Apache-2.0
// NT10 r2 (Lydia): review r1 blockers B1-B3 and cheap non-blocking items. Raw http.request is used because fetch
// normalises dot segments and forbids setting Host/Origin.
import http from "node:http";
import net from "node:net";
import { describe, it, expect, afterEach } from "vitest";
import { readyRig, startRig, enrol, authed, waitFor, PAIR_CODE, type Rig } from "./helpers";

let r: Rig | undefined;
let other: http.Server | undefined;
afterEach(async () => { await r?.stop(); r = undefined; await new Promise((x) => (other ? other.close(x) : x(null))); other = undefined; });

interface Raw { status: number; headers: http.IncomingHttpHeaders; text: string }
function raw(rig: Rig, path: string, o: { method?: string; headers?: Record<string, string>; body?: string; host?: string } = {}): Promise<Raw> {
  const u = new URL(rig.url);
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1", port: u.port, path, method: o.method ?? "GET",
      headers: { host: o.host ?? `127.0.0.1:${u.port}`, ...(o.headers ?? {}) },
    }, (res) => {
      const c: Buffer[] = [];
      res.on("data", (d) => c.push(d));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, text: Buffer.concat(c).toString() }));
    });
    req.on("error", reject);
    if (o.body !== undefined) req.write(o.body);
    req.end();
  });
}
const port = (rig: Rig) => new URL(rig.url).port;
const J = { "content-type": "application/json" };

describe("NT10 r2 B1: forwarded paths cannot leave /api/v1/", () => {
  const bad = [
    "/api/v1/../../admin", "/api/v1/%2e%2e/admin", "/api/v1/%2E%2E%2Fadmin", "/api/v1/..%2f..%2fadmin",
    "/api/v1/%2e%2e%2f%2e%2e%2fadmin", "/api/v1/..\\..\\admin", "/api/v1/%5c..%5cadmin", "/api/v1/a%5cb",
    "/api/v1/%252e%252e/admin", "/api/v1/%252e%252e%252fadmin", "/api/v1/./files", "/api/v1/files/../../x",
    "/api/v1/a%00b", "/api/v1/agent/../files", "/api/v1/%2e/files",
    "/api/v1/agent/../../../admin", "/api/v1/agent%2f..%2f..%2fadmin",
  ];
  for (const p of bad) {
    it(`${p} -> 400 { code, message }, core receives nothing`, async () => {
      const x = await readyRig(); r = x.r;
      const before = r.core.seen.length;
      const res = await raw(r, p, { headers: authed(x.appToken) });
      expect(res.status, p).toBe(400);
      expect(Object.keys(JSON.parse(res.text)).sort()).toEqual(["code", "message"]);
      expect(r.core.seen.slice(before).filter((s) => s.method !== "UPGRADE")).toEqual([]);
      expect(r.core.seen.map((s) => s.url).join("\n")).not.toContain("admin");
    });
  }

  it("/api/v1/agent/* is never forwarded, in any spelling (404 or 400, core sees nothing)", async () => {
    const x = await readyRig(); r = x.r;
    const before = r.core.seen.length;
    for (const p of ["/api/v1/agent/x", "/api/v1/agent", "/api/v1/AGENT/x", "/api/v1/%61gent/x", "/api/v1//agent/x", "/api/v1/agent%2fx"]) {
      const res = await raw(r, p, { headers: authed(x.appToken) });
      expect([400, 404], p).toContain(res.status);
    }
    expect(r.core.seen.slice(before).filter((s) => s.method !== "UPGRADE")).toEqual([]);
  });

  it("valid paths still forward, query strings preserved byte for byte, with the device token", async () => {
    const x = await readyRig(); r = x.r;
    const res = await raw(r, "/api/v1/files/list?path=%2Fa%20b&x=1&x=2&empty=", { headers: authed(x.appToken) });
    expect(res.status).toBe(200);
    const seen = r.core.seen.filter((s) => s.url.startsWith("/api/v1/files/list")).pop()!;
    expect(seen.url).toBe("/api/v1/files/list?path=%2Fa%20b&x=1&x=2&empty=");
    expect(seen.headers.authorization).toBe(`Bearer ${r.core.token}`);
    expect((await raw(r, "/api/v1/nodes/", { headers: authed(x.appToken) })).status).toBe(200);
  });
});

describe("NT10 r2 B2: Host header allowlist (421, before any handler)", () => {
  it("only 127.0.0.1:<port> and localhost:<port> are served; anything else is 421 on every route", async () => {
    const x = await readyRig(); r = x.r;
    const p = port(r);
    for (const host of ["127.0.0.1:" + p, "localhost:" + p]) {
      expect((await raw(r, "/api/v1/agent/status", { host })).status, host).toBe(200);
    }
    const hosts = ["evil.example:" + p, "evil.example", "127.0.0.1", "localhost", "127.0.0.1:1", "localhost:" + (Number(p) + 1),
      "127.0.0.1.evil.example:" + p, "localhost.evil.example:" + p, "[::1]:" + p, "0.0.0.0:" + p, "127.0.0.1:" + p + ".evil.example"];
    for (const host of hosts) {
      for (const [m, path, body, h] of [
        ["GET", "/api/v1/agent/status", undefined, {}],
        ["POST", "/api/v1/agent/apps/register", JSON.stringify({ app: "claude-code" }), J],
        ["POST", "/api/v1/agent/enrol", JSON.stringify({ code: PAIR_CODE, name: "x" }), J],
        ["GET", "/api/v1/agent/clips", undefined, authed(x.appToken)],
        ["GET", "/api/v1/files/list", undefined, authed(x.appToken)],
      ] as const) {
        const res = await raw(r, path, { method: m, headers: { ...h }, body, host });
        expect(res.status, `${m} ${path} Host=${host}`).toBe(421);
        expect(res.text).not.toMatch(/"token"\s*:/);
      }
    }
  });

  // An empty or missing Host: Node's http.request rewrites an empty host header to the default, so it is sent on a raw
  // socket. HTTP/1.1 without a Host is refused by Node's own parser (400) before the agent's handler, so 400 or 421 are
  // both accepted; the point is that it is never served (200) and never reaches a handler.
  it("an empty or missing Host header is never served", async () => {
    const x = await readyRig(); r = x.r;
    const p = Number(port(r));
    const send = (head: string) => new Promise<string>((resolve, reject) => {
      const s = net.connect(p, "127.0.0.1", () => s.write(head));
      const c: Buffer[] = [];
      s.on("data", (d) => c.push(d));
      s.on("error", reject);
      s.on("close", () => resolve(Buffer.concat(c).toString()));
      setTimeout(() => s.destroy(), 1500);
    });
    for (const hostLine of ["Host: \r\n", ""]) {
      const out = await send(`GET /api/v1/agent/status HTTP/1.1\r\n${hostLine}Connection: close\r\n\r\n`);
      const status = Number(/^HTTP\/1\.1 (\d+)/.exec(out)?.[1]);
      expect([400, 421], JSON.stringify(hostLine)).toContain(status);
      expect(out).not.toMatch(/"token"\s*:/);
    }
  });

  it("a bad Host never reaches register, enrol, approval or core", async () => {
    r = await startRig();
    const p = port(r);
    const before = r.core.seen.length;
    expect((await raw(r, "/api/v1/agent/enrol", { method: "POST", headers: J, body: JSON.stringify({ code: PAIR_CODE, name: "x" }), host: "evil.example:" + p })).status).toBe(421);
    expect((await enrol(r)).status).toBe(201);
    r.os.approvals.length = 0;
    expect((await raw(r, "/api/v1/agent/apps/register", { method: "POST", headers: J, body: JSON.stringify({ app: "jolt" }), host: "evil.example:" + p })).status).toBe(421);
    expect(r.os.approvals).toEqual([]);
    expect(r.core.seen.slice(before).filter((s) => s.url.includes("pair")).length).toBe(1); // only the legitimate enrol
    expect([...r.creds.store.keys()].some((k) => k.startsWith("app-token:"))).toBe(false);
  });
});

describe("NT10 r2 B3: cross-origin browser requests (A: no origin is allowed by default)", () => {
  // (A) The Electron app and the CLI/MCP apps send no Origin header, or `file://` / `app://netting`. Decision recorded
  // for Grant: only the absent Origin is allowed by default; the allowlist is empty. Status 403 { code, message }.
  it("a request with any Origin is 403 on every route, before any handler", async () => {
    const x = await readyRig(); r = x.r;
    const before = r.core.seen.length;
    for (const origin of ["http://evil.example", "https://evil.example:3800", "http://127.0.0.1:" + port(r), "http://localhost:" + port(r), "null"]) {
      for (const [m, path, ct, body] of [
        ["POST", "/api/v1/agent/enrol", "text/plain", JSON.stringify({ code: PAIR_CODE, name: "x" })],
        ["POST", "/api/v1/agent/apps/register", "text/plain", JSON.stringify({ app: "jolt" })],
        ["POST", "/api/v1/agent/apps/register", "application/json", JSON.stringify({ app: "jolt" })],
        ["GET", "/api/v1/agent/status", undefined, undefined],
        ["GET", "/api/v1/agent/clips", undefined, undefined],
        ["GET", "/api/v1/files/list", undefined, undefined],
      ] as const) {
        const res = await raw(r, path, { method: m, headers: { origin, ...authed(x.appToken), ...(ct ? { "content-type": ct } : {}) }, body });
        expect(res.status, `${m} ${path} Origin=${origin}`).toBe(403);
        expect(Object.keys(JSON.parse(res.text)).sort()).toEqual(["code", "message"]);
        expect(res.headers["access-control-allow-origin"]).toBeUndefined();
      }
    }
    expect(r.core.seen.slice(before).filter((s) => s.method !== "UPGRADE")).toEqual([]);
  });

  it("the Electron origins file:// and app://netting are not an exception by default (A: they send none; Origin: null / file:// is refused)", async () => {
    const x = await readyRig(); r = x.r;
    for (const origin of ["file://", "app://netting"]) {
      expect((await raw(r, "/api/v1/agent/status", { headers: { origin } })).status, origin).toBe(403);
    }
    expect((await raw(r, "/api/v1/agent/status")).status).toBe(200); // no Origin at all: allowed
  });

  it("CORS preflight never grants: no Access-Control-Allow-* header, no 2xx", async () => {
    const x = await readyRig(); r = x.r;
    for (const origin of ["http://evil.example", "http://127.0.0.1:" + port(r)]) {
      for (const path of ["/api/v1/agent/enrol", "/api/v1/agent/apps/register", "/api/v1/files/list", "/api/v1/agent/status"]) {
        const res = await raw(r, path, { method: "OPTIONS", headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type" } });
        expect(res.status, path).toBeGreaterThanOrEqual(400);
        for (const k of Object.keys(res.headers)) expect(k).not.toMatch(/^access-control-allow/);
      }
    }
    // also without Origin: no CORS grant, ever
    const res = await raw(r, "/api/v1/agent/status", { method: "OPTIONS" });
    for (const k of Object.keys(res.headers)) expect(k).not.toMatch(/^access-control-allow/);
    expect(r.core.seen.filter((s) => s.method === "OPTIONS")).toEqual([]);
  });

  it("text/plain (a no-preflight simple request) is refused on JSON routes: 415 (A) with no Origin too", async () => {
    r = await startRig();
    const res = await raw(r, "/api/v1/agent/enrol", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ code: PAIR_CODE, name: "x" }) });
    expect(res.status).toBe(415);
    expect(r.core.seen.filter((s) => s.url.includes("pair"))).toEqual([]);
    const res2 = await raw(r, "/api/v1/agent/enrol", { method: "POST", body: JSON.stringify({ code: PAIR_CODE, name: "x" }) });
    expect(res2.status).toBe(415);
  });
});

describe("NT10 r2 N2/N3: forwarding hygiene", () => {
  it("redirects from core are not followed: agent answers 502 and the other URL gets nothing", async () => {
    const x = await readyRig(); r = x.r;
    const hits: string[] = [];
    other = http.createServer((q, s) => { hits.push(q.url! + " " + (q.headers.authorization ?? "")); s.end("x"); });
    await new Promise<void>((res) => other!.listen(0, "127.0.0.1", res));
    const target = `http://127.0.0.1:${(other.address() as any).port}/stolen`;
    // fake core 302s every forwarded call to the other server
    const orig = r.core.respond;
    r.core.respond = undefined;
    const coreSrv = (r.core as any);
    // Replace via a thin proxy core: point a second fake core that redirects.
    const redirector = http.createServer((q, s) => { s.writeHead(302, { location: target }); s.end(); });
    await new Promise<void>((res) => redirector.listen(0, "127.0.0.1", res));
    const r2 = await startRig({ coreUrl: `http://127.0.0.1:${(redirector.address() as any).port}` });
    try {
      // enrol needs pair: make the redirector answer pair properly, others 302
      redirector.removeAllListeners("request");
      redirector.on("request", (q, s) => {
        if (q.url === "/api/v1/devices/pair") { s.writeHead(201, J); return s.end(JSON.stringify({ deviceId: "[pc-1]", token: "t-" + "z".repeat(30) })); }
        if (q.url === "/api/v1/health") { s.writeHead(200, J); return s.end("{}"); }
        s.writeHead(302, { location: target }); s.end();
      });
      expect((await enrol(r2)).status).toBe(201);
      const tok = (await (await fetch(r2.url + "/api/v1/agent/apps/register", { method: "POST", headers: J, body: JSON.stringify({ app: "jolt" }) })).json()).token;
      const res = await raw(r2, "/api/v1/files/list", { headers: authed(tok) });
      expect(res.status).toBe(502);
      expect(res.headers.location).toBeUndefined();
      await new Promise((z) => setTimeout(z, 100));
      expect(hits).toEqual([]);
    } finally {
      await r2.stop();
      await new Promise((z) => redirector.close(z));
      void orig; void coreSrv;
    }
  });

  it("cookie, origin and referer are not forwarded; others still are", async () => {
    const x = await readyRig(); r = x.r;
    // Origin is refused at the door (B3), so this checks cookie and referer, and that origin never reaches core either.
    await raw(r, "/api/v1/files/list", { headers: { ...authed(x.appToken), cookie: "sid=1", referer: "http://evil.example/", "x-trace": "keep", accept: "application/json" } });
    const seen = r.core.seen.filter((s) => s.url === "/api/v1/files/list").pop()!;
    expect(seen.headers.cookie).toBeUndefined();
    expect(seen.headers.referer).toBeUndefined();
    expect(seen.headers.origin).toBeUndefined();
    expect(seen.headers["x-trace"]).toBe("keep");
    expect(seen.headers.authorization).toBe(`Bearer ${r.core.token}`);
  });
});

describe("NT10 r2 N1: re-enrol after revoke (A flow)", () => {
  // (A) flow: core answers 401 -> status core: revoked, forwarding says "enrol again" (401 core_revoked). The user gets a
  // new pairing code in core; POST /agent/enrol with it succeeds (201), replaces the device token, status becomes
  // enrolled/reachable, the link reconnects with the NEW token, and existing app tokens keep working.
  it("after revoke, a fresh /agent/enrol with a new code works and forwarding resumes with the new token", async () => {
    const x = await readyRig(); r = x.r;
    await waitFor(() => r!.core.sockets.length);
    r.core.mode = "revoked";
    expect((await raw(r, "/api/v1/files/list", { headers: authed(x.appToken) })).status).toBe(401);
    await waitFor(async () => (await (await fetch(r!.url + "/api/v1/agent/status")).json()).core === "revoked");
    const oldToken = r.core.token;
    // the fake core issues a new device token on this second pairing
    r.core.mode = "ok";
    const upgradesBefore = r.core.upgrades;
    const e = await enrol(r, { code: "[code-654321]" });
    expect(e.status).toBe(201);
    expect(r.creds.store.get("device-token")).not.toBe(oldToken);
    await waitFor(() => r!.core.upgrades > upgradesBefore);
    await waitFor(async () => (await (await fetch(r!.url + "/api/v1/agent/status")).json()).core === "reachable");
    const res = await raw(r, "/api/v1/files/list", { headers: authed(x.appToken) });
    expect(res.status).toBe(200);
    expect(r.core.seen.filter((s) => s.url === "/api/v1/files/list").pop()!.headers.authorization).toBe(`Bearer ${r.core.token}`);
  });
});
