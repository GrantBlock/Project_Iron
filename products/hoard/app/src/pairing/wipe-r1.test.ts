// Coder's regression tests for review r1 (Hrongar): wipe races (must-fix 1), a failing wipe (2), the client is not
// repointed by a failed pair (3), and a 403 keeps the connection state (should-fix 5). jsdom: memory storage.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Deferred = { promise: Promise<Response>; resolve: (r: Response) => void; reject: (e: unknown) => void };
const deferred = (): Deferred => {
  let resolve!: (r: Response) => void, reject!: (e: unknown) => void;
  const promise = new Promise<Response>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const HEALTH = { ok: true, version: "t", uptimeS: 1, diskFreeBytes: 1, relay: null, path: "direct" };
const DEVICE = { id: "dev-phone-1", name: "[phone-9]", scopes: ["status"], pairedAt: "2026-12-14T09:00:00.000Z", serverUrl: "https://[netting-host]" };

let calls: string[] = [];
let route: (path: string, init?: RequestInit) => Promise<Response>;

async function setup() {
  vi.resetModules();
  calls = [];
  route = async (path) => (path === "/api/v1/health" ? json(200, HEALTH) : path === "/api/v1/me" ? json(200, DEVICE) : json(404, { code: "not_found", message: path }));
  window.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    calls.push(`${init?.method ?? "GET"} ${path}`);
    return route(path, init);
  }) as typeof window.fetch;
  const client = await import("../client");
  const session = await import("./session");
  const raw = client.baseStorage();
  await raw.set("device/token", "t-1");
  await raw.set("device/name", "[phone-9]");
  await raw.set("device/origin", window.location.origin);
  await session.loadSession();
  await session.checkConnection();
  expect(session.session.get()).toMatchObject({ paired: true, connection: "online" });
  return { client, session, raw };
}

describe("review r1: wipe and auth edge cases", () => {
  const realFetch = window.fetch;
  beforeEach(() => undefined);
  afterEach(() => {
    window.fetch = realFetch;
  });

  it("a GET still in flight when the phone is forgotten does not re-fill the cache", async () => {
    const { client, session, raw } = await setup();
    const slow = deferred();
    route = async (path) => (path === "/api/v1/nodes" ? slow.promise : json(200, HEALTH));
    const pending = client.getClient().nodes().catch(() => undefined);
    await vi.waitFor(() => expect(calls).toContain("GET /api/v1/nodes"));
    await session.wipe("forget");
    slow.resolve(json(200, { items: [], nextCursor: null }));
    await pending;
    expect(await raw.keys()).toEqual([]);
  });

  it("an outbox send failing after the wipe writes nothing back", async () => {
    const { client, session, raw } = await setup();
    const slow = deferred();
    route = async (path) => (path === "/api/v1/jolt/clips" ? slow.promise : json(200, HEALTH));
    const old = client.getClient();
    await old.outbox.enqueue("clip", { type: "text", body: "old pairing" });
    await vi.waitFor(() => expect(calls).toContain("POST /api/v1/jolt/clips"));
    await session.wipe("revoked");
    slow.resolve(json(400, { code: "bad_request", message: "no" })); // would mark the row `rejected`
    await old.outbox.idle();
    expect(await raw.keys()).toEqual([]);
    expect(client.getClient()).not.toBe(old);
    expect(client.getClient().outbox.pendingCount).toBe(0);
  });

  it("Forget fails, and the phone stays paired, when the token cannot be deleted; a revoke still shows S0", async () => {
    const { session, raw } = await setup();
    const del = raw.delete.bind(raw);
    raw.delete = async (k: string) => {
      if (k === "device/token") throw new Error("disk says no");
      return del(k);
    };
    await expect(session.wipe("forget")).rejects.toThrow();
    expect(session.session.get().paired).toBe(true);
    expect(await raw.get("device/token")).toBe("t-1");
    await session.wipe("revoked");
    expect(session.session.get()).toMatchObject({ paired: false, connection: "revoked" });
  });

  it("a token left behind by a failed wipe is cleared at the next start, unpaired", async () => {
    const { session, raw } = await setup();
    await raw.delete("device/token");
    await raw.set("cache/json/nodes", { data: 1, asOf: 1 });
    vi.resetModules();
    const client2 = await import("../client");
    const session2 = await import("./session");
    // a fresh module graph shares nothing: seed its storage like the old one was left
    await client2.baseStorage().set("cache/json/nodes", { data: 1, asOf: 1 });
    await session2.loadSession();
    expect(session2.session.get().paired).toBe(false);
    expect(await client2.baseStorage().keys()).toEqual([]);
    expect(session.session.get().paired).toBe(true);
  });

  it("a failed pair request does not move the app's client to the payload's origin", async () => {
    const { client, session } = await setup();
    await session.wipe("forget");
    const before = client.clientOrigin();
    route = async () => {
      throw new TypeError("unreachable");
    };
    const r = await session.redeemCode("hoard-pair:v1:https://other.example.test:CODE-1", "n");
    expect(r).toMatchObject({ ok: false });
    expect(calls).toContain("POST /api/v1/devices/pair");
    expect(client.clientOrigin()).toBe(before);
  });

  it("a 403 keeps the connection state, shows the notice, and is not retried", async () => {
    const { session } = await setup();
    route = async (path) => (path === "/api/v1/me" ? json(403, { code: "forbidden", message: "scope" }) : json(200, HEALTH));
    const n = calls.filter((c) => c === "GET /api/v1/me").length;
    await session.checkConnection();
    expect(session.session.get()).toMatchObject({ paired: true, connection: "online", forbiddenNotice: true });
    expect(calls.filter((c) => c === "GET /api/v1/me").length).toBe(n + 1);
  });
});
