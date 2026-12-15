// SPDX-License-Identifier: AGPL-3.0-only
// NR2 r2 (Planner must-fixes): the production first-run completion path (POST /setup/complete) issues the speech token;
// issueServiceDevice touches only the host's own service device; NETTING_SPEECH_TOKEN_PATH refuses `..` everywhere.
// Synthetic data only; placeholders only.
import { describe, it, expect, afterEach } from "vitest";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConfiguredCore, loadConfig, parseArgs } from "../src/main";
import type { Core } from "../src/server";
import { fakeHeadscale, fakeClock } from "./identity/helpers";

const cores: Core[] = [];
afterEach(async () => { while (cores.length) await cores.pop()!.close(); });

const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));
const readTok = (f: string) => readFileSync(f, "utf8").trim();

interface Boot { core: Core; tokenPath: string; marker: string; dataDir: string; admin: string; url: string }

/** Builds core the way run() does (loadConfig -> createConfiguredCore with --first-run), plus a test-hook admin. */
async function boot(o: { firstRun?: boolean; admin?: boolean; dataDir?: string; tokenPath?: string; marker?: string } = {}): Promise<Boot> {
  const dataDir = o.dataDir ?? tmp("nr2r2-");
  const tokenPath = o.tokenPath ?? join(tmp("nr2r2s-"), "speech-ai.token");
  const marker = o.marker ?? join(tmp("nr2r2m-"), "setup-done");
  const argv = o.firstRun === false ? [] : ["--first-run"];
  const cfg = loadConfig({ NETTING_DATA_DIR: dataDir, NETTING_PORT: "0", NETTING_TEST_HOOK: "1", NETTING_SPEECH_TOKEN_PATH: tokenPath });
  const core = createConfiguredCore(cfg, {
    firstRun: parseArgs(argv).firstRun, bootstrapAdmin: o.admin ?? true, setupMarkerPath: marker,
    clock: fakeClock(), adapters: { headscale: fakeHeadscale() },
  });
  cores.push(core);
  const { url } = await core.listen();
  let admin = "";
  if (o.admin !== false) admin = JSON.parse((await core.app.inject({ method: "GET", url: "/__netting/bootstrap", remoteAddress: "127.0.0.1" })).body).token;
  return { core, tokenPath, marker, dataDir, admin, url };
}

const complete = (b: Boot, o: { remoteAddress?: string; contentType?: string; payload?: string } = {}) =>
  b.core.app.inject({
    method: "POST", url: "/setup/complete", remoteAddress: o.remoteAddress ?? "127.0.0.1",
    headers: { "content-type": o.contentType ?? "application/json" }, payload: o.payload ?? "{}",
  });
const api = async (b: Boot, m: string, p: string, token: string, body?: unknown) => {
  const r = await b.core.app.inject({ method: m as "GET", url: "/api/v1" + p, remoteAddress: "127.0.0.1", headers: { authorization: `Bearer ${token}` }, payload: body as never });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : undefined };
};

describe("NR2 r2: POST /setup/complete is the production path to completeSetup", () => {
  it("loopback POST during --first-run writes the 0600 token and the marker; the token works for ai only", async () => {
    const b = await boot();
    expect(existsSync(b.tokenPath)).toBe(false);
    const r = await complete(b);
    expect(r.statusCode).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ ok: true });
    expect(statSync(b.tokenPath).mode & 0o777).toBe(0o600);
    const tok = readTok(b.tokenPath);
    expect(tok).toMatch(/^nt_/);
    expect(r.body).not.toContain(tok);
    expect(existsSync(b.marker)).toBe(true);
    expect((await api(b, "GET", "/ai/actions", tok)).status).toBe(200);
    expect((await api(b, "GET", "/me", tok)).status).toBe(403);
    expect((await b.core.app.inject({ method: "GET", url: "/setup", remoteAddress: "127.0.0.1" })).statusCode).toBe(404);
  });

  it("works over a real loopback socket too (as the wizard on the host would call it)", async () => {
    const b = await boot();
    const res = await fetch(`${b.url}/setup/complete`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(res.status).toBe(200);
    expect(existsSync(b.tokenPath)).toBe(true);
  });

  it("is idempotent: a second POST is 200, keeps the same token, and issues no new one", async () => {
    const b = await boot();
    expect((await complete(b)).statusCode).toBe(200);
    const tok = readTok(b.tokenPath);
    expect((await complete(b)).statusCode).toBe(200);
    expect(readTok(b.tokenPath)).toBe(tok);
    expect((await api(b, "GET", "/ai/actions", tok)).status).toBe(200);
    const live = ((await api(b, "GET", "/devices", b.admin)).body.items as any[]).filter((d) => d.name === "speech" && !d.revokedAt);
    expect(live).toHaveLength(1);
  });

  it("with no admin user it is 409: no token file, no marker", async () => {
    const b = await boot({ admin: false });
    const r = await complete(b);
    expect(r.statusCode).toBe(409);
    expect(JSON.parse(r.body).code).toBe("no_admin");
    expect(existsSync(b.tokenPath)).toBe(false);
    expect(existsSync(b.marker)).toBe(false);
  });

  it.each(["192.0.2.10", "100.64.0.7", "::ffff:192.0.2.10"])("is 404 from non-loopback peer %s and writes nothing", async (ip) => {
    const b = await boot();
    expect((await complete(b, { remoteAddress: ip })).statusCode).toBe(404);
    expect(existsSync(b.tokenPath)).toBe(false);
    expect(existsSync(b.marker)).toBe(false);
  });

  it("is not registered without --first-run", async () => {
    const b = await boot({ firstRun: false });
    expect((await complete(b)).statusCode).toBe(404);
    expect(existsSync(b.tokenPath)).toBe(false);
    expect(existsSync(b.marker)).toBe(false);
  });

  it("refuses a non-JSON body (a cross-site HTML form cannot trigger it)", async () => {
    const b = await boot();
    for (const ct of ["application/x-www-form-urlencoded", "text/plain", "multipart/form-data; boundary=x"]) {
      const r = await complete(b, { contentType: ct, payload: "a=1" });
      expect(r.statusCode).toBeGreaterThanOrEqual(400);
      expect(r.statusCode).not.toBe(404);
    }
    expect(existsSync(b.tokenPath)).toBe(false);
    expect(existsSync(b.marker)).toBe(false);
  });

  it("only GET /setup and POST /setup/complete exist; other methods are refused", async () => {
    const b = await boot();
    for (const m of ["GET", "PUT", "DELETE"] as const) {
      const r = await b.core.app.inject({ method: m, url: "/setup/complete", remoteAddress: "127.0.0.1" });
      expect(r.statusCode).toBe(404);
    }
    expect(existsSync(b.marker)).toBe(false);
  });

  it("a failure (token path is a directory) is 500 without paths, and no marker is written", async () => {
    const dir = tmp("nr2r2d-");
    const b = await boot({ tokenPath: dir });
    const r = await complete(b);
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain(dir);
    expect(existsSync(b.marker)).toBe(false);
  });

  it("after completion a restarted core without --first-run answers 404 and keeps the token", async () => {
    const b = await boot();
    expect((await complete(b)).statusCode).toBe(200);
    const tok = readTok(b.tokenPath);
    await b.core.close(); cores.splice(cores.indexOf(b.core), 1);
    const b2 = await boot({ firstRun: false, dataDir: b.dataDir, tokenPath: b.tokenPath, marker: b.marker });
    expect((await complete(b2)).statusCode).toBe(404);
    expect(readTok(b.tokenPath)).toBe(tok);
  });
});

describe("NR2 r2: issueServiceDevice matches only the host's own service device", () => {
  it("an admin host device renamed `speech` is not rewritten: its scopes and token are kept", async () => {
    const b = await boot();
    const own = ((await api(b, "GET", "/devices", b.admin)).body.items as any[]).find((d) => d.name === "[bootstrap]");
    expect((await api(b, "PATCH", `/devices/${own.id}`, b.admin, { name: "speech" })).status).toBe(200);
    expect((await complete(b)).statusCode).toBe(200);
    expect((await api(b, "GET", "/me", b.admin)).status).toBe(200); // bootstrap token not revoked
    const items = (await api(b, "GET", "/devices", b.admin)).body.items as any[];
    const renamed = items.find((d) => d.id === own.id);
    expect(renamed.scopes).toEqual(own.scopes);
    expect(renamed.revokedAt ?? null).toBeNull();
    const service = items.filter((d) => d.name === "speech" && d.id !== own.id && !d.revokedAt);
    expect(service).toHaveLength(1);
    expect(service[0].scopes).toEqual(["ai"]);
    expect(service[0].capabilities).toEqual(["netting-service:speech"]);
    expect((await api(b, "GET", "/ai/actions", readTok(b.tokenPath))).status).toBe(200);
  });

  it("a member's device named `speech` is not touched", async () => {
    const b = await boot();
    const m = await api(b, "POST", "/users", b.admin, { name: "[member]", role: "member" });
    expect(m.status).toBe(201);
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(b.dataDir, "netting.db"));
    db.prepare(`INSERT INTO devices (id, user_id, name, kind, os, headscale_node_id, tags, capabilities, scopes, paired_at)
      VALUES ('dev-member-speech', ?, 'speech', 'host', 'linux', 'pending-x', '["tag:host"]', '[]', '["files"]', '2026-01-01T00:00:00.000Z')`).run(m.body.id);
    db.close();
    expect((await complete(b)).statusCode).toBe(200);
    const items = (await api(b, "GET", "/devices", b.admin)).body.items as any[];
    const theirs = items.find((d) => d.id === "dev-member-speech");
    expect(theirs.scopes).toEqual(["files"]);
    expect(theirs.revokedAt ?? null).toBeNull();
  });

  it("the service device is still found after an admin renames it: a missing file rotates it, no second device", async () => {
    const b = await boot();
    await b.core.completeSetup();
    const first = readTok(b.tokenPath);
    const svc = ((await api(b, "GET", "/devices", b.admin)).body.items as any[]).find((d) => d.name === "speech");
    expect((await api(b, "PATCH", `/devices/${svc.id}`, b.admin, { name: "[renamed]" })).status).toBe(200);
    const { rmSync } = await import("node:fs");
    rmSync(b.tokenPath);
    await b.core.completeSetup();
    const second = readTok(b.tokenPath);
    expect(second).not.toBe(first);
    expect((await api(b, "GET", "/ai/actions", first)).status).toBe(401);
    expect((await api(b, "GET", "/ai/actions", second)).status).toBe(200);
    const live = ((await api(b, "GET", "/devices", b.admin)).body.items as any[]).filter((d) => d.capabilities?.includes("netting-service:speech") && !d.revokedAt);
    expect(live.map((d) => d.id)).toEqual([svc.id]);
  });
});

describe("NR2 r2: NETTING_SPEECH_TOKEN_PATH refuses .. segments", () => {
  const base = { NETTING_DATA_DIR: "/srv/netting-test" };
  it.each(["/var/lib/netting/../etc/speech-ai.token", "/var/lib/../../x", "/a/b/..", "secrets/../../x", "..", "/var/lib/netting\\..\\x"])("refuses %s", (p) => {
    expect(() => loadConfig({ ...base, NETTING_SPEECH_TOKEN_PATH: p })).toThrow(/\.\./);
  });
  it("refuses a NUL byte", () => {
    expect(() => loadConfig({ ...base, NETTING_SPEECH_TOKEN_PATH: "/var/lib/netting/x\0y" })).toThrow();
  });
  it.each(["/var/lib/netting/speech-ai.token", "/run/x/..speech-ai.token", "/run/x/speech..token"])("keeps the absolute path %s", (p) => {
    expect(loadConfig({ ...base, NETTING_SPEECH_TOKEN_PATH: p }).speechTokenPath).toBe(p);
  });
});
