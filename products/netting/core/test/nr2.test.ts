// SPDX-License-Identifier: AGPL-3.0-only
// NR2 (RUN2): setup issues the speech service its `ai`-scope token (secret file, 0600) and main.ts wires httpSpeech from
// config (ISSUES 43 part 2). Synthetic data only; placeholders only. See tickets/NR2.md for the contract.
import { describe, it, expect, afterEach } from "vitest";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../src/server";
import { loadConfig } from "../src/main";
import * as main from "../src/main";
import { fakeHeadscale, fakeClock } from "./identity/helpers";

const cores: Array<{ close(): Promise<void> }> = [];
const servers: Server[] = [];
afterEach(async () => {
  while (cores.length) await cores.pop()!.close();
  while (servers.length) await new Promise<void>((r) => servers.pop()!.close(() => r()));
});

const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));
const mode = (f: string) => statSync(f).mode & 0o777;

interface Boot { core: ReturnType<typeof createCore> & { completeSetup(): Promise<void> }; tokenPath: string; marker: string; dataDir: string; admin: string; call: (m: string, p: string, token?: string | null, body?: unknown) => Promise<{ status: number; body: any; text: string }> }

async function boot(o: { dataDir?: string; tokenPath?: string | null; marker?: string; admin?: boolean; logs?: string[] } = {}): Promise<Boot> {
  const dataDir = o.dataDir ?? tmp("nr2-");
  const tokenPath = o.tokenPath === undefined ? join(tmp("nr2s-"), "secrets", "speech-ai.token") : (o.tokenPath ?? "");
  const marker = o.marker ?? join(tmp("nr2m-"), "setup-done");
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: o.admin ?? true, firstRun: true,
    adapters: { headscale: fakeHeadscale() }, clock: fakeClock(), setupMarkerPath: marker,
    ...(tokenPath ? { speechTokenPath: tokenPath } : {}),
    ...(o.logs ? { logger: { level: "trace", stream: { write: (m: string) => { o.logs!.push(m); } } } } : {}),
  } as never) as Boot["core"];
  cores.push(core);
  await core.listen();
  const call: Boot["call"] = async (m, p, token, body) => {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await core.app.inject({ method: m as "GET", url: p.startsWith("/__") ? p : "/api/v1" + p, headers, payload: body as never, remoteAddress: "127.0.0.1" });
    let b: any; try { b = res.body ? JSON.parse(res.body) : undefined; } catch { /* text */ }
    return { status: res.statusCode, body: b, text: res.body };
  };
  const bs = o.admin === false ? undefined : (await call("GET", "/__netting/bootstrap")).body;
  return { core, tokenPath, marker, dataDir, admin: bs?.token ?? "", call };
}
const readTok = (f: string) => readFileSync(f, "utf8").trim();
const speechDevices = async (b: Boot) =>
  ((await b.call("GET", "/devices", b.admin)).body.items as any[]).filter((d) => d.name === "speech");

describe("NR2 setup issues the speech token", () => {
  it("creates nothing before setup completes, then writes the token file with mode 0600 (parent dirs created)", async () => {
    const b = await boot();
    expect(existsSync(b.tokenPath)).toBe(false);
    await b.core.completeSetup();
    expect(existsSync(b.tokenPath)).toBe(true);
    expect(lstatSync(b.tokenPath).isFile()).toBe(true);
    expect(mode(b.tokenPath)).toBe(0o600);
    expect(readTok(b.tokenPath)).toMatch(/^nt_[A-Za-z0-9_-]{40,}$/);
    expect(existsSync(b.marker)).toBe(true);
  });

  it("leaves no temp file beside the token (atomic write by rename)", async () => {
    const b = await boot();
    await b.core.completeSetup();
    const dir = b.tokenPath.slice(0, b.tokenPath.lastIndexOf("/"));
    expect(readdirSync(dir)).toEqual(["speech-ai.token"]);
  });

  it("the token belongs to one device named `speech` with scope `ai` only, and works only for ai calls", async () => {
    const b = await boot();
    await b.core.completeSetup();
    const tok = readTok(b.tokenPath);
    const devs = await speechDevices(b);
    expect(devs).toHaveLength(1);
    expect(devs[0].scopes).toEqual(["ai"]);
    expect(devs[0].revokedAt ?? null).toBeNull();
    expect((await b.call("GET", "/ai/actions", tok)).status).toBe(200);
    for (const [m, p] of [["GET", "/me"], ["GET", "/files"], ["GET", "/devices"], ["GET", "/speech/status"], ["GET", "/schedules"]] as const) {
      expect((await b.call(m, p, tok)).status, `${m} ${p}`).toBe(403);
    }
  });

  it("running completeSetup again (same core, or a restarted core with the file present) issues no second token", async () => {
    const b = await boot();
    await b.core.completeSetup();
    const first = readTok(b.tokenPath);
    await b.core.completeSetup();
    expect(readTok(b.tokenPath)).toBe(first);
    expect(await speechDevices(b)).toHaveLength(1);
    await b.core.close(); cores.pop();
    rmSync(b.marker); // a new setup run on the same data dir and the same token file
    const b2 = await boot({ dataDir: b.dataDir, tokenPath: b.tokenPath, marker: b.marker, admin: false });
    await b2.core.completeSetup();
    expect(readTok(b.tokenPath)).toBe(first);
    expect(mode(b.tokenPath)).toBe(0o600);
  });

  it("a missing file gets a fresh token, and the old speech device is revoked (one live speech device)", async () => {
    const b = await boot();
    await b.core.completeSetup();
    const old = readTok(b.tokenPath);
    rmSync(b.tokenPath);
    await b.core.completeSetup();
    const fresh = readTok(b.tokenPath);
    expect(fresh).not.toBe(old);
    expect(mode(b.tokenPath)).toBe(0o600);
    expect((await b.call("GET", "/ai/actions", old)).status).toBe(401);
    expect((await b.call("GET", "/ai/actions", fresh)).status).toBe(200);
    expect(await speechDevices(b)).toHaveLength(1);
  });

  it("an existing file with a looser mode is tightened to 0600 and its token kept", async () => {
    const b = await boot();
    await b.core.completeSetup();
    const tok = readTok(b.tokenPath);
    chmodSync(b.tokenPath, 0o644);
    await b.core.completeSetup();
    expect(mode(b.tokenPath)).toBe(0o600);
    expect(readTok(b.tokenPath)).toBe(tok);
  });

  it("a symlink at the token path is never followed: its target is untouched", async () => {
    const dir = tmp("nr2l-");
    const target = join(dir, "victim"); writeFileSync(target, "keep");
    mkdirSync(join(dir, "s"));
    const tokenPath = join(dir, "s", "speech-ai.token");
    symlinkSync(target, tokenPath);
    const b = await boot({ tokenPath });
    await b.core.completeSetup().catch(() => undefined);
    expect(readFileSync(target, "utf8")).toBe("keep");
  });

  it("revoking the `speech` device makes its token get 401 at once", async () => {
    const b = await boot();
    await b.core.completeSetup();
    const tok = readTok(b.tokenPath);
    const [dev] = await speechDevices(b);
    expect((await b.call("DELETE", `/devices/${dev.id}`, b.admin)).status).toBe(204);
    const r = await b.call("GET", "/ai/actions", tok);
    expect(r.status).toBe(401);
    expect(r.text).not.toContain(tok);
  });

  it("the token never reaches logs, stdout or stderr", async () => {
    const logs: string[] = [];
    const out: string[] = [];
    const ow = process.stdout.write.bind(process.stdout), ew = process.stderr.write.bind(process.stderr);
    process.stdout.write = ((c: unknown) => { out.push(String(c)); return true; }) as never;
    process.stderr.write = ((c: unknown) => { out.push(String(c)); return true; }) as never;
    let tok = "";
    try {
      const b = await boot({ logs });
      await b.core.completeSetup();
      tok = readTok(b.tokenPath);
      await b.call("GET", "/ai/actions", tok);
    } finally { process.stdout.write = ow; process.stderr.write = ew; }
    expect(tok).not.toBe("");
    expect(logs.join("") + out.join("")).not.toContain(tok);
    expect(logs.join("")).not.toContain(tok.slice(3, 30));
  });

  it("with no admin user, completeSetup rejects: no token file, no setup marker", async () => {
    const b = await boot({ admin: false });
    await expect(b.core.completeSetup()).rejects.toThrow();
    expect(existsSync(b.tokenPath)).toBe(false);
    expect(existsSync(b.marker)).toBe(false);
  });

  it("without speechTokenPath nothing is issued (existing setups and tests are unchanged)", async () => {
    const b = await boot({ tokenPath: null });
    await b.core.completeSetup();
    expect(existsSync(b.marker)).toBe(true);
    expect(await speechDevices(b)).toHaveLength(0);
  });
});

describe("NR2 core config: speech URL and token path", () => {
  const base = { NETTING_DATA_DIR: "/srv/netting-test" };
  it("defaults: speechUrl http://127.0.0.1:8765, speechTokenPath /etc/netting/secrets/speech-ai.token", () => {
    const c = loadConfig(base) as any;
    expect(c.speechUrl).toBe("http://127.0.0.1:8765");
    expect(c.speechTokenPath).toBe("/etc/netting/secrets/speech-ai.token");
  });
  it.each(["http://127.0.0.1:9000", "http://localhost:8765", "http://[::1]:8765", "http://127.4.5.6:8765"])("accepts loopback NETTING_SPEECH_URL %s", (u) => {
    expect((loadConfig({ ...base, NETTING_SPEECH_URL: u }) as any).speechUrl).toBe(u);
  });
  it.each(["http://100.64.0.7:8765", "http://0.0.0.0:8765", "http://[::]:8765", "http://192.0.2.1:8765", "https://speech.example.invalid", "ftp://127.0.0.1:8765",
    "http://u:p@127.0.0.1:8765", "http://127.0.0.1.evil.invalid:8765", "not a url", "127.0.0.1:8765"])("refuses NETTING_SPEECH_URL %s at load", (u) => {
    expect(() => loadConfig({ ...base, NETTING_SPEECH_URL: u })).toThrow();
  });
  it("NETTING_SPEECH_TOKEN_PATH: absolute is kept, relative is under the data dir", () => {
    expect((loadConfig({ ...base, NETTING_SPEECH_TOKEN_PATH: "/run/x/speech-ai.token" }) as any).speechTokenPath).toBe("/run/x/speech-ai.token");
    expect((loadConfig({ ...base, NETTING_SPEECH_TOKEN_PATH: "secrets/speech-ai.token" }) as any).speechTokenPath).toBe("/srv/netting-test/secrets/speech-ai.token");
  });
  it("a relative path with .. segments is refused", () => {
    expect(() => loadConfig({ ...base, NETTING_SPEECH_TOKEN_PATH: "../x/speech-ai.token" })).toThrow();
  });
});

describe("NR2 main.ts wiring", () => {
  it("createConfiguredCore(cfg, overrides) wires httpSpeech from cfg.speechUrl and passes speechTokenPath", async () => {
    const hits: string[] = [];
    const srv = createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ stt: "parakeet-tdt-0.6b-v3", tts: "kokoro-82m", vad: "silero", agent: true, gpu: null }));
    });
    servers.push(srv);
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const port = (srv.address() as { port: number }).port;
    const dataDir = tmp("nr2w-");
    const tokenPath = join(tmp("nr2ws-"), "speech-ai.token");
    const cfg = loadConfig({ NETTING_DATA_DIR: dataDir, NETTING_PORT: "0", NETTING_TEST_HOOK: "1", NETTING_SPEECH_URL: `http://127.0.0.1:${port}`, NETTING_SPEECH_TOKEN_PATH: tokenPath });
    const factory = (main as any).createConfiguredCore as (c: unknown, o?: unknown) => ReturnType<typeof createCore>;
    expect(typeof factory).toBe("function");
    const core = factory(cfg, { bootstrapAdmin: true, setupMarkerPath: join(dataDir, "marker"), adapters: { headscale: fakeHeadscale() } });
    cores.push(core);
    await core.listen();
    const bs = JSON.parse((await core.app.inject({ method: "GET", url: "/__netting/bootstrap", remoteAddress: "127.0.0.1" })).body);
    const r = await core.app.inject({ method: "GET", url: "/api/v1/speech/status", headers: { authorization: `Bearer ${bs.token}` }, remoteAddress: "127.0.0.1" });
    expect(r.statusCode).toBe(200);
    expect(JSON.parse(r.body)).toMatchObject({ stt: "parakeet-tdt-0.6b-v3", tts: "kokoro-82m" });
    expect(hits).toContain("GET /status");
    await (core as any).completeSetup();
    expect(mode(tokenPath)).toBe(0o600);
  });
  it("run() builds its core through createConfiguredCore (no second, unwired createCore call)", () => {
    const src = readFileSync(join(__dirname, "../src/main.ts"), "utf8");
    expect((src.match(/createConfiguredCore\(/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(src).toMatch(/httpSpeech\(/);
    expect((src.match(/\bcreateCore\(/g) ?? []).length).toBeLessThanOrEqual(1);
  });
});
