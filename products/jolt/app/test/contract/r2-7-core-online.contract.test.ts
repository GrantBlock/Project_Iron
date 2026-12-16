// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment node
// R2-7 (Lydia, written before the code): the fake Agent's demo-only control route. Contract: ../R2-7-CONTRACT.md section 3.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { start as startAgent } from "../fakes/fakeAgent";
import { start as startCore } from "../fakes/fakeCore";
import { expectError, get, put, until } from "./helpers";

vi.setConfig({ testTimeout: 20000 });

let core: Awaited<ReturnType<typeof startCore>>;
let agent: Awaited<ReturnType<typeof startAgent>>;
beforeAll(async () => {
  core = await startCore({});
  agent = await startAgent({ coreUrl: core.url });
});
afterAll(async () => {
  await agent.stop();
  await core.stop();
});
afterEach(async () => {
  await put(agent.url, "/v1/test/core-online", { online: true });
});

const reachable = async () => ((await get(agent.url, "/v1/status")).json as { coreReachable: boolean }).coreReachable;

describe("fake Agent /v1/test/core-online", () => {
  it("GET answers {online:true} on a fresh Agent", async () => {
    const r = await get(agent.url, "/v1/test/core-online");
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ online: true });
  });

  it("PUT {online:false} makes the Agent report the core unreachable, the relay 502, and the Agent itself stays up", async () => {
    expect(await reachable()).toBe(true);
    const r = await put(agent.url, "/v1/test/core-online", { online: false });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ online: false });
    expect((await get(agent.url, "/v1/test/core-online")).json).toEqual({ online: false });
    await until(async () => !(await reachable()), 5000, "status coreReachable false");
    expect((await get(agent.url, "/v1/status")).status).toBe(200);
    expectError(await get(agent.url, "/v1/core/fs/list?path=%2F"), 502, "core_unreachable");
    // This PC still answers (the Agent is up).
    expect((await get(agent.url, "/v1/local/roots")).status).toBe(200);
  });

  it("PUT {online:true} brings status and the relay back", async () => {
    await put(agent.url, "/v1/test/core-online", { online: false });
    await until(async () => !(await reachable()), 5000, "offline");
    const r = await put(agent.url, "/v1/test/core-online", { online: true });
    expect(r.json).toEqual({ online: true });
    await until(reachable, 5000, "status coreReachable true");
    expect((await get(agent.url, "/v1/core/quota")).status).toBe(200);
  });

  it("emits core.status false on the event stream when held offline, and true when back", async () => {
    const seen: boolean[] = [];
    const ctl = new AbortController();
    const res = await fetch(`${agent.url}/v1/events`, { signal: ctl.signal, headers: { accept: "text/event-stream" } });
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    void (async () => {
      let buf = "";
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          buf += dec.decode(value);
          for (const m of buf.matchAll(/"type":"core\.status","coreReachable":(true|false)/g)) seen.push(m[1] === "true");
          buf = buf.slice(Math.max(0, buf.length - 200));
        }
      } catch {
        /* aborted */
      }
    })();
    await put(agent.url, "/v1/test/core-online", { online: false });
    await until(() => seen.includes(false), 5000, "core.status false");
    await put(agent.url, "/v1/test/core-online", { online: true });
    await until(() => seen.lastIndexOf(true) > seen.indexOf(false), 5000, "core.status true after false");
    ctl.abort();
  });

  it("rejects a bad body with 400 bad_request and changes nothing", async () => {
    for (const body of [{}, { online: "no" }, { online: null }, "x", []]) expectError(await put(agent.url, "/v1/test/core-online", body), 400, "bad_request");
    expect((await get(agent.url, "/v1/test/core-online")).json).toEqual({ online: true });
  });

  it("answers the CORS preflight for PUT, like the other routes", async () => {
    const r = await fetch(`${agent.url}/v1/test/core-online`, { method: "OPTIONS", headers: { origin: "http://localhost:1420", "access-control-request-method": "PUT", "access-control-request-headers": "content-type" } });
    expect(r.status).toBeLessThan(300);
    expect(r.headers.get("access-control-allow-origin")).toBeTruthy();
    expect((r.headers.get("access-control-allow-methods") ?? "").toUpperCase()).toContain("PUT");
  });
});
