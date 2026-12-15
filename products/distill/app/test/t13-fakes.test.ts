// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startFakeNetting, type FakeNetting } from "./fake-netting";

// T13 (Lydia): the fake Netting server answers CORS, because the web build calls the host from a page of another origin (the Hoard stub). Test support, green from the
// start (test/T13-CONTRACT.md "Fakes").
let host: FakeNetting;
beforeEach(async () => {
  host = await startFakeNetting();
});
afterEach(async () => {
  await host.stop().catch(() => undefined);
});

describe("CORS on the fake host", () => {
  it("a preflight is answered before the token is checked, allowing the headers the page asks for", async () => {
    const r = await fetch(`${host.url}/files`, { method: "OPTIONS", headers: { Origin: "http://stub.example", "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,if-match,content-type" } });
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(r.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("if-match");
    expect(r.headers.get("access-control-allow-methods")).toMatch(/PUT/);
  });
  it("every answer, an error too, carries the allow-origin header and exposes its headers", async () => {
    const unauth = await fetch(`${host.url}/files?scope=shared&path=`, { headers: { Authorization: "Bearer wrong" } });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("access-control-allow-origin")).toBe("*");
    const ok = await fetch(`${host.url}/files?scope=shared&path=`, { headers: { Authorization: `Bearer ${host.token}` } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("access-control-expose-headers")).toBe("*");
  });
});
