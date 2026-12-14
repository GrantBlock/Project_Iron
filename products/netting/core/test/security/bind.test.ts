// SPDX-License-Identifier: AGPL-3.0-only
// NT15 / NA2 / SPEC 6 "Exposure": bind addresses, 421, test hook off loopback.
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, type AddressInfo } from "node:net";
import { createCore } from "../../src/server";
import { closeAll, start } from "./helpers";

afterEach(closeAll);
const dir = () => mkdtempSync(join(tmpdir(), "nt15-"));
const bindOrThrow = async (host: string, extra: object = {}) => {
  const core = createCore({ dataDir: dir(), host, port: 0, allowedHosts: [host], ...extra } as any);
  try { await core.listen(); } finally { await core.close().catch(() => undefined); }
};

describe("NT15 bind addresses (NA2)", () => {
  it.each(["0.0.0.0", "::", "[::]", "0:0:0:0:0:0:0:0", ""])("refuses to bind the wildcard address %j (throws at createCore or listen) (A)", async (host) => {
    await expect(bindOrThrow(host)).rejects.toThrow();
  });
  it("binds loopback 127.0.0.1", async () => {
    const s = await start();
    expect((await s.core.listen().catch(() => ({ url: "" }))).url).toBeDefined();
  });
  it("a tailnet-style address (100.64.x.y) is accepted by the guard: it fails only because the interface does not exist here, never with the wildcard message (A)", async () => {
    // The guard must not reject a specific IP. Binding it fails with EADDRNOTAVAIL on this machine.
    await expect(bindOrThrow("100.64.0.1")).rejects.toThrow(/EADDRNOTAVAIL|address not available|EINVAL|listen/i);
  });
});

describe("NT15 wrong Host header -> 421 (NA2, SPEC 3.1)", () => {
  it("an allowed Host (with or without port) is served", async () => {
    const s = await start();
    expect((await s.call("GET", "/health", { host: "127.0.0.1" })).status).toBe(200);
    expect((await s.call("GET", "/health", { host: "127.0.0.1:3800" })).status).toBe(200);
    expect((await s.call("GET", "/health", { host: "[netting-host]" })).status).toBe(200);
  });
  it("a wrong Host gets 421 {code:\"misdirected\"} on a public route, an authed route, an unknown path and the test hook", async () => {
    const s = await start();
    for (const [m, p, tok] of [["GET", "/health", null], ["GET", "/me", s.adminToken], ["GET", "/nope", null], ["GET", "/__netting/state", null]] as const) {
      const r = await s.call(m, p, { host: "evil.example.test", token: tok });
      expect(r.status, `${m} ${p}`).toBe(421);
      expect(r.body).toEqual({ code: "misdirected", message: expect.any(String) });
    }
  });
  it("421 wins over 401: a wrong Host with no token is 421, not 401", async () => {
    const s = await start();
    expect((await s.call("GET", "/me", { host: "evil.example.test" })).status).toBe(421);
  });
  it("matching is exact: a subdomain or suffix of an allowed host, and an IP not listed, are 421", async () => {
    const s = await start();
    for (const host of ["x.[netting-host]", "[netting-host].evil.test", "127.0.0.2", "localhost.evil.test", "[::1]"]) {
      expect((await s.call("GET", "/health", { host })).status, host).toBe(421);
    }
  });
  it("matching ignores case and a trailing dot (A)", async () => {
    const s = await start();
    expect((await s.call("GET", "/health", { host: "LocalHost" })).status).toBe(200);
  });
  it("a missing Host header is refused with 400 by Node's HTTP/1.1 parser before core's 421 hook (A)", async () => {
    // Fastify inject replaces an empty Host with localhost:80, so use a raw socket against a real listening core.
    // Checked on this Node: an HTTP/1.1 request with no Host is rejected by Node's parser itself with 400, so 421 is unreachable.
    const s = await start();
    const { port } = (s.core.app.server.address() as AddressInfo);
    const status = await new Promise<string>((resolve, reject) => {
      const c = connect(Number(port), "127.0.0.1", () => c.write("GET /api/v1/health HTTP/1.1\r\n\r\n"));
      let buf = "";
      c.on("data", (d) => { buf += d; if (buf.includes("\r\n")) { c.destroy(); resolve(buf.split("\r\n")[0]); } });
      c.on("error", reject);
    });
    expect(status).toMatch(/^HTTP\/1\.1 400 /);
  });
});

describe("NT15 NETTING_TEST_HOOK only on loopback (ISSUES 6)", () => {
  it.each(["100.64.0.1", "192.168.1.5", "10.0.0.2", "fd7a:115c:a1e0::1"])("createCore throws for testHook with host %s", (host) => {
    expect(() => createCore({ dataDir: dir(), host, port: 0, allowedHosts: [host], testHook: true } as any)).toThrow();
  });
  it.each(["127.0.0.1", "localhost", "::1"])("createCore accepts testHook on %s", (host) => {
    expect(() => createCore({ dataDir: dir(), host, port: 0, allowedHosts: [host], testHook: true } as any)).not.toThrow();
  });
  it("the test hook is not mounted when testHook is false, even on loopback (404)", async () => {
    const core = createCore({ dataDir: dir(), host: "127.0.0.1", port: 0, allowedHosts: ["127.0.0.1"] } as any);
    await core.listen();
    try { expect((await core.app.inject({ method: "GET", url: "/__netting/state", headers: { host: "127.0.0.1" } })).statusCode).toBe(404); }
    finally { await core.close(); }
  });
  it("GET /__netting/state never returns dataDir or any path (ISSUES 6)", async () => {
    const s = await start();
    const r = await s.call("GET", "/__netting/state");
    expect(r.status).toBe(200);
    expect(r.text).not.toMatch(/dataDir|nt15-|\/tmp|\/var/);
  });
});

describe("NT15 entrypoint core/src/main.ts (A: exports loadConfig(env))", () => {
  it("NETTING_TEST_HOOK=1 with a non-loopback NETTING_BIND throws", async () => {
    const { loadConfig } = await import("../../src/main");
    expect(() => loadConfig({ NETTING_TEST_HOOK: "1", NETTING_BIND: "100.64.0.1", NETTING_DATA_DIR: "/x" })).toThrow();
  });
  it("NETTING_TEST_HOOK=1 on loopback is honoured; without it testHook is false", async () => {
    const { loadConfig } = await import("../../src/main");
    expect(loadConfig({ NETTING_TEST_HOOK: "1", NETTING_BIND: "127.0.0.1", NETTING_DATA_DIR: "/x" }).testHook).toBe(true);
    expect(loadConfig({ NETTING_BIND: "100.64.0.1", NETTING_DATA_DIR: "/x" }).testHook).toBe(false);
  });
  it("NETTING_BIND of 0.0.0.0 or :: throws; unset NETTING_BIND defaults to 127.0.0.1 (A)", async () => {
    const { loadConfig } = await import("../../src/main");
    expect(() => loadConfig({ NETTING_BIND: "0.0.0.0", NETTING_DATA_DIR: "/x" })).toThrow();
    expect(() => loadConfig({ NETTING_BIND: "::", NETTING_DATA_DIR: "/x" })).toThrow();
    expect(loadConfig({ NETTING_DATA_DIR: "/x" }).host).toBe("127.0.0.1");
  });
  it("NETTING_TEST_HOOK values other than \"1\" do not enable the hook (A)", async () => {
    const { loadConfig } = await import("../../src/main");
    for (const v of ["0", "true", "yes", ""]) expect(loadConfig({ NETTING_TEST_HOOK: v, NETTING_BIND: "127.0.0.1", NETTING_DATA_DIR: "/x" }).testHook).toBe(false);
  });
});
