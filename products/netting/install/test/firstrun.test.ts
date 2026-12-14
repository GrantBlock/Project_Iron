// SPDX-License-Identifier: AGPL-3.0-only
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../core/src/server";

let core: ReturnType<typeof createCore> | undefined;
afterEach(async () => { await core?.close(); core = undefined; });

async function boot(firstRun?: boolean) {
  core = createCore({ dataDir: mkdtempSync(join(tmpdir(), "nt14f-")), port: 0, host: "127.0.0.1", ...(firstRun === undefined ? {} : { firstRun }) });
  await core.listen();
  return core;
}
const get = (c: ReturnType<typeof createCore>, remoteAddress: string, headers: Record<string, string> = {}) =>
  c.app.inject({ method: "GET", url: "/setup", remoteAddress, headers });

describe("NT14 first-run page D5 (loopback only)", () => {
  it("firstRun: true serves /setup as HTML to 127.0.0.1", async () => {
    const c = await boot(true);
    const res = await get(c, "127.0.0.1");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.body).toMatch(/setup/i);
  });
  it("also loopback in its other spellings (A)", async () => {
    const c = await boot(true);
    expect((await get(c, "::1")).statusCode).toBe(200);
    expect((await get(c, "::ffff:127.0.0.1")).statusCode).toBe(200);
  });
  it("is refused (403 or 404, no page) from a tailnet or any other address", async () => {
    const c = await boot(true);
    for (const addr of ["100.64.0.7", "100.127.255.1", "10.0.0.5"]) {
      const res = await get(c, addr);
      expect([403, 404], addr).toContain(res.statusCode);
      expect(res.body).not.toMatch(/<form|admin/i);
    }
  });
  it("cannot be spoofed with forwarding headers or a loopback Host header", async () => {
    const c = await boot(true);
    const res = await get(c, "100.64.0.7", { "x-forwarded-for": "127.0.0.1", "x-real-ip": "127.0.0.1", host: "127.0.0.1" });
    expect([403, 404]).toContain(res.statusCode);
  });
  it("non-GET /setup from a non-loopback address is never 2xx", async () => {
    const c = await boot(true);
    const res = await c.app.inject({ method: "POST", url: "/setup", remoteAddress: "100.64.0.7", payload: { name: "x" } });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
  });
  it("without firstRun (default or false) /setup is 404 even from loopback", async () => {
    for (const opt of [undefined, false]) {
      const c = await boot(opt);
      expect((await get(c, "127.0.0.1")).statusCode).toBe(404);
      await c.close(); core = undefined;
    }
  });
  it("the health route still works with firstRun on", async () => {
    const c = await boot(true);
    const res = await c.app.inject({ method: "GET", url: "/api/v1/health", remoteAddress: "100.64.0.7" });
    expect(res.statusCode).toBe(200);
  });
});
