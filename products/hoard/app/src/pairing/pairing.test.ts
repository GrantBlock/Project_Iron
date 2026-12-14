// @vitest-environment node
// Coder's unit tests for H3 (Hrongar): the client's open-endpoint calls (`auth: false`) and the fake's pairing codes
// and connection switch. Acceptance tests are Lydia's (test/, e2e/).
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PairResponse } from "@hoard/netting-api";
import { createClient, createMemoryStorage, NettingError } from "@hoard/netting-client";
import { createFake } from "../../fake/server.mjs";

let base = "";
let close: () => void = () => undefined;
const post = async (path: string, body: unknown = {}) =>
  (await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const client = () => createClient({ baseUrl: base, token: null, fetch, storage: createMemoryStorage(), retries: 0 });
const pair = (code: string) =>
  client().request({ method: "POST", path: "/devices/pair", body: { code, name: "[phone-9]" }, schema: PairResponse, auth: false });

beforeAll(async () => {
  const server = createServer(createFake().handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
afterAll(() => close());

describe("H3 pairing (fake + client)", () => {
  it("mints a payload for the request's origin; a code pairs once, then is refused", async () => {
    await post("/__fake/reset");
    const m = await post("/__fake/pairing-code");
    expect(m.payload).toBe(`hoard-pair:v1:${base}:${m.code}`);
    expect(Date.parse(m.expiresAt) - Date.now()).toBeGreaterThan(590_000);
    const r = await pair(m.code);
    expect(r.token).toBeTruthy();
    await expect(pair(m.code)).rejects.toMatchObject({ status: 400, code: "invalid_code" });
  });

  it("an expired or unknown code is invalid_code", async () => {
    const m = await post("/__fake/pairing-code", { ttlS: 0 });
    await expect(pair(m.code)).rejects.toMatchObject({ status: 400, code: "invalid_code" });
    await expect(pair("NOPE-0000")).rejects.toBeInstanceOf(NettingError);
  });

  it("auth:false sends no Authorization header and a 401 does not mark the client revoked", async () => {
    await post("/__fake/reset");
    await post("/__fake/fail", { match: "POST /api/v1/devices/pair", status: 401 });
    const c = client();
    c.setToken("hoard-fake-token-0001");
    await expect(c.request({ method: "POST", path: "/devices/pair", body: { code: "X", name: "n" }, schema: PairResponse, auth: false })).rejects.toMatchObject({ status: 401 });
    expect(c.revoked.value).toBe(false);
    const log = (await (await fetch(base + "/__fake/log")).json()).requests;
    expect(log).toHaveLength(1);
    expect(log[0].headers.authorization).toBeUndefined();
  });

  it("connection switch: server-down answers 503, ca-untrusted drops only the unauthenticated /health", async () => {
    await post("/__fake/reset");
    await post("/__fake/connection", { state: "server-down" });
    expect((await fetch(base + "/api/v1/health")).status).toBe(503);
    await post("/__fake/connection", { state: "ca-untrusted" });
    await expect(fetch(base + "/api/v1/health")).rejects.toThrow();
    const authed = await fetch(base + "/api/v1/health", { headers: { authorization: "Bearer hoard-fake-token-0001" } });
    expect(authed.status).toBe(200);
    await post("/__fake/connection", { state: "relayed" });
    expect((await (await fetch(base + "/api/v1/health")).json()).path).toBe("relayed");
    await post("/__fake/reset");
  });
});
