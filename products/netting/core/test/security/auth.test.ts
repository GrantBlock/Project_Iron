// SPDX-License-Identifier: AGPL-3.0-only
// NT15 / NA14: 401 never retried by the client, constant-time compare, bearer token never in bodies or logs.
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createClient, createMemoryStorage } from "../../../../../packages/netting-client/src/index";
import { sha256hex } from "../../src/identity";
import { closeAll, logSink, pair, start, type Sec } from "./helpers";

afterEach(closeAll);

/** A counting fetch that routes the client's calls into core via inject. */
function countingFetch(s: Sec, host = "127.0.0.1") {
  const seen: { method: string; path: string }[] = [];
  const fn = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(String(input));
    seen.push({ method: (init.method ?? "GET").toUpperCase(), path: u.pathname });
    const headers: Record<string, string> = { host };
    new Headers(init.headers ?? {}).forEach((v, k) => (headers[k] = v));
    const res = await s.core.app.inject({ method: (init.method ?? "GET") as any, url: u.pathname + u.search, headers, payload: typeof init.body === "string" ? init.body : undefined, remoteAddress: "10.0.0.7" });
    return new Response(res.body || null, { status: res.statusCode, headers: res.headers as any });
  };
  return Object.assign(fn, { seen });
}
const mk = (f: ReturnType<typeof countingFetch>, token: string) =>
  createClient({ baseUrl: "http://127.0.0.1", token, fetch: f as any, storage: createMemoryStorage(), retries: 3 } as any);
const caught = (p: Promise<unknown>) => p.then(() => null, (e) => e as { status: number; code: string });

describe("NT15 client never retries 401 / 403 / 421 / 413 against the real core", () => {
  it("401 (unknown token): exactly one fetch, status 401, revoked fires", async () => {
    const s = await start();
    const f = countingFetch(s);
    const client = mk(f, "nt_unknown-token-synthetic");
    let revoked = 0; client.revoked.subscribe(() => revoked++);
    const e = await caught(client.request({ path: "/me", as: "json" }));
    expect(e?.status).toBe(401);
    expect(f.seen).toHaveLength(1);
    expect(revoked).toBe(1);
    // then refused locally, no further fetch
    expect((await caught(client.request({ path: "/me", as: "json" })))?.code).toBe("revoked");
    expect(f.seen).toHaveLength(1);
  });
  it("401 after a server-side revoke is not retried either", async () => {
    const s = await start();
    const dev = await pair(s, s.adminUserId);
    await s.call("DELETE", `/devices/${dev.deviceId}`, { token: s.adminToken });
    const f = countingFetch(s);
    const e = await caught(mk(f, dev.token).request({ path: "/me", as: "json" }));
    expect(e?.status).toBe(401);
    expect(f.seen).toHaveLength(1);
  });
  it("403 (missing scope): one fetch", async () => {
    const s = await start();
    const dev = await pair(s, s.adminUserId); // pc defaults carry no admin scope
    const f = countingFetch(s);
    const e = await caught(mk(f, dev.token).request({ path: "/users", as: "json" }));
    expect(e?.status).toBe(403);
    expect(f.seen).toHaveLength(1);
  });
  it("421 (wrong Host): one fetch, status 421", async () => {
    const s = await start();
    const f = countingFetch(s, "evil.example.test");
    const e = await caught(mk(f, s.adminToken).request({ path: "/me", as: "json" }));
    expect(e?.status).toBe(421);
    expect(f.seen).toHaveLength(1);
  });
  it("413 (body over cap): one fetch", async () => {
    const s = await start();
    const f = countingFetch(s);
    const e = await caught(mk(f, s.adminToken).request({ method: "POST", path: "/users", body: { name: "a".repeat(1_100_000), role: "member" } }));
    expect(e?.status).toBe(413);
    expect(f.seen).toHaveLength(1);
  });
});

describe("NT15 safeEqualHash (A: core/src/security.ts, constant-time compare of two hex digests)", () => {
  it("equal digests are true; different digests, different lengths, empty and non-hex are false and never throw", async () => {
    const { safeEqualHash } = await import("../../src/security");
    const a = sha256hex("synthetic-a"), b = sha256hex("synthetic-b");
    expect(safeEqualHash(a, a)).toBe(true);
    expect(safeEqualHash(a, b)).toBe(false);
    expect(safeEqualHash(a, a.slice(0, 62))).toBe(false);
    expect(safeEqualHash("", "")).toBe(false);
    expect(safeEqualHash(a, "zz".repeat(32))).toBe(false);
    expect(safeEqualHash(a, a.toUpperCase())).toBe(true); // hex is case-insensitive (A)
  });
  it("is implemented with crypto.timingSafeEqual and used by the token lookup (no SQL-only hash match; ISSUES 8)", () => {
    const src = readFileSync(new URL("../../src/security.ts", import.meta.url), "utf8");
    expect(src).toMatch(/timingSafeEqual/);
    const ident = readFileSync(new URL("../../src/identity.ts", import.meta.url), "utf8");
    expect(ident).toMatch(/safeEqualHash/);
  });
});

describe("NT15 bearer token never appears in error bodies or logs (NA14)", () => {
  const sink = logSink();
  it("a 401 with a bearer token: body and every log line omit the token", async () => {
    const log = logSink();
    const s = await start({ logger: { level: "trace", stream: log.stream } });
    const token = "nt_" + "leak" + "-check-" + "0123456789abcdef0123456789abcdef";
    const r = await s.call("GET", "/me", { token });
    expect(r.status).toBe(401);
    expect(r.text).not.toContain(token);
    expect(log.lines.length).toBeGreaterThan(0); // logging is on, so the check below means something
    expect(log.text()).not.toContain(token);
    expect(log.text()).not.toContain(token.slice(3));
  });
  it("a 403 with a valid token: body and logs omit the token", async () => {
    const log = logSink();
    const s = await start({ logger: { level: "trace", stream: log.stream } });
    const dev = await pair(s, s.adminUserId);
    const r = await s.call("GET", "/users", { token: dev.token });
    expect(r.status).toBe(403);
    expect(r.text).not.toContain(dev.token);
    expect(log.text()).not.toContain(dev.token);
    expect(log.text()).not.toContain(dev.token.slice(3));
  });
  it("a successful call and a pairing call also leave neither token nor pairing code in logs", async () => {
    const log = logSink();
    const s = await start({ logger: { level: "trace", stream: log.stream } });
    const c = await s.call("POST", "/pairing-codes", { token: s.adminToken, body: { kind: "pc", userId: s.adminUserId } });
    const p = await s.call("POST", "/devices/pair", { body: { code: c.body.code, name: "[pc-1]", kind: "pc", os: "linux" } });
    await s.call("GET", "/me", { token: p.body.token });
    const all = log.text();
    for (const secret of [s.adminToken, p.body.token, c.body.code]) expect(all).not.toContain(secret);
  });
  it("a malformed Authorization header value is not echoed in the body or logs", async () => {
    const log = logSink();
    const s = await start({ logger: { level: "trace", stream: log.stream } });
    const weird = "Basic " + "c3ludGhldGljOnBhc3N3b3Jk";
    const res = await s.core.app.inject({ method: "GET", url: "/api/v1/me", headers: { host: "127.0.0.1", authorization: weird } });
    expect(res.statusCode).toBe(401);
    expect(res.body).not.toContain("c3ludGhldGlj");
    expect(log.text()).not.toContain("c3ludGhldGlj");
  });
  it("tokens are never accepted in a query string (A: ?token= is ignored, 401)", async () => {
    const s = await start();
    expect((await s.call("GET", `/me?token=${s.adminToken}&access_token=${s.adminToken}`)).status).toBe(401);
  });
  void sink;
});
