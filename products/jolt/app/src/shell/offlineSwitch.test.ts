// SPDX-License-Identifier: AGPL-3.0-only
// R2-7 (Lydia, written before the code): the offline switch's rule, status text and control. Contract: test/R2-7-CONTRACT.md.
import { describe, expect, it, vi } from "vitest";
import { CORE_ONLINE_PATH, OFFLINE_STATUS_TEXT, detectCoreControl, httpCoreControl, netStatusText, offlineSwitchVisible } from "./offlineSwitch";

const AGENT = "http://127.0.0.1:17811";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("constants", () => {
  it("has the prototype's status text and the control route", () => {
    expect(OFFLINE_STATUS_TEXT).toBe("Netting unreachable · This PC and its clips still work");
    expect(CORE_ONLINE_PATH).toBe("/v1/test/core-online");
  });
});

describe("offlineSwitchVisible", () => {
  it("browser: needs demo=1 and an Agent that answers the route", () => {
    expect(offlineSwitchVisible({ search: "?demo=1", hasBridge: false, bridgeDemo: false, routeAnswers: true })).toBe(true);
    expect(offlineSwitchVisible({ search: "?agent=x&demo=1", hasBridge: false, bridgeDemo: false, routeAnswers: true })).toBe(true);
    expect(offlineSwitchVisible({ search: "?demo=1", hasBridge: false, bridgeDemo: false, routeAnswers: false })).toBe(false);
    expect(offlineSwitchVisible({ search: "?demo=1", hasBridge: false, bridgeDemo: false, routeAnswers: null })).toBe(false);
    expect(offlineSwitchVisible({ search: "", hasBridge: false, bridgeDemo: false, routeAnswers: true })).toBe(false);
    expect(offlineSwitchVisible({ search: "?demo=0", hasBridge: false, bridgeDemo: false, routeAnswers: true })).toBe(false);
    expect(offlineSwitchVisible({ search: "?demo=11", hasBridge: false, bridgeDemo: false, routeAnswers: true })).toBe(false);
  });
  it("Electron: only when the main process exposes the demo control, whatever the query", () => {
    expect(offlineSwitchVisible({ search: "", hasBridge: true, bridgeDemo: true, routeAnswers: null })).toBe(true);
    expect(offlineSwitchVisible({ search: "?demo=1", hasBridge: true, bridgeDemo: false, routeAnswers: true })).toBe(false);
    expect(offlineSwitchVisible({ search: "", hasBridge: true, bridgeDemo: false, routeAnswers: null })).toBe(false);
  });
});

describe("netStatusText", () => {
  it("unreachable says the prototype's text, whatever devices are offline", () => {
    expect(netStatusText("unreachable", [])).toBe("Netting unreachable · This PC and its clips still work");
    expect(netStatusText("unreachable", ["shop-pc"])).toBe("Netting unreachable · This PC and its clips still work");
  });
  it("connected and connecting keep the usual text and the offline devices", () => {
    expect(netStatusText("connected", [])).toBe("Netting host [netting-host] · tailnet [tailnet]");
    expect(netStatusText("connecting", [])).toBe("Netting host [netting-host] · tailnet [tailnet]");
    expect(netStatusText("connected", ["shop-pc", "pc-3"])).toBe("Netting host [netting-host] · tailnet [tailnet] · shop-pc, pc-3 offline");
  });
});

describe("httpCoreControl", () => {
  it("reads and sets the state through the Agent route", async () => {
    const f = vi.fn(async (_u: string | URL | Request, init?: RequestInit) => (init?.method === "PUT" ? json(200, { online: JSON.parse(String(init.body)).online }) : json(200, { online: true })));
    const c = httpCoreControl({ fetch: f as unknown as typeof fetch, agentUrl: AGENT });
    expect(await c.online()).toBe(true);
    expect(String(f.mock.calls[0][0])).toBe(`${AGENT}/v1/test/core-online`);
    expect(await c.setOnline(false)).toBe(false);
    const put = f.mock.calls[1];
    expect(String(put[0])).toBe(`${AGENT}/v1/test/core-online`);
    expect(put[1]?.method).toBe("PUT");
    expect(JSON.parse(String(put[1]?.body))).toEqual({ online: false });
  });
  it("rejects on a non-200 and on a malformed answer", async () => {
    const bad = (r: Response) => httpCoreControl({ fetch: (async () => r) as unknown as typeof fetch, agentUrl: AGENT });
    await expect(bad(json(404, { error: "not_found" })).online()).rejects.toBeTruthy();
    await expect(bad(json(200, { online: "yes" })).online()).rejects.toBeTruthy();
    await expect(bad(json(400, { error: "bad_request" })).setOnline(true)).rejects.toBeTruthy();
  });
});

describe("detectCoreControl", () => {
  it("without demo=1 and without a bridge demo it resolves null and never calls fetch", async () => {
    const f = vi.fn();
    expect(await detectCoreControl({ search: "", fetch: f as unknown as typeof fetch, agentUrl: AGENT })).toBeNull();
    expect(await detectCoreControl({ search: "?agent=x", jolt: {}, fetch: f as unknown as typeof fetch, agentUrl: AGENT })).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it("demo=1 against an Agent with the route gives a control; with a 404 or a dead Agent, null", async () => {
    const ok = vi.fn(async () => json(200, { online: true }));
    const c = await detectCoreControl({ search: "?demo=1", fetch: ok as unknown as typeof fetch, agentUrl: AGENT });
    expect(c).not.toBeNull();
    expect(await c!.online()).toBe(true);
    const real = vi.fn(async () => json(404, { error: "not_found" }));
    expect(await detectCoreControl({ search: "?demo=1", fetch: real as unknown as typeof fetch, agentUrl: AGENT })).toBeNull();
    const dead = vi.fn(async () => Promise.reject(new TypeError("fetch failed")));
    expect(await detectCoreControl({ search: "?demo=1", fetch: dead as unknown as typeof fetch, agentUrl: AGENT })).toBeNull();
  });
  it("the Electron bridge's demo control is used as given, with no request", async () => {
    const demo = { online: async () => true, setOnline: async (v: boolean) => v };
    const f = vi.fn();
    expect(await detectCoreControl({ search: "", jolt: { demo }, fetch: f as unknown as typeof fetch, agentUrl: AGENT })).toBe(demo);
    expect(f).not.toHaveBeenCalled();
  });
});
