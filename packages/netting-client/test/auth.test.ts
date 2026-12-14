// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NettingError } from "../src/index";
import { BASE, fakeFetch, flush, json, makeClient, TOKEN } from "./helpers";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const err = (code: string, message = "m") => ({ code, message });
const caught = async (p: Promise<unknown>) => p.then(() => null, (e) => e as NettingError);

describe("NT02 netting-client: auth", () => {
  it("sends Authorization: Bearer <token> on every request, to baseUrl + /api/v1 + path", async () => {
    const f = fakeFetch([], () => json({ ok: true }));
    const { client } = makeClient(f);
    await client.request({ path: "/health", as: "json" });
    await client.request({ path: "/me?x=1", as: "json" });
    expect(f.calls.map((c) => c.url)).toEqual([`${BASE}/api/v1/health`, `${BASE}/api/v1/me?x=1`]);
    for (const c of f.calls) expect(c.headers["authorization"]).toBe(`Bearer ${TOKEN}`);
  });

  it("never puts the token in a URL, and not in a body or other header", async () => {
    const f = fakeFetch([], () => json({}));
    const { client } = makeClient(f);
    await client.request({ method: "POST", path: "/files", body: { path: "/Shared/a.md" }, as: "json" });
    await client.request({ path: "/files?path=%2FShared", as: "json" });
    for (const c of f.calls) {
      expect(c.url).not.toContain(TOKEN);
      expect(c.body ?? "").not.toContain(TOKEN);
      for (const [k, v] of Object.entries(c.headers)) if (k !== "authorization") expect(v).not.toContain(TOKEN);
    }
  });

  it("keeps the token in memory only: nothing in storage after calls and a failure", async () => {
    const f = fakeFetch([json(err("boom", "server said " + TOKEN), 500)], () => json({}));
    const { client, storage } = makeClient(f, { retries: 0 });
    await caught(client.request({ path: "/me", as: "json" }));
    await client.request({ path: "/me", as: "json" });
    expect(JSON.stringify(storage.dump())).not.toContain(TOKEN);
  });

  it("refuses without a token: code no_token, no request sent; setToken lets calls through", async () => {
    const f = fakeFetch([], () => json({}));
    const { client } = makeClient(f, { token: null });
    const e = await caught(client.request({ path: "/me", as: "json" }));
    expect(e).toBeInstanceOf(NettingError);
    expect(e!.code).toBe("no_token");
    expect(f.calls).toHaveLength(0);
    client.setToken("tok-synthetic-0002");
    await client.request({ path: "/me", as: "json" });
    expect(f.calls[0].headers["authorization"]).toBe("Bearer tok-synthetic-0002");
  });

  it("401: not retried, `revoked` fires once, error status 401 with code from the body", async () => {
    const f = fakeFetch([json(err("unauthorized", "Token revoked."), 401)], () => json({}));
    const { client } = makeClient(f, { retries: 5 });
    expect(client.revoked.value).toBe(false);
    const fired = vi.fn();
    client.revoked.subscribe(fired);
    const p = caught(client.request({ path: "/me", as: "json" }));
    await vi.advanceTimersByTimeAsync(120_000);
    const e = (await p)!;
    expect(f.calls).toHaveLength(1);
    expect(e.status).toBe(401);
    expect(e.code).toBe("unauthorized");
    expect(client.revoked.value).toBe(true);
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it("after a 401 every call is refused locally (code revoked, no request) until setToken", async () => {
    const f = fakeFetch([json(err("unauthorized", "x"), 401)], () => json({}));
    const { client } = makeClient(f);
    await caught(client.request({ path: "/me", as: "json" }));
    const e = await caught(client.request({ path: "/nodes", as: "json" }));
    expect(e!.code).toBe("revoked");
    expect(f.calls).toHaveLength(1);
    client.setToken("tok-synthetic-0002");
    expect(client.revoked.value).toBe(false);
    await client.request({ path: "/nodes", as: "json" });
    expect(f.calls).toHaveLength(2);
  });

  it("403: never retried, no `revoked`, the client keeps working", async () => {
    const f = fakeFetch([json(err("forbidden", "Scope admin needed."), 403)], () => json({}));
    const { client } = makeClient(f, { retries: 5 });
    const p = caught(client.request({ path: "/admin/services", as: "json" }));
    await vi.advanceTimersByTimeAsync(120_000);
    const e = (await p)!;
    expect(e.status).toBe(403);
    expect(e.code).toBe("forbidden");
    expect(f.calls).toHaveLength(1);
    expect(client.revoked.value).toBe(false);
    await client.request({ path: "/me", as: "json" });
    expect(f.calls).toHaveLength(2);
  });

  it("an open call (auth: false) goes out without the token and a 401 on it does not fire `revoked`", async () => {
    const f = fakeFetch([json(err("bad_code", "Code unknown."), 401)], () => json({}));
    const { client } = makeClient(f, { token: null });
    const e = await caught(client.request({ method: "POST", path: "/devices/pair", body: { code: "123456" }, auth: false, as: "json" }));
    expect(e!.status).toBe(401);
    expect(f.calls[0].headers["authorization"]).toBeUndefined();
    expect(client.revoked.value).toBe(false);
  });

  it("errors never carry the token: message, JSON form, cause, even when the server or fetch echoes it", async () => {
    const f = fakeFetch([
      json(err("boom", `Bad header Authorization: Bearer ${TOKEN}`), 400),
      new TypeError(`fetch failed for ${BASE}/api/v1/me with Bearer ${TOKEN}`),
    ]);
    const { client } = makeClient(f, { retries: 0 });
    const e1 = (await caught(client.request({ path: "/me", as: "json" })))!;
    const e2 = (await caught(client.request({ path: "/me", as: "json" })))!;
    for (const e of [e1, e2]) {
      expect(e).toBeInstanceOf(NettingError);
      expect(e.message).not.toContain(TOKEN);
      expect(e.stack ?? "").not.toContain(TOKEN);
      expect(JSON.stringify(e)).not.toContain(TOKEN);
      expect((e as { cause?: unknown }).cause).toBeUndefined();
    }
    expect(e2.code).toBe("network_error");
    expect(e2.status).toBe(0);
  });

  it("rejects a 2xx body that does not match the schema as bad_response (no data returned)", async () => {
    const { Health } = await import("../../netting-api/src/index");
    const f = fakeFetch([json({ ok: "yes" })]);
    const { client } = makeClient(f);
    const e = await caught(client.request({ path: "/health", schema: Health }));
    expect(e!.code).toBe("bad_response");
    await flush();
  });
});
