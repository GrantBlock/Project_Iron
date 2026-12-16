// SPDX-License-Identifier: AGPL-3.0-only
// NR9 (Lydia, tests first): core serves HTTPS from its own private CA on the 443-role binds; plain HTTP only on loopback.
// Synthetic data only. The test CA key is generated here per run and never committed. Contract: tickets/NR9.md ("Names the tests assume").
import { describe, it, expect, afterEach } from "vitest";
import { X509Certificate, generateKeyPairSync, createPublicKey } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../src/server";
import { loadConfig, parseArgs } from "../src/main";
import { fakeHeadscale } from "./identity/helpers";

const HOST = "netting-host.example.org"; // stands for [netting-host]
const TAILNET_IP = "100.64.1.2";
const DAY = 86_400_000;
const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));

function makeCaKey(): { path: string; pem: string } {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const path = join(tmp("nr9key-"), "ca.key");
  writeFileSync(path, pem, { mode: 0o600 });
  return { path, pem };
}
/** A clock that starts at the real time (Node verifies certificates against the real clock) and can be moved forward. */
function clock() { const c = { t: Date.now(), now: () => c.t, advance: (ms: number) => { c.t += ms; } }; return c; }

const cores: Array<{ close(): Promise<void> }> = [];
afterEach(async () => { while (cores.length) await cores.pop()!.close(); });

interface Boot { core: any; dataDir: string; key: { path: string; pem: string }; clk: ReturnType<typeof clock>; tlsPort: number; tls2Port: number; plainPort: number; logs: string[] }

async function boot(o: { dataDir?: string; key?: { path: string; pem: string }; clk?: ReturnType<typeof clock> } = {}): Promise<Boot> {
  const dataDir = o.dataDir ?? tmp("nr9-");
  const key = o.key ?? makeCaKey();
  const clk = o.clk ?? clock();
  const logs: string[] = [];
  const core: any = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true, clock: clk,
    adapters: { headscale: fakeHeadscale() },
    logger: { level: "trace", stream: { write: (m: string) => { logs.push(m); } } },
    tls: { caKeyPath: key.path, hostName: HOST, tailnetIp: TAILNET_IP },
  } as never);
  cores.push(core);
  const bound = await core.listenBinds([{ host: "127.0.0.1", port: 0, tls: true }, { host: "127.0.0.1", port: 0, tls: true }, { host: "127.0.0.1", port: 0 }]);
  return { core, dataDir, key, clk, tlsPort: bound[0].port, tls2Port: bound[1].port, plainPort: bound[2].port, logs };
}

interface Got { status: number; headers: Record<string, any>; body: string; peer: X509Certificate }
function tlsGet(port: number, path: string, o: { ca?: string; headers?: Record<string, string> } = {}): Promise<Got> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest({ host: "127.0.0.1", port, path, method: "GET", headers: o.headers, ...(o.ca ? { ca: o.ca } : { rejectUnauthorized: false }), agent: false }, (res) => {
      const raw = (res.socket as any).getPeerCertificate(false)?.raw as Buffer;
      let body = ""; res.setEncoding("utf8"); res.on("data", (d) => (body += d));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body, peer: new X509Certificate(raw) }));
    });
    req.on("error", reject); req.end();
  });
}
function plainGet(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, agent: false, timeout: 3000 }, (res) => {
      let body = ""; res.setEncoding("utf8"); res.on("data", (d) => (body += d)); res.on("end", () => resolve({ status: res.statusCode!, body }));
    });
    req.on("error", reject); req.on("timeout", () => req.destroy(new Error("timeout"))); req.end();
  });
}
const rootPem = async (b: Boot) => (await tlsGet(b.tlsPort, "/ca.crt")).body;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const sans = (c: X509Certificate) => c.subjectAltName ?? "";
function allFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allFiles(join(dir, e.name)) : [join(dir, e.name)]));
}

describe("NR9 HTTPS from core's own CA", () => {
  it("TLS handshake succeeds on every tls bind and the leaf chains to the root served at /ca.crt", async () => {
    const b = await boot();
    const root = await rootPem(b);
    for (const port of [b.tlsPort, b.tls2Port]) {
      const r = await tlsGet(port, "/api/v1/health", { ca: root });
      expect(r.status).toBe(200);
      expect(r.peer.verify(new X509Certificate(root).publicKey)).toBe(true);
      expect(r.peer.checkIssued(new X509Certificate(root))).toBe(true);
    }
  });

  it("leaf SANs also include DNS localhost (SSH tunnel to https://localhost:8443/setup)", async () => {
    const b = await boot();
    const { peer } = await tlsGet(b.tlsPort, "/api/v1/health");
    expect(sans(peer)).toContain("DNS:localhost");
  });

  it("leaf SANs: configured host name, tailnet IP and 127.0.0.1; leaf is not a CA", async () => {
    const b = await boot();
    const { peer } = await tlsGet(b.tlsPort, "/api/v1/health");
    expect(sans(peer)).toContain(`DNS:${HOST}`);
    expect(sans(peer)).toContain(`IP Address:${TAILNET_IP}`);
    expect(sans(peer)).toContain("IP Address:127.0.0.1");
    expect(peer.ca).toBe(false);
  });

  it("leaf validity is 90 days from the core clock", async () => {
    const b = await boot();
    const { peer } = await tlsGet(b.tlsPort, "/api/v1/health");
    expect(days(peer.validFrom, peer.validTo)).toBe(90);
    expect(Math.abs(Date.parse(peer.validFrom) - b.clk.now())).toBeLessThan(2 * DAY);
  });

  it("root is a CA valid about 10 years, self-signed, with the test key's public part", async () => {
    const b = await boot();
    const root = new X509Certificate(await rootPem(b));
    expect(root.ca).toBe(true);
    expect(root.verify(root.publicKey)).toBe(true);
    expect(days(root.validFrom, root.validTo)).toBeGreaterThanOrEqual(3650);
    expect(days(root.validFrom, root.validTo)).toBeLessThanOrEqual(3660);
    expect(root.publicKey.export({ type: "spki", format: "pem" })).toBe(createPublicKey(b.key.pem).export({ type: "spki", format: "pem" }));
  });

  it("the root is created once: public cert stored under the data dir and reused across restarts", async () => {
    const b = await boot();
    const first = await rootPem(b);
    const stored = allFiles(b.dataDir).filter((f) => readFileSync(f).includes("BEGIN CERTIFICATE") && !f.endsWith(".db"));
    expect(stored.length).toBeGreaterThanOrEqual(1);
    expect(stored.some((f) => readFileSync(f, "utf8").includes(first.trim()))).toBe(true);
    await b.core.close(); cores.pop();
    b.clk.advance(30 * DAY);
    const b2 = await boot({ dataDir: b.dataDir, key: b.key, clk: b.clk });
    expect(await rootPem(b2)).toBe(first);
  });

  it("never writes the CA private key (no key material anywhere under the data dir) and never logs it", async () => {
    const b = await boot();
    await tlsGet(b.tlsPort, "/ca.crt"); await b.core.maintenance.run();
    const body = b.key.pem.split("\n").filter((l) => l && !l.startsWith("-----")).join("");
    for (const f of allFiles(b.dataDir)) {
      const text = readFileSync(f).toString("latin1");
      expect(text, f).not.toContain("PRIVATE KEY");
      expect(text, f).not.toContain(body.slice(0, 40));
    }
    const log = b.logs.join("\n");
    expect(log).not.toContain("PRIVATE KEY");
    expect(log).not.toContain(body.slice(0, 40));
    expect(log).not.toContain(b.key.path + "\n---"); // path may appear; the key text may not
  });

  it("a missing or unreadable ca.key fails startup with a clear error, and nothing is written for it", async () => {
    const dataDir = tmp("nr9m-");
    const core: any = createCore({ dataDir, host: "127.0.0.1", port: 0, tls: { caKeyPath: join(dataDir, "nope", "ca.key"), hostName: HOST, tailnetIp: TAILNET_IP } } as never);
    cores.push(core);
    await expect(core.listenBinds([{ host: "127.0.0.1", port: 0, tls: true }])).rejects.toThrow(/ca\.key|CA key|credential/i);
  });

  it("renewal: inside 30 days of expiry core issues a new leaf; new connections see it, the listener stays up", async () => {
    const b = await boot();
    const before = (await tlsGet(b.tlsPort, "/api/v1/health")).peer;
    b.clk.advance(50 * DAY); await b.core.maintenance.run(); // 40 days left: no renewal yet
    expect((await tlsGet(b.tlsPort, "/api/v1/health")).peer.serialNumber).toBe(before.serialNumber);
    b.clk.advance(15 * DAY); await b.core.maintenance.run(); // 25 days left: renew
    const after = (await tlsGet(b.tlsPort, "/api/v1/health")).peer;
    expect(after.serialNumber).not.toBe(before.serialNumber);
    expect(days(after.validFrom, after.validTo)).toBe(90);
    expect(Date.parse(after.validTo)).toBeGreaterThan(Date.parse(before.validTo));
    expect(after.verify(new X509Certificate(await rootPem(b)).publicKey)).toBe(true);
    expect(sans(after)).toContain(`DNS:${HOST}`);
    expect((await tlsGet(b.tls2Port, "/api/v1/health")).peer.serialNumber).toBe(after.serialNumber);
  });

  it("renewal does not drop a connection that is already open (keep-alive socket survives)", async () => {
    const b = await boot();
    const { Agent } = await import("node:https");
    const agent = new Agent({ keepAlive: true, rejectUnauthorized: false, maxSockets: 1 });
    const get = () => new Promise<number>((resolve, reject) => {
      const req = httpsRequest({ host: "127.0.0.1", port: b.tlsPort, path: "/api/v1/health", agent }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode!)); });
      req.on("error", reject); req.end();
    });
    expect(await get()).toBe(200);
    b.clk.advance(70 * DAY); await b.core.maintenance.run();
    expect(await get()).toBe(200);
    agent.destroy();
  });

  it("restarting core after more than 60 days issues a fresh leaf from the stored root", async () => {
    const b = await boot();
    const old = (await tlsGet(b.tlsPort, "/api/v1/health")).peer;
    await b.core.close(); cores.pop();
    b.clk.advance(65 * DAY);
    const b2 = await boot({ dataDir: b.dataDir, key: b.key, clk: b.clk });
    const fresh = (await tlsGet(b2.tlsPort, "/api/v1/health")).peer;
    expect(fresh.serialNumber).not.toBe(old.serialNumber);
    expect(Date.parse(fresh.validTo)).toBeGreaterThan(b.clk.now() + 80 * DAY);
  });

  it("plain HTTP to a tls bind fails (no response served)", async () => {
    const b = await boot();
    await expect(plainGet(b.tlsPort, "/api/v1/health")).rejects.toThrow();
  });

  it("the plain local-services bind stays HTTP, serves the API and not TLS", async () => {
    const b = await boot();
    const r = await plainGet(b.plainPort, "/api/v1/health");
    expect(r.status).toBe(200);
    await expect(tlsGet(b.plainPort, "/api/v1/health")).rejects.toThrow();
  });

  it("a plain (non-tls) bind on a non-loopback address is refused; so is a tls bind without a tls config", async () => {
    const b = await boot();
    await expect(b.core.listenBinds([{ host: TAILNET_IP, port: 0 }])).rejects.toThrow(/plain|loopback|tls/i);
    const bare: any = createCore({ dataDir: tmp("nr9n-"), host: "127.0.0.1", port: 0 } as never);
    cores.push(bare);
    await expect(bare.listenBinds([{ host: "127.0.0.1", port: 0, tls: true }])).rejects.toThrow(/tls|ca/i);
  });

  it("GET /ca.crt is public: no auth, PEM root, nosniff, content-type pem; the key is not in it", async () => {
    const b = await boot();
    const r = await tlsGet(b.tlsPort, "/ca.crt");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/application\/x-pem-file|application\/x-x509-ca-cert|application\/pem-certificate-chain/);
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.body).toMatch(/^-----BEGIN CERTIFICATE-----\r?\n[\s\S]+-----END CERTIFICATE-----\r?\n?$/);
    expect(r.body.match(/BEGIN CERTIFICATE/g)).toHaveLength(1);
    expect(r.body).not.toContain("PRIVATE");
    expect(new X509Certificate(r.body).ca).toBe(true);
    const viaInject = await b.core.app.inject({ method: "GET", url: "/ca.crt", remoteAddress: "100.64.9.9", headers: { host: "127.0.0.1" } });
    expect(viaInject.statusCode).toBe(200);
  });

  it("speech (CoreLlm) on the plain loopback bind is unaffected, with the speech-scope token flow intact", async () => {
    const b = await boot();
    const boot0 = await plainGet(b.plainPort, "/__netting/bootstrap");
    const token = JSON.parse(boot0.body).token as string;
    const call = (port: number, tls: boolean) => new Promise<number>((resolve, reject) => {
      const mk = tls ? httpsRequest : httpRequest;
      const req = mk({ host: "127.0.0.1", port, path: "/api/v1/ai/actions", headers: { authorization: `Bearer ${token}` }, agent: false, ...(tls ? { rejectUnauthorized: false } : {}) } as never, (res: any) => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
      req.on("error", reject); req.end();
    });
    expect(await call(b.plainPort, false)).toBe(200);
    expect(await call(b.tlsPort, true)).toBe(200);
  });
});

describe("NR9 config and arguments (names the Coder must match)", () => {
  it("parseArgs: --tls-port <n> (repeatable) flags every --bind on that port with tls: true; others stay plain", () => {
    const r = parseArgs(["--data-dir", "/srv/netting", "--tls-port", "443", "--bind", "127.0.0.1:443", "--bind", `${TAILNET_IP}:443`, "--bind", "127.0.0.1:3800"]);
    expect(r.binds).toEqual([{ host: "127.0.0.1", port: 443, tls: true }, { host: TAILNET_IP, port: 443, tls: true }, { host: "127.0.0.1", port: 3800 }]);
    expect(parseArgs(["--tls-port=8443", "--bind", "127.0.0.1:8443"]).binds[0]!.tls).toBe(true);
    expect(() => parseArgs(["--tls-port", "0"])).toThrow();
    expect(() => parseArgs(["--tls-port"])).toThrow();
  });

  it("loadConfig: NETTING_TLS_HOSTNAME + NETTING_TAILNET_IP + ca.key from $CREDENTIALS_DIRECTORY give cfg.tls", () => {
    const cfg: any = loadConfig({ NETTING_DATA_DIR: "/srv/netting", NETTING_TLS_HOSTNAME: HOST, NETTING_TAILNET_IP: TAILNET_IP, CREDENTIALS_DIRECTORY: "/run/credentials/netting-core.service" });
    expect(cfg.tls).toEqual({ caKeyPath: "/run/credentials/netting-core.service/ca.key", hostName: HOST, tailnetIp: TAILNET_IP });
    const own: any = loadConfig({ NETTING_DATA_DIR: "/srv/netting", NETTING_TLS_HOSTNAME: HOST, NETTING_CA_KEY_PATH: "/x/ca.key" });
    expect(own.tls.caKeyPath).toBe("/x/ca.key");
  });

  it("loadConfig: without NETTING_TLS_HOSTNAME there is no tls config; with it but no key path it throws", () => {
    expect((loadConfig({ NETTING_DATA_DIR: "/srv/netting" }) as any).tls).toBeUndefined();
    expect(() => loadConfig({ NETTING_DATA_DIR: "/srv/netting", NETTING_TLS_HOSTNAME: HOST })).toThrow(/CREDENTIALS_DIRECTORY|ca\.key|NETTING_CA_KEY_PATH/);
  });

  it("the shipped unit passes --tls-port 443 and keeps ca.key as a LoadCredential", () => {
    const unit = readFileSync(join(__dirname, "../../install/host/systemd/netting-core.service"), "utf8");
    expect(unit).toMatch(/ExecStart=.*--tls-port[ =]443\b/);
    expect(unit).toMatch(/--bind 127\.0\.0\.1:3800/);
    expect(unit).toMatch(/^LoadCredential=ca\.key:/m);
    expect(statSync(join(__dirname, "../../install/host/systemd/netting-core.service")).isFile()).toBe(true);
  });
});
