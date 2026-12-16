// SPDX-License-Identifier: AGPL-3.0-only
// NR8 (tests first): POST /setup/admin creates the first admin user during --first-run, then POST /setup/complete works.
// Contract (Planner 2026-12-16, tickets/NR8.md): no passwords. Body { name }; 201 { user: { id, name, role: "admin" }, pairingCode, expiresAt }.
// The pairing code is one-time (kind "pc", hashed, never logged); sign-in is POST /api/v1/devices/pair (NT03).
// Synthetic data only; placeholders only.
import { describe, it, expect, afterEach } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createConfiguredCore, loadConfig, parseArgs } from "../src/main";
import type { Core } from "../src/server";
import { fakeHeadscale, fakeClock } from "./identity/helpers";

const cores: Core[] = [];
afterEach(async () => { while (cores.length) await cores.pop()!.close(); });
const fakeNow = Date.parse("2026-01-01T00:00:00.000Z");
const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));

interface Boot { core: Core; tokenPath: string; marker: string; dataDir: string; logs: string[] }

/** Builds core as run() does, with --first-run (default), no pre-made admin, and a captured logger. */
async function boot(o: { firstRun?: boolean; dataDir?: string; tokenPath?: string; marker?: string } = {}): Promise<Boot> {
  const dataDir = o.dataDir ?? tmp("nr8-");
  const tokenPath = o.tokenPath ?? join(tmp("nr8s-"), "speech-ai.token");
  const marker = o.marker ?? join(tmp("nr8m-"), "setup-done");
  const logs: string[] = [];
  const cfg = loadConfig({ NETTING_DATA_DIR: dataDir, NETTING_PORT: "0", NETTING_SPEECH_TOKEN_PATH: tokenPath });
  const core = createConfiguredCore(cfg, {
    firstRun: parseArgs(o.firstRun === false ? [] : ["--first-run"]).firstRun, setupMarkerPath: marker,
    clock: fakeClock(), adapters: { headscale: fakeHeadscale() },
    logger: { level: "trace", stream: { write: (m: string) => { logs.push(m); } } },
  });
  cores.push(core);
  await core.listen();
  return { core, tokenPath, marker, dataDir, logs };
}

type Opts = { remoteAddress?: string; contentType?: string; payload?: string; headers?: Record<string, string> };
const body = (name = "[admin-1]") => JSON.stringify({ name });
const admin = (b: Boot, o: Opts = {}) =>
  b.core.app.inject({
    method: "POST", url: "/setup/admin", remoteAddress: o.remoteAddress ?? "127.0.0.1",
    headers: { "content-type": o.contentType ?? "application/json", ...o.headers }, payload: o.payload ?? body(),
  });
const complete = (b: Boot, remoteAddress = "127.0.0.1") =>
  b.core.app.inject({ method: "POST", url: "/setup/complete", remoteAddress, headers: { "content-type": "application/json" }, payload: "{}" });
const codeReq = (b: Boot, o: Opts = {}) =>
  b.core.app.inject({
    method: "POST", url: "/setup/admin/code", remoteAddress: o.remoteAddress ?? "127.0.0.1",
    headers: { "content-type": o.contentType ?? "application/json", ...o.headers }, payload: o.payload ?? "{}",
  });
const pair = (b: Boot, code: string) => b.core.app.inject({ method: "POST", url: "/api/v1/devices/pair", remoteAddress: "127.0.0.1",
  headers: { "content-type": "application/json" }, payload: JSON.stringify({ code, name: "[pc-1]", kind: "pc", os: "linux" }) });
const get = (b: Boot, url: string) => b.core.app.inject({ method: "GET", url, remoteAddress: "127.0.0.1" });

async function adminRows(dataDir: string) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(dataDir, "netting.db"));
  try { return db.prepare("SELECT id, name, role FROM users").all() as { id: string; name: string; role: string }[]; } finally { db.close(); }
}

describe("NR8: POST /setup/admin creates the first admin", () => {
  it("loopback JSON POST during --first-run: 201, role admin, one user, a one-time pairing code, no token or hash", async () => {
    const b = await boot();
    const r = await admin(b);
    expect(r.statusCode).toBe(201);
    const j = JSON.parse(r.body);
    expect(Object.keys(j).sort()).toEqual(["expiresAt", "pairingCode", "user"]);
    expect(j.user).toMatchObject({ name: "[admin-1]", role: "admin" });
    expect(Object.keys(j.user).sort()).toEqual(["id", "name", "role"]);
    expect(typeof j.pairingCode).toBe("string");
    expect(j.pairingCode.length).toBeGreaterThanOrEqual(6);
    expect(Number.isNaN(Date.parse(j.expiresAt))).toBe(false);
    expect(r.body).not.toMatch(/token|hash|password/i);
    expect(await adminRows(b.dataDir)).toEqual([{ id: j.user.id, name: "[admin-1]", role: "admin" }]);
  });

  it("works over a real loopback socket (as the curl on the host would)", async () => {
    const b = await boot();
    const { url } = await b.core.listen();
    const res = await fetch(`${url}/setup/admin`, { method: "POST", headers: { "content-type": "application/json" }, body: body() });
    expect(res.status).toBe(201);
  });

  it("is not registered without --first-run", async () => {
    const b = await boot({ firstRun: false });
    expect((await admin(b)).statusCode).toBe(404);
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it.each(["192.0.2.10", "100.64.0.7", "::ffff:192.0.2.10", "fd7a:115c:a1e0::7"])("is 404 from non-loopback peer %s and creates nothing", async (ip) => {
    const b = await boot();
    expect((await admin(b, { remoteAddress: ip })).statusCode).toBe(404);
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("a forged Host or X-Forwarded-For from a tailnet peer does not make it loopback", async () => {
    const b = await boot();
    const forged: Record<string, string>[] = [
      { host: "localhost" }, { host: "127.0.0.1" }, { "x-forwarded-for": "127.0.0.1" },
      { "x-forwarded-for": "127.0.0.1", "x-real-ip": "127.0.0.1", forwarded: "for=127.0.0.1", host: "localhost" },
    ];
    for (const headers of forged) {
      expect((await admin(b, { remoteAddress: "100.64.0.7", headers })).statusCode).toBe(404);
    }
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("refuses a non-JSON body with 415 and creates nothing", async () => {
    const b = await boot();
    for (const ct of ["application/x-www-form-urlencoded", "text/plain", "multipart/form-data; boundary=x"]) {
      expect((await admin(b, { contentType: ct, payload: "name=a" })).statusCode).toBe(415);
    }
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("only POST exists on /setup/admin", async () => {
    const b = await boot();
    for (const m of ["GET", "PUT", "DELETE"] as const) {
      expect((await b.core.app.inject({ method: m, url: "/setup/admin", remoteAddress: "127.0.0.1" })).statusCode).toBe(404);
    }
  });

  it("a bad body (missing or empty name, not an object) is 400 and creates nothing", async () => {
    const b = await boot();
    for (const payload of [JSON.stringify({}), JSON.stringify({ name: "  " }), JSON.stringify({ name: "x".repeat(101) }),
      JSON.stringify({ name: 5 }), "[]", "null", "{not json"]) {
      expect((await admin(b, { payload })).statusCode).toBe(400);
    }
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("a second call is 409 admin_exists and changes nothing", async () => {
    const b = await boot();
    expect((await admin(b)).statusCode).toBe(201);
    const r = await admin(b, { payload: body("[admin-2]") });
    expect(r.statusCode).toBe(409);
    expect(JSON.parse(r.body).code).toBe("admin_exists");
    expect(await adminRows(b.dataDir)).toHaveLength(1);
  });

  it("409 admin_exists also when the admin was made earlier (a restart with --first-run still open)", async () => {
    const b = await boot();
    expect((await admin(b)).statusCode).toBe(201);
    await b.core.close(); cores.splice(cores.indexOf(b.core), 1);
    const b2 = await boot({ dataDir: b.dataDir, tokenPath: b.tokenPath, marker: b.marker });
    expect((await admin(b2, { payload: body("[admin-2]") })).statusCode).toBe(409);
    expect(await adminRows(b.dataDir)).toHaveLength(1);
  });

  it("concurrent requests create exactly one admin: one 201, the rest 409", async () => {
    const b = await boot();
    const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => admin(b, { payload: body(`[admin-${i}]`) })));
    expect(rs.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.statusCode === 409)).toHaveLength(11);
    expect(await adminRows(b.dataDir)).toHaveLength(1);
  });

  it("concurrent requests with the same name also create one", async () => {
    const b = await boot();
    const rs = await Promise.all(Array.from({ length: 6 }, () => admin(b)));
    expect(rs.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect((await adminRows(b.dataDir)).filter((u) => u.role === "admin")).toHaveLength(1);
  });
});

describe("NR8: no passwords; the pairing code is one-time and never logged", () => {
  it("a body with a password field is 400 and creates nothing", async () => {
    const b = await boot();
    expect((await admin(b, { payload: JSON.stringify({ name: "[admin-1]", password: "[admin-pass]" }) })).statusCode).toBe(400);
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("a rejected body does not use up the one admin: a good one after it gives 201", async () => {
    const b = await boot();
    expect((await admin(b, { payload: JSON.stringify({}) })).statusCode).toBe(400);
    expect((await admin(b)).statusCode).toBe(201);
  });

  it("the pairing code is never in the logs (success, 409, 415, 400, 404) or in any file of dataDir (stored hashed)", async () => {
    const b = await boot();
    const code = JSON.parse((await admin(b)).body).pairingCode as string;
    await admin(b); await admin(b, { contentType: "text/plain", payload: body() });
    await admin(b, { payload: "{}" }); await admin(b, { remoteAddress: "192.0.2.10" });
    await b.core.close(); cores.splice(cores.indexOf(b.core), 1); // flush the db files
    const all = b.logs.join("");
    expect(all.length).toBeGreaterThan(0); // the capture works
    expect(all).not.toContain(code);
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    for (const f of walk(b.dataDir)) expect(readFileSync(f).includes(Buffer.from(code))).toBe(false);
  });

  it("the code is stored like any pairing code: one hashed row, 10 minutes, kind pc, for the admin", async () => {
    const b = await boot();
    const j = JSON.parse((await admin(b)).body);
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(b.dataDir, "netting.db"));
    const rows = db.prepare("SELECT user_id, kind, code_hash, expires_at, used_at FROM pairing_codes").all() as any[];
    db.close();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: j.user.id, kind: "pc", used_at: null });
    expect(rows[0].code_hash).not.toBe(j.pairingCode);
    expect(rows[0].expires_at).toBe(j.expiresAt);
    expect(Date.parse(j.expiresAt) - fakeNow).toBe(10 * 60_000);
  });
});

describe("NR8: then POST /setup/complete, then /setup is gone", () => {
  it("after the admin exists, complete succeeds: 0600 speech token and setup-done written", async () => {
    const b = await boot();
    expect((await complete(b)).statusCode).toBe(409); // still no admin
    expect((await admin(b)).statusCode).toBe(201);
    const r = await complete(b);
    expect(r.statusCode).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ ok: true });
    expect(statSync(b.tokenPath).mode & 0o777).toBe(0o600);
    expect(readFileSync(b.tokenPath, "utf8").trim()).toMatch(/^nt_/);
    expect(existsSync(b.marker)).toBe(true);
  });

  it("afterwards (same process): /setup and /setup/admin are 404; a repeated /setup/complete is 200 and writes nothing new (NR2 r2, NR6)", async () => {
    const b = await boot();
    await admin(b); await complete(b);
    const tokenBefore = readFileSync(b.tokenPath, "utf8");
    const filesBefore = readdirSync(dirname(b.tokenPath)).sort();
    expect((await get(b, "/setup")).statusCode).toBe(404);
    expect((await admin(b)).statusCode).toBe(404);
    const again = await complete(b);
    expect(again.statusCode).toBe(200);
    expect(JSON.parse(again.body)).toEqual({ ok: true });
    expect(readFileSync(b.tokenPath, "utf8")).toBe(tokenBefore);
    expect(readdirSync(dirname(b.tokenPath)).sort()).toEqual(filesBefore);
    expect(await adminRows(b.dataDir)).toHaveLength(1);
  });

  it("after a restart without --first-run every /setup route is 404", async () => {
    const b = await boot();
    await admin(b); await complete(b);
    await b.core.close(); cores.splice(cores.indexOf(b.core), 1);
    const b2 = await boot({ firstRun: false, dataDir: b.dataDir, tokenPath: b.tokenPath, marker: b.marker });
    expect((await get(b2, "/setup")).statusCode).toBe(404);
    expect((await get(b2, "/setup/setup.js")).statusCode).toBe(404);
    expect((await admin(b2)).statusCode).toBe(404);
    expect((await codeReq(b2)).statusCode).toBe(404);
    expect((await complete(b2)).statusCode).toBe(404);
  });

  it("a restarted core (marker present) keeps /setup/admin 404 even with --first-run", async () => {
    const b = await boot();
    await admin(b); await complete(b);
    await b.core.close(); cores.splice(cores.indexOf(b.core), 1);
    const b2 = await boot({ dataDir: b.dataDir, tokenPath: b.tokenPath, marker: b.marker });
    expect((await admin(b2)).statusCode).toBe(404);
  });

  it("sign-in is the normal one: POST /api/v1/devices/pair with the shown code returns a device token whose user is the admin; the code works once", async () => {
    const b = await boot();
    const j = JSON.parse((await admin(b)).body);
    const pair = (code: string) => b.core.app.inject({ method: "POST", url: "/api/v1/devices/pair", remoteAddress: "127.0.0.1",
      headers: { "content-type": "application/json" }, payload: JSON.stringify({ code, name: "[pc-1]", kind: "pc", os: "linux" }) });
    const r = await pair(j.pairingCode);
    expect(r.statusCode).toBe(201);
    const { token } = JSON.parse(r.body);
    const me = await b.core.app.inject({ method: "GET", url: "/api/v1/me", remoteAddress: "127.0.0.1", headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(200);
    expect(JSON.parse(me.body).user).toMatchObject({ id: j.user.id, name: "[admin-1]", role: "admin" });
    expect((await pair(j.pairingCode)).statusCode).toBe(401);
  });
});

describe("NR8: GET /setup page", () => {
  it("has a create-admin form (name only) that calls /setup/admin, shows the pairing code once, and a Finish control that calls /setup/complete", async () => {
    const b = await boot();
    const r = await get(b, "/setup");
    expect(r.statusCode).toBe(200);
    const h = r.body;
    expect(h).toContain("/setup/admin");
    expect(h).toContain("/setup/complete");
    expect(h).toMatch(/<input[^>]+name=["']?name/i);
    expect(h).not.toMatch(/type=["']?password/i);
    expect(h).toMatch(/pairingCode/);
    expect(h).toMatch(/<(button|input)[^>]*>[^<]*(finish)|(finish)[^<]*<\/button>/i);
    expect(h).toMatch(/application\/json/);          // the page sends JSON, not a form post
    expect(h).not.toMatch(/<form[^>]+method=["']?post/i); // no native form post (415 by design)
    expect(r.headers["cache-control"]).toBe("no-store");
  });
});

// Planner (A) 2026-12-16: recovery when the 10-minute pairing code was missed. Draft (not yet approved by Grant).
describe("NR8: POST /setup/admin/code issues a fresh pairing code for the existing admin", () => {
  it("before the admin exists: 409 no_admin and nothing is created", async () => {
    const b = await boot();
    const r = await codeReq(b);
    expect(r.statusCode).toBe(409);
    expect(JSON.parse(r.body).code).toBe("no_admin");
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("with the admin and setup not complete: 201 { pairingCode, expiresAt }, 10 minutes, no-store, no new user", async () => {
    const b = await boot();
    const first = JSON.parse((await admin(b)).body);
    const r = await codeReq(b);
    expect(r.statusCode).toBe(201);
    const j = JSON.parse(r.body);
    expect(Object.keys(j).sort()).toEqual(["expiresAt", "pairingCode"]);
    expect(typeof j.pairingCode).toBe("string");
    expect(j.pairingCode.length).toBeGreaterThanOrEqual(6);
    expect(j.pairingCode).not.toBe(first.pairingCode);
    expect(Date.parse(j.expiresAt) - fakeNow).toBe(10 * 60_000);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).not.toMatch(/token|hash|password/i);
    expect(await adminRows(b.dataDir)).toHaveLength(1);
  });

  it("the new code pairs a device whose user is the admin, once", async () => {
    const b = await boot();
    const first = JSON.parse((await admin(b)).body);
    const j = JSON.parse((await codeReq(b)).body);
    const r = await pair(b, j.pairingCode);
    expect(r.statusCode).toBe(201);
    const { token } = JSON.parse(r.body);
    const me = await b.core.app.inject({ method: "GET", url: "/api/v1/me", remoteAddress: "127.0.0.1", headers: { authorization: `Bearer ${token}` } });
    expect(JSON.parse(me.body).user).toMatchObject({ id: first.user.id, role: "admin" });
    expect((await pair(b, j.pairingCode)).statusCode).toBe(401);
  });

  it("revokes any earlier unused code for that admin (the first and any earlier reissue), and only the newest works", async () => {
    const b = await boot();
    const first = JSON.parse((await admin(b)).body);
    const second = JSON.parse((await codeReq(b)).body);
    const third = JSON.parse((await codeReq(b)).body);
    expect((await pair(b, first.pairingCode)).statusCode).toBe(401);
    expect((await pair(b, second.pairingCode)).statusCode).toBe(401);
    expect((await pair(b, third.pairingCode)).statusCode).toBe(201);
  });

  it("an expired first code can be replaced (the Step 12 case)", async () => {
    const b = await boot();
    const first = JSON.parse((await admin(b)).body);
    const j = JSON.parse((await codeReq(b)).body);
    expect(Date.parse(j.expiresAt)).toBeGreaterThanOrEqual(Date.parse(first.expiresAt));
    expect((await pair(b, j.pairingCode)).statusCode).toBe(201);
  });

  it("is 404 from non-loopback peers, even with forged headers, and issues nothing", async () => {
    const b = await boot();
    const first = JSON.parse((await admin(b)).body);
    const forged: Record<string, string>[] = [{}, { host: "localhost" }, { "x-forwarded-for": "127.0.0.1", forwarded: "for=127.0.0.1", host: "127.0.0.1" }];
    for (const ip of ["192.0.2.10", "100.64.0.7", "::ffff:192.0.2.10", "fd7a:115c:a1e0::7"]) {
      for (const headers of forged) expect((await codeReq(b, { remoteAddress: ip, headers })).statusCode).toBe(404);
    }
    expect((await pair(b, first.pairingCode)).statusCode).toBe(201); // the first code was not revoked
  });

  it("is not registered without --first-run", async () => {
    const b = await boot({ firstRun: false });
    expect((await codeReq(b)).statusCode).toBe(404);
  });

  it("refuses a non-JSON body with 415, and only POST exists", async () => {
    const b = await boot();
    const first = JSON.parse((await admin(b)).body);
    for (const ct of ["application/x-www-form-urlencoded", "text/plain", "multipart/form-data; boundary=x"]) {
      expect((await codeReq(b, { contentType: ct, payload: "a=b" })).statusCode).toBe(415);
    }
    for (const m of ["GET", "PUT", "DELETE"] as const) {
      expect((await b.core.app.inject({ method: m, url: "/setup/admin/code", remoteAddress: "127.0.0.1" })).statusCode).toBe(404);
    }
    expect((await pair(b, first.pairingCode)).statusCode).toBe(201); // nothing above revoked it
  });

  it("is 404 after setup completes (same process) and after a restart, and issues nothing", async () => {
    const b = await boot();
    const first = JSON.parse((await admin(b)).body);
    expect((await complete(b)).statusCode).toBe(200);
    expect((await codeReq(b)).statusCode).toBe(404);
    await b.core.close(); cores.splice(cores.indexOf(b.core), 1);
    const b2 = await boot({ dataDir: b.dataDir, tokenPath: b.tokenPath, marker: b.marker });
    expect((await codeReq(b2)).statusCode).toBe(404);
    expect((await pair(b2, first.pairingCode)).statusCode).toBe(201); // the first code is still unrevoked
  });

  it("never logs the new code (or the first one)", async () => {
    const b = await boot();
    const first = JSON.parse((await admin(b)).body);
    const j = JSON.parse((await codeReq(b)).body);
    const all = b.logs.join("\n");
    expect(all).not.toContain(j.pairingCode);
    expect(all).not.toContain(first.pairingCode);
  });

  it("the code is stored hashed only (not in the database or the data dir as plain text)", async () => {
    const b = await boot();
    await admin(b);
    const j = JSON.parse((await codeReq(b)).body);
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(b.dataDir, "netting.db"));
    try {
      const rows = db.prepare("SELECT * FROM pairing_codes").all();
      expect(JSON.stringify(rows)).not.toContain(j.pairingCode);
    } finally { db.close(); }
  });
});
