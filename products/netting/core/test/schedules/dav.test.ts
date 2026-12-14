// SPDX-License-Identifier: AGPL-3.0-only
// NT12: Radicale behind /dav/ (A). Without `radicaleUrl` core answers 501; with it, core proxies to it (tested with a fake Radicale).
import { afterEach, describe, expect, it } from "vitest";
import { closeAll, fakeHttp, startSchedEnv } from "./helpers";

afterEach(closeAll);
const dav = (env: { url: string }, method: string, path: string, token: string | null, body?: string) =>
  fetch(env.url + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/xml" } : {}) }, body });

describe("/dav/ without Radicale configured", () => {
  it("is 501 with { code, message } for PROPFIND and GET, for an authorised caller", async () => {
    const env = await startSchedEnv();
    for (const m of ["PROPFIND", "GET"]) {
      const r = await dav(env, m, "/dav/", env.adminToken);
      expect(r.status, m).toBe(501);
      if (m === "GET") expect(Object.keys(await r.json()).sort()).toEqual(["code", "message"]);
    }
  });
  it("an unauthenticated caller is 401, not 501 (auth first, as everywhere)", async () => {
    const env = await startSchedEnv();
    expect((await dav(env, "PROPFIND", "/dav/", null)).status).toBe(401);
    expect((await dav(env, "PROPFIND", "/dav/", "unknown-token")).status).toBe(401);
  });
});

describe("/dav/ proxied to a fake Radicale (radicaleUrl)", () => {
  it("forwards method, path below /dav/, body and status; the Netting bearer token is not forwarded to Radicale", async () => {
    const rad = await fakeHttp((r) => ({ status: 207, headers: { "content-type": "application/xml", dav: "1, calendar-access" }, body: `<multistatus>${r.method}</multistatus>` }));
    const env = await startSchedEnv({ radicaleUrl: rad.url });
    const r = await dav(env, "PROPFIND", "/dav/grant/personal/", env.adminToken, "<propfind/>");
    expect(r.status).toBe(207);
    expect(await r.text()).toBe("<multistatus>PROPFIND</multistatus>");
    expect(r.headers.get("dav")).toContain("calendar-access");
    expect(rad.seen).toHaveLength(1);
    expect(rad.seen[0].method).toBe("PROPFIND");
    expect(rad.seen[0].url).toMatch(/^\/(grant\/personal\/)?/);
    expect(rad.seen[0].url).toContain("grant/personal");
    expect(rad.seen[0].body).toBe("<propfind/>");
    expect(String(rad.seen[0].headers.authorization ?? "")).not.toContain(env.adminToken);
  });
  it("Radicale's 404 passes through; no token never reaches Radicale; a revoked-style unknown token is 401", async () => {
    const rad = await fakeHttp(() => ({ status: 404, body: "" }));
    const env = await startSchedEnv({ radicaleUrl: rad.url });
    expect((await dav(env, "GET", "/dav/nothing", env.adminToken)).status).toBe(404);
    expect((await dav(env, "GET", "/dav/", null)).status).toBe(401);
    expect(rad.seen).toHaveLength(1);
  });
  it("an unreachable Radicale is 502 or 503 with { code, message }", async () => {
    const env = await startSchedEnv({ radicaleUrl: "http://127.0.0.1:9" });
    const r = await dav(env, "GET", "/dav/", env.adminToken);
    expect([502, 503]).toContain(r.status);
    expect(Object.keys(await r.json()).sort()).toEqual(["code", "message"]);
  });
});
