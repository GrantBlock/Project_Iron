// SPDX-License-Identifier: AGPL-3.0-only
// NT06 r2 (review r1 B1, B2). Synthetic data only. See TEST-CONTRACT.md "NT06 r2".
import { describe, it, expect, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { startFilesEnv, closeAll, member, createOk, put, sha, PART, DAY, type FEnv } from "./helpers";

afterEach(closeAll);

const INLINE_OK = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/plain"];
const ct = (r: { headers: Record<string, any> }) => String(r.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
const disp = (r: { headers: Record<string, any> }) => String(r.headers["content-disposition"] ?? "").toLowerCase();

function dirSize(d: string): number {
  let n = 0;
  try { for (const e of readdirSync(d)) { const p = join(d, e); const s = statSync(p); n += s.isDirectory() ? dirSize(p) : s.size; } } catch { /* none */ }
  return n;
}
const maint = (env: FEnv) => env.core.maintenance.run();
const openUp = (env: FEnv, token: string, size: number, path: string, data?: Buffer) =>
  env.req("POST", "/uploads", { token, headers: { "idempotency-key": randomUUID() }, json: { targetPath: path, size, sha256: sha(data ?? Buffer.alloc(size)) } });

/** Every read path must carry the safe headers. */
function expectSafe(r: any, name: string) {
  expect(r.headers["x-content-type-options"], name).toBe("nosniff");
  expect(String(r.headers["content-security-policy"] ?? ""), name).toContain("sandbox");
  const inline = INLINE_OK.includes(ct(r));
  if (!inline) expect(disp(r), name).toContain("attachment");
  expect(["text/html", "application/xhtml+xml", "image/svg+xml", "text/xml", "application/xml", "text/javascript", "application/javascript"].includes(ct(r)) && !disp(r).includes("attachment"), `${name} active type served inline`).toBe(false);
}

describe("NT06 r2 B1: safe downloads (A: inline only for png, jpeg, gif, webp, pdf, text/plain)", () => {
  const names = ["a.html", "b.svg", "c.xml", "d.js", "e.xhtml", "f.unknownext", "g.txt", "h.png", "i.pdf"];
  it("GET /files/{id} (full and Range) always sends nosniff + CSP sandbox; non-allowlisted types are attachment", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    for (const n of names) {
      const it = await createOk(env, m.token, n, "<script>alert(1)</script>");
      expectSafe(await env.req("GET", `/files/${it.id}`, { token: m.token }), n);
      const rg = await env.req("GET", `/files/${it.id}`, { token: m.token, headers: { range: "bytes=0-3" } });
      expect(rg.status).toBe(206); expectSafe(rg, `${n} range`);
    }
  });
  it("an uploaded .html and .svg are never served as text/html or image/svg+xml inline", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    for (const [n, body] of [["page.html", "<html><script>1</script></html>"], ["pic.svg", "<svg onload='1'/>"]] as const) {
      const it = await createOk(env, m.token, n, body);
      const r = await env.req("GET", `/files/${it.id}`, { token: m.token });
      expect(r.status).toBe(200);
      if (["text/html", "image/svg+xml"].includes(ct(r))) expect(disp(r)).toContain("attachment");
      expectSafe(r, n);
      const b = Buffer.from(body);
      const u = (await openUp(env, m.token, b.length, `up/${n}`, b)).body;
      expect((await env.req("PUT", `/uploads/${u.id}/parts/1`, { token: m.token, data: b })).status).toBe(200);
      const c = await env.req("POST", `/uploads/${u.id}/complete`, { token: m.token, json: { sha256: sha(b) } });
      expect([200, 201]).toContain(c.status);
      expectSafe(await env.req("GET", `/files/${c.body.id}`, { token: m.token }), `upload ${n}`);
    }
  });
  it("by-path and version-restore reads are safe too; allowlisted text/plain stays usable", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const it = await createOk(env, m.token, "x.html", "<b>v1</b>");
    expect((await put(env, m.token, it.id, 1, "<b>v2</b>")).status).toBe(200);
    expectSafe(await env.req("GET", `/files/${it.id}`, { token: m.token }), "after put");
    const rs = await env.req("POST", `/files/${it.id}/versions/1/restore`, { token: m.token });
    expect(rs.status).toBe(200);
    const after = await env.req("GET", `/files/${it.id}`, { token: m.token });
    expect(after.raw.toString()).toBe("<b>v1</b>"); expectSafe(after, "restored");
    const bp = await env.req("GET", "/files/by-path?path=x.html", { token: m.token });
    expect(bp.status).toBe(200);
    if (bp.raw.length && !bp.body) expectSafe(bp, "by-path bytes"); else expect(bp.headers["x-content-type-options"]).toBe("nosniff");
    const t = await createOk(env, m.token, "n.txt", "plain");
    const tr = await env.req("GET", `/files/${t.id}`, { token: m.token });
    expect(tr.raw.toString()).toBe("plain"); expect(tr.headers["x-content-type-options"]).toBe("nosniff");
  });
});

describe("NT06 r2 B2: abandoned uploads, quota reservation, open-upload cap", () => {
  it("an open upload older than 24 h (A) is removed by maintenance, its parts are freed; younger ones stay", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    const big = Buffer.alloc(PART, 7);
    const old = (await openUp(env, m.token, PART + 10, "old.bin")).body;
    expect((await env.req("PUT", `/uploads/${old.id}/parts/1`, { token: m.token, data: big })).status).toBe(200);
    const before = dirSize(env.dataDir);
    expect(before).toBeGreaterThanOrEqual(PART);
    env.clock.advance(12 * DAY / 24);
    const young = (await openUp(env, m.token, PART + 10, "young.bin")).body;
    expect((await env.req("PUT", `/uploads/${young.id}/parts/1`, { token: m.token, data: big })).status).toBe(200);
    env.clock.advance(12 * DAY / 24 - 1); // old is 24 h - 1 ms
    await maint(env);
    expect((await env.req("PUT", `/uploads/${old.id}/parts/1`, { token: m.token, data: big })).status).toBe(200);
    env.clock.advance(1); // old is 24 h
    await maint(env);
    const after = dirSize(env.dataDir);
    expect(after).toBeLessThan(before + PART); // old part freed (young part added)
    expect(after).toBeGreaterThanOrEqual(PART); // young part still there
    expect([404, 410]).toContain((await env.req("PUT", `/uploads/${old.id}/parts/2`, { token: m.token, data: Buffer.alloc(10) })).status);
    expect([404, 410, 409]).toContain((await env.req("POST", `/uploads/${old.id}/complete`, { token: m.token, json: { sha256: sha(Buffer.alloc(PART + 10)) } })).status);
    expect((await env.req("PUT", `/uploads/${young.id}/parts/2`, { token: m.token, data: Buffer.alloc(10) })).status).toBe(200);
    env.clock.advance(DAY);
    await maint(env);
    expect(dirSize(env.dataDir)).toBeLessThan(PART);
  });
  it("open uploads count against quota: declared size is reserved at POST /uploads -> 413 quota_exceeded when it does not fit; freed after expiry", async () => {
    const env = await startFilesEnv({ defaultQuotaBytes: 100 });
    const m = await member(env, "[member-1]");
    expect((await openUp(env, m.token, 60, "a.bin")).status).toBe(201);
    const r = await openUp(env, m.token, 60, "b.bin");
    expect(r.status).toBe(413); expect(r.body.code).toBe("quota_exceeded");
    expect((await openUp(env, m.token, 40, "c.bin")).status).toBe(201);
    const other = await member(env, "[member-2]");
    expect((await openUp(env, other.token, 60, "a.bin")).status).toBe(201); // per user
    env.clock.advance(DAY);
    await maint(env);
    expect((await openUp(env, m.token, 60, "d.bin")).status).toBe(201);
  });
  it("max 20 open uploads per user (A): the 21st is 429; other users unaffected; expiry frees slots", async () => {
    const env = await startFilesEnv();
    const m = await member(env, "[member-1]");
    for (let i = 0; i < 20; i++) expect((await openUp(env, m.token, 1, `u${i}.bin`)).status).toBe(201);
    expect((await openUp(env, m.token, 1, "u20.bin")).status).toBe(429);
    const other = await member(env, "[member-2]");
    expect((await openUp(env, other.token, 1, "u0.bin")).status).toBe(201);
    env.clock.advance(DAY);
    await maint(env);
    expect((await openUp(env, m.token, 1, "again.bin")).status).toBe(201);
  });
});
