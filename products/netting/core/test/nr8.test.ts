// SPDX-License-Identifier: AGPL-3.0-only
// NR8 (tests first): POST /setup/admin creates the first admin user during --first-run, then POST /setup/complete works.
// Contract (A, see tickets/NR8.md): body { name, password }; 201 { id, name, role: "admin" } and nothing secret.
// Synthetic data only; placeholders only.
import { describe, it, expect, afterEach } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConfiguredCore, loadConfig, parseArgs } from "../src/main";
import type { Core } from "../src/server";
import { fakeHeadscale, fakeClock } from "./identity/helpers";

const cores: Core[] = [];
afterEach(async () => { while (cores.length) await cores.pop()!.close(); });
const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));

const PASSWORD = "[admin-pass]-Correct-Horse-42";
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
const body = (name = "[admin-1]", password = PASSWORD) => JSON.stringify({ name, password });
const admin = (b: Boot, o: Opts = {}) =>
  b.core.app.inject({
    method: "POST", url: "/setup/admin", remoteAddress: o.remoteAddress ?? "127.0.0.1",
    headers: { "content-type": o.contentType ?? "application/json", ...o.headers }, payload: o.payload ?? body(),
  });
const complete = (b: Boot, remoteAddress = "127.0.0.1") =>
  b.core.app.inject({ method: "POST", url: "/setup/complete", remoteAddress, headers: { "content-type": "application/json" }, payload: "{}" });
const get = (b: Boot, url: string) => b.core.app.inject({ method: "GET", url, remoteAddress: "127.0.0.1" });

async function adminRows(dataDir: string) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(dataDir, "netting.db"));
  try { return db.prepare("SELECT id, name, role FROM users").all() as { id: string; name: string; role: string }[]; } finally { db.close(); }
}

describe("NR8: POST /setup/admin creates the first admin", () => {
  it("loopback JSON POST during --first-run: 201, role admin, one user, no secret in the body", async () => {
    const b = await boot();
    const r = await admin(b);
    expect(r.statusCode).toBe(201);
    const j = JSON.parse(r.body);
    expect(j).toMatchObject({ name: "[admin-1]", role: "admin" });
    expect(typeof j.id).toBe("string");
    expect(Object.keys(j).sort()).toEqual(["id", "name", "role"]);
    expect(r.body).not.toContain(PASSWORD);
    expect(r.body).not.toMatch(/token|hash|password/i);
    expect(await adminRows(b.dataDir)).toEqual([{ id: j.id, name: "[admin-1]", role: "admin" }]);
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
    for (const headers of [
      { host: "localhost" }, { host: "127.0.0.1" }, { "x-forwarded-for": "127.0.0.1" },
      { "x-forwarded-for": "127.0.0.1", "x-real-ip": "127.0.0.1", forwarded: "for=127.0.0.1", host: "localhost" },
    ]) {
      expect((await admin(b, { remoteAddress: "100.64.0.7", headers })).statusCode).toBe(404);
    }
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("refuses a non-JSON body with 415 and creates nothing", async () => {
    const b = await boot();
    for (const ct of ["application/x-www-form-urlencoded", "text/plain", "multipart/form-data; boundary=x"]) {
      expect((await admin(b, { contentType: ct, payload: "name=a&password=b" })).statusCode).toBe(415);
    }
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("only POST exists on /setup/admin", async () => {
    const b = await boot();
    for (const m of ["GET", "PUT", "DELETE"] as const) {
      expect((await b.core.app.inject({ method: m, url: "/setup/admin", remoteAddress: "127.0.0.1" })).statusCode).toBe(404);
    }
  });

  it("a bad body (missing or empty name, missing password, not an object) is 400 and creates nothing", async () => {
    const b = await boot();
    for (const payload of [JSON.stringify({ password: PASSWORD }), JSON.stringify({ name: "  ", password: PASSWORD }),
      JSON.stringify({ name: "[admin-1]" }), "[]", "null", "{not json"]) {
      expect((await admin(b, { payload })).statusCode).toBe(400);
    }
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("a second call is 409 admin_exists and changes nothing", async () => {
    const b = await boot();
    expect((await admin(b)).statusCode).toBe(201);
    const r = await admin(b, { payload: body("[admin-2]", PASSWORD + "x") });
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

describe("NR8: password rules and hygiene", () => {
  // (A) NT03 has no password at all (users are name + role; sign-in is pairing). NR8 adds the first one: at least 12
  // characters, not equal to the name. Planner to confirm or replace the rule.
  it.each(["", "short", "12345678901", "[admin-1]"])("a weak password %j is 400 and creates nothing", async (pw) => {
    const b = await boot();
    const r = await admin(b, { payload: body("[admin-1]", pw) });
    expect(r.statusCode).toBe(400);
    if (pw.length > 3 && pw !== "[admin-1]") expect(r.body).not.toContain(pw);
    expect(await adminRows(b.dataDir)).toEqual([]);
  });

  it("a rejected weak attempt does not use up the one admin: a good password after it gives 201", async () => {
    const b = await boot();
    expect((await admin(b, { payload: body("[admin-1]", "short") })).statusCode).toBe(400);
    expect((await admin(b)).statusCode).toBe(201);
  });

  it("the password is never in the logs (success, weak, 409, 415, 404), the response or any file of dataDir (stored hashed)", async () => {
    const b = await boot();
    const weak = "weak-pass-[x]";
    await admin(b); await admin(b); await admin(b, { payload: body("[admin-1]", weak) });
    await admin(b, { contentType: "text/plain", payload: body() }); await admin(b, { remoteAddress: "192.0.2.10" });
    const all = b.logs.join("");
    expect(all.length).toBeGreaterThan(0); // the capture works
    expect(all).not.toContain(PASSWORD);
    expect(all).not.toContain(weak);
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    for (const f of walk(b.dataDir)) expect(readFileSync(f).includes(Buffer.from(PASSWORD))).toBe(false);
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

  it("afterwards /setup, /setup/admin and /setup/complete are all 404", async () => {
    const b = await boot();
    await admin(b); await complete(b);
    expect((await get(b, "/setup")).statusCode).toBe(404);
    expect((await admin(b)).statusCode).toBe(404);
    expect((await complete(b)).statusCode).toBe(404);
    expect(await adminRows(b.dataDir)).toHaveLength(1);
  });

  it("a restarted core (marker present) keeps /setup/admin 404 even with --first-run", async () => {
    const b = await boot();
    await admin(b); await complete(b);
    await b.core.close(); cores.splice(cores.indexOf(b.core), 1);
    const b2 = await boot({ dataDir: b.dataDir, tokenPath: b.tokenPath, marker: b.marker });
    expect((await admin(b2)).statusCode).toBe(404);
  });

  // Sign-in: NT03 has no password login route (sign-in is a pairing code -> device token). Until the Planner names the
  // route that checks the NR8 password, this cannot be a failing test without inventing the route.
  it.todo("the created admin can sign in through the normal login with the password (BLOCKED: no login route exists; Planner to name it)");
});

describe("NR8: GET /setup page", () => {
  it("has a create-admin form (name, password) that calls /setup/admin, and a Finish control that calls /setup/complete", async () => {
    const b = await boot();
    const r = await get(b, "/setup");
    expect(r.statusCode).toBe(200);
    const h = r.body;
    expect(h).toContain("/setup/admin");
    expect(h).toContain("/setup/complete");
    expect(h).toMatch(/<input[^>]+name=["']?name/i);
    expect(h).toMatch(/<input[^>]+type=["']?password/i);
    expect(h).toMatch(/<(button|input)[^>]*>[^<]*(finish)|(finish)[^<]*<\/button>/i);
    expect(h).toMatch(/application\/json/);          // the page sends JSON, not a form post
    expect(h).not.toMatch(/<form[^>]+method=["']?post/i); // no native form post (415 by design)
    expect(h).not.toContain(PASSWORD);
    expect(r.headers["cache-control"]).toBe("no-store");
  });
});
