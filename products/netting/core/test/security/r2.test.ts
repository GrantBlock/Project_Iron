// SPDX-License-Identifier: AGPL-3.0-only
// NT15 r2 (review r1 B1 + Planner egress default-deny decision, A). Synthetic data only.
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../src/server";
import { loadConfig } from "../../src/main";
import { closeAll } from "./helpers";

afterEach(closeAll);
const dir = () => mkdtempSync(join(tmpdir(), "nt15r2-"));
const BAD = ["0x0", "0", "0.0", "000.000.000.000", "::ffff:0.0.0.0", "[::]", "::0", "", "0x00.0.0.0", "0000", "1.2.3", "300.1.1.1", "9lives", "-host", "a b", "host_name", "http://x"];
const GOOD = ["127.0.0.1", "::1", "100.64.0.1", "100.127.255.254", "localhost"];

describe("NT15 r2 B1: bind guard is an allowlist", () => {
  it.each(BAD)("createCore({host}) throws for %j", (host) => {
    expect(() => createCore({ dataDir: dir(), host, port: 0, allowedHosts: [host || "x"] } as any)).toThrow();
  });
  it.each(BAD)("loadConfig({NETTING_BIND}) throws for %j", (host) => {
    expect(() => loadConfig({ NETTING_BIND: host, NETTING_DATA_DIR: "/x" })).toThrow();
  });
  it.each(GOOD)("createCore and loadConfig accept %s", (host) => {
    expect(() => createCore({ dataDir: dir(), host, port: 0, allowedHosts: [host] } as any)).not.toThrow();
    expect(loadConfig({ NETTING_BIND: host, NETTING_DATA_DIR: "/x" }).host).toBe(host);
  });
});

describe("NT15 r2 egress default-deny through the production config path (A)", () => {
  const env = (extra: Record<string, string> = {}) => ({ NETTING_DATA_DIR: dir(), NETTING_PORT: "0", NETTING_TEST_HOOK: "1", NETTING_BIND: "127.0.0.1", ...extra });
  async function boot(e: Record<string, string | undefined>) {
    // A: no createCoreFromEnv; the production path is createCore(loadConfig(env)). bootstrapAdmin is added only for the test token.
    const core = createCore({ ...loadConfig(e), bootstrapAdmin: true } as any);
    await core.listen();
    const boot = (await core.app.inject({ method: "GET", url: "/__netting/bootstrap", headers: { host: "127.0.0.1" } })).json() as { token: string };
    const put = async (body: object) => {
      const r = await core.app.inject({ method: "PUT", url: "/api/v1/ai/config", headers: { host: "127.0.0.1", authorization: `Bearer ${boot.token}` }, payload: body as any });
      let b: any; try { b = r.json(); } catch { /* */ }
      return { status: r.statusCode, body: b };
    };
    return { core, put };
  }
  const key = "test-key-not-real";

  it("loadConfig with no env allowlist still returns egressAllowlist containing api.anthropic.com and api.openai.com", () => {
    const c = loadConfig({ NETTING_DATA_DIR: "/x" }) as any;
    expect(c.egressAllowlist).toEqual(expect.arrayContaining(["api.anthropic.com", "api.openai.com"]));
  });
  it("claude with endpoint https://evil.example -> 400 egress_denied", async () => {
    const { core, put } = await boot(env());
    try {
      const r = await put({ kind: "claude", model: "m", apiKey: key, endpoint: "https://evil.example" });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe("egress_denied");
    } finally { await core.close(); }
  });
  it("openai with an unlisted endpoint -> 400 egress_denied; listed default hosts and no endpoint -> 200", async () => {
    const { core, put } = await boot(env());
    try {
      expect((await put({ kind: "openai", model: "m", apiKey: key, endpoint: "https://evil.example/v1" })).body.code).toBe("egress_denied");
      expect((await put({ kind: "claude", model: "m", apiKey: key, endpoint: "https://api.anthropic.com" })).status).toBe(200);
      expect((await put({ kind: "openai", model: "m", apiKey: key, endpoint: "https://api.openai.com/v1" })).status).toBe(200);
      expect((await put({ kind: "claude", model: "m", apiKey: key })).status).toBe(200);
    } finally { await core.close(); }
  });
  it("kind local with a public IP -> 400 egress_denied; loopback and 100.64.0.0/10 -> 200", async () => {
    const { core, put } = await boot(env());
    try {
      for (const ep of ["http://8.8.8.8/v1", "http://100.128.0.1/v1", "http://100.63.255.255/v1", "http://192.168.1.5/v1", "https://evil.example/v1"]) {
        const r = await put({ kind: "local", model: "m", apiKey: key, endpoint: ep });
        expect(r.status, ep).toBe(400);
        expect(r.body.code, ep).toBe("egress_denied");
      }
      for (const ep of ["http://127.0.0.1:11434/v1", "http://[::1]:11434/v1", "http://100.64.0.5:11434/v1", "http://100.127.255.254/v1"]) {
        expect((await put({ kind: "local", model: "m", apiKey: key, endpoint: ep })).status, ep).toBe(200);
      }
    } finally { await core.close(); }
  });
  it("an explicit NETTING_EGRESS_ALLOWLIST is not required to deny: an empty or unset env never means allow-all", async () => {
    for (const extra of [{}, { NETTING_EGRESS_ALLOWLIST: "" }] as Record<string, string>[]) {
      const { core, put } = await boot(env(extra));
      try { expect((await put({ kind: "claude", model: "m", apiKey: key, endpoint: "https://evil.example" })).status).toBe(400); }
      finally { await core.close(); }
    }
  });
});
