// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError, NettingError } from "../src/index";
import { fakeFetch, json, makeClient } from "./helpers";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const caught = async (p: Promise<unknown>) => p.then(() => null, (e) => e as any); // eslint-disable-line @typescript-eslint/no-explicit-any

describe("NT02 netting-client: Idempotency-Key", () => {
  it("every POST gets an Idempotency-Key, different for each call", async () => {
    const f = fakeFetch([], () => json({}, 201));
    const { client } = makeClient(f);
    await client.request({ method: "POST", path: "/files", body: { path: "/Shared/a.md" }, as: "json" });
    await client.request({ method: "POST", path: "/files", body: { path: "/Shared/a.md" }, as: "json" });
    const [a, b] = f.calls.map((c) => c.headers["idempotency-key"]);
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(a).not.toBe(b);
    expect(a).not.toContain("tok-");
  });

  it("an explicit key is sent as given", async () => {
    const f = fakeFetch([], () => json({}, 201));
    const { client } = makeClient(f);
    await client.request({ method: "POST", path: "/pins", body: {}, idempotencyKey: "idem-fixed-1", as: "json" });
    expect(f.calls[0].headers["idempotency-key"]).toBe("idem-fixed-1");
  });

  it("every retry of one POST (network error, 503) reuses the same key", async () => {
    const f = fakeFetch([new TypeError("down"), json({ code: "x", message: "x" }, 503), json({}, 201)]);
    const { client } = makeClient(f, { retries: 3 });
    const p = client.request({ method: "POST", path: "/uploads", body: { size: 1 }, as: "json" });
    await vi.advanceTimersByTimeAsync(10_000);
    await p;
    expect(f.calls).toHaveLength(3);
    expect(new Set(f.calls.map((c) => c.headers["idempotency-key"])).size).toBe(1);
    expect(f.calls[0].headers["idempotency-key"]).toBeTruthy();
  });

  it("GET, PUT and DELETE carry no Idempotency-Key", async () => {
    const f = fakeFetch([], () => json({}));
    const { client } = makeClient(f);
    await client.request({ path: "/files", as: "json" });
    await client.request({ method: "PUT", path: "/files/itm-1", ifMatch: "3", body: {}, as: "json" });
    await client.request({ method: "DELETE", path: "/files/itm-1", as: "json" });
    for (const c of f.calls) expect(c.headers["idempotency-key"]).toBeUndefined();
  });

  it("JSON bodies are sent as JSON with a content-type", async () => {
    const f = fakeFetch([], () => json({}, 201));
    const { client } = makeClient(f);
    await client.request({ method: "POST", path: "/files", body: { path: "/Shared/a.md" }, as: "json" });
    expect(JSON.parse(f.calls[0].body!)).toEqual({ path: "/Shared/a.md" });
    expect(f.calls[0].headers["content-type"]).toMatch(/application\/json/);
  });
});

describe("NT02 netting-client: If-Match and 412", () => {
  it("a PUT sends If-Match with the given etag", async () => {
    const f = fakeFetch([], () => json({ version: 4 }, 200, { etag: "4" }));
    const { client } = makeClient(f);
    await client.request({ method: "PUT", path: "/files/itm-1", ifMatch: "3", body: { body: "x" }, as: "json" });
    expect(f.calls[0].headers["if-match"]).toBe("3");
  });

  it("a PUT without ifMatch is refused locally (code missing_if_match), nothing sent", async () => {
    const f = fakeFetch([], () => json({}));
    const { client } = makeClient(f);
    const e = await caught(client.request({ method: "PUT", path: "/files/itm-1", body: {}, as: "json" }));
    expect(e).toBeInstanceOf(NettingError);
    expect(e.code).toBe("missing_if_match");
    expect(f.calls).toHaveLength(0);
  });

  it("412 is surfaced as a ConflictError (a NettingError): status 412, server code and message, current etag, never retried", async () => {
    const f = fakeFetch([json({ code: "stale_etag", message: "The file changed." }, 412, { etag: "5" })], () => json({}));
    const { client } = makeClient(f, { retries: 5 });
    const p = caught(client.request({ method: "PUT", path: "/files/itm-1", ifMatch: "3", body: {}, as: "json" }));
    await vi.advanceTimersByTimeAsync(120_000);
    const e = await p;
    expect(e).toBeInstanceOf(ConflictError);
    expect(e).toBeInstanceOf(NettingError);
    expect(e.name).toBe("ConflictError");
    expect(e.status).toBe(412);
    expect(e.code).toBe("stale_etag");
    expect(e.message).toBe("The file changed.");
    expect(e.currentEtag).toBe("5");
    expect(f.calls).toHaveLength(1);
  });

  it("412 without an ETag header gives currentEtag null; other errors are not ConflictError", async () => {
    const f = fakeFetch([json({ code: "stale_etag", message: "x" }, 412), json({ code: "name_exists", message: "x" }, 409)]);
    const { client } = makeClient(f);
    const e1 = await caught(client.request({ method: "PUT", path: "/sessions/ses-1", ifMatch: "1", body: {}, as: "json" }));
    expect(e1.currentEtag).toBeNull();
    const e2 = await caught(client.request({ method: "POST", path: "/files", body: {}, as: "json" }));
    expect(e2).not.toBeInstanceOf(ConflictError);
    expect(e2.status).toBe(409);
  });

  it("a 412 does not fire `revoked`", async () => {
    const f = fakeFetch([json({ code: "stale_etag", message: "x" }, 412)]);
    const { client } = makeClient(f);
    await caught(client.request({ method: "PUT", path: "/files/itm-1", ifMatch: "3", body: {}, as: "json" }));
    expect(client.revoked.value).toBe(false);
  });
});
