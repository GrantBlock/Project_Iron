// SPDX-License-Identifier: AGPL-3.0-only
// T9 (Coder): the main process's Settings side: the Agent route, a save that switches the Agent, the clip limits pushed only
// once the user saved limits, the denylist checked and sent with the Agent's own extraPatterns.
import { describe, expect, it } from "vitest";
import { DEFAULT_DENYLIST } from "../settings/denylist";
import type { NettingState } from "./agentClient";
import { DEFAULT_SETTINGS, createSettings } from "./settings";
import { createAgentRoute, createSettingsMain, startAgentUrl } from "./settingsMain";

function memStore(initial?: string) {
  const files = new Map<string, string>(initial ? [["/ud/settings.json", initial]] : []);
  const fs = {
    existsSync: (p: string) => files.has(p),
    readFileSync: (p: string) => files.get(p)!,
    writeFileSync: (p: string, d: string) => void files.set(p, d),
    mkdirSync: () => undefined,
  };
  return createSettings({ fs, path: { join: (...p: string[]) => p.join("/") }, userData: () => "/ud" });
}

function fakeAgent() {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  let filter = { denylist: [...DEFAULT_DENYLIST], extraPatterns: ["t9-extra"] };
  const fetch = async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    const answer = (v: unknown) => ({ ok: true, status: 200, json: async () => v });
    if (url.endsWith("/v1/settings/filter") && method === "PUT") return answer((filter = body));
    if (url.endsWith("/v1/settings/filter")) return answer(filter);
    if (url.endsWith("/v1/settings/clips")) return answer(body);
    if (url.endsWith("/v1/enrol/code")) return answer({ code: "T9QX-7MWN", expiresAt: new Date().toISOString() });
    if (url.endsWith("/v1/status")) return answer({ agentVersion: "x", device: { id: "d", name: "pc-1", os: "windows", agentVersion: "x", online: true, lastSeen: new Date().toISOString() }, tailnetUp: true, coreReachable: true, enrolled: false, coreAddress: "127.0.0.1:41234" });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetch, calls };
}

function fakeClient() {
  const status = new Set<(s: NettingState) => void>();
  const open = new Set<() => void>();
  let restarts = 0;
  return {
    client: {
      onStatus: (cb: (s: NettingState) => void) => (status.add(cb), () => void status.delete(cb)),
      onStreamOpen: (cb: () => void) => (open.add(cb), () => void open.delete(cb)),
      restart: () => void restarts++,
    },
    emitOpen: () => open.forEach((f) => f()),
    emitStatus: (s: NettingState) => status.forEach((f) => f(s)),
    restarts: () => restarts,
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("Agent route", () => {
  it("sends /v1/ paths to the address in use and refuses anything else", async () => {
    const route = createAgentRoute("http://127.0.0.1:3800/");
    const seen: string[] = [];
    const f = route.wrap((url: string) => (seen.push(url), Promise.resolve(url)));
    await f("/v1/status");
    route.set("http://localhost:3801");
    await f("/v1/clips");
    expect(seen).toEqual(["http://127.0.0.1:3800/v1/status", "http://localhost:3801/v1/clips"]);
    expect(() => f("http://example.com/v1/status")).toThrow();
    expect(() => f("/other")).toThrow();
  });
  it("start address: the override, else the saved one", () => {
    expect(startAgentUrl(DEFAULT_SETTINGS, "http://127.0.0.1:41000")).toBe("http://127.0.0.1:41000");
    expect(startAgentUrl({ ...DEFAULT_SETTINGS, agentAddress: "localhost:3801" }, undefined)).toBe("http://localhost:3801");
  });
});

describe("createSettingsMain", () => {
  const setup = (file?: string) => {
    const agent = fakeAgent();
    const c = fakeClient();
    const route = createAgentRoute("http://127.0.0.1:41000");
    const switched: string[] = [];
    const main = createSettingsMain({ store: memStore(file), route, fetch: agent.fetch, client: c.client, onSwitch: (u) => switched.push(u) });
    return { agent, c, route, main, switched };
  };
  const limitPuts = (calls: { method: string; url: string }[]) => calls.filter((x) => x.method === "PUT" && x.url.endsWith("/v1/settings/clips"));

  it("a profile that never saved limits pushes nothing on connect", async () => {
    const { agent, c } = setup();
    c.emitOpen();
    c.emitStatus({ state: "connected", coreReachable: true });
    await tick();
    expect(limitPuts(agent.calls)).toHaveLength(0);
  });

  it("saved limits other than the defaults are pushed on every (re)connect, in bytes", async () => {
    const { agent, c } = setup(JSON.stringify({ ...DEFAULT_SETTINGS, historyMax: 7, maxMb: 120 }));
    c.emitOpen();
    await tick();
    expect(limitPuts(agent.calls).map((x) => (x as { body?: unknown }).body)).toEqual([{ historyMax: 7, maxBytes: 120 * 1048576 }]);
  });

  it("save checks the value, pushes the limits; a new address moves the route and restarts the client", async () => {
    const { agent, c, route, main, switched } = setup();
    const saved = await main.save({ agentAddress: "127.0.0.1:3800", historyMax: 99, maxMb: 100, token: "not kept" });
    expect(saved).toEqual({ agentAddress: "127.0.0.1:3800", historyMax: 15, maxMb: 100 });
    expect(c.restarts()).toBe(0);
    expect(limitPuts(agent.calls)).toHaveLength(1);
    await main.save({ ...saved, agentAddress: "localhost:3801" });
    expect(route.url()).toBe("http://localhost:3801");
    expect(switched).toEqual(["http://localhost:3801"]);
    expect(c.restarts()).toBe(1);
    expect(limitPuts(agent.calls).at(-1)!.url).toBe("http://localhost:3801/v1/settings/clips");
    expect((await main.agent.info()).address).toBe("localhost:3801");
  });

  it("the denylist is checked, keeps the defaults and the Agent's extraPatterns", async () => {
    const { agent, main } = setup();
    await expect(main.agent.saveDenylist("x")).rejects.toThrow();
    await expect(main.agent.saveDenylist(["a/b.exe"])).rejects.toThrow();
    await expect(main.agent.saveDenylist(["t9.exe", "T9.EXE"])).rejects.toThrow(/already/);
    // an entry the Agent already holds passes as it is, even one the editor would refuse
    agent.calls.length = 0;
    const legacy = await main.agent.saveDenylist([...DEFAULT_DENYLIST]);
    expect(legacy).toEqual([...DEFAULT_DENYLIST]);
    const out = await main.agent.saveDenylist(["t9-tool.exe"]);
    expect(out[0]).toBe("t9-tool.exe");
    for (const d of DEFAULT_DENYLIST) expect(out).toContain(d);
    const put = agent.calls.find((x) => x.method === "PUT" && x.url.endsWith("/v1/settings/filter"));
    expect((put as { body?: { extraPatterns: string[] } }).body!.extraPatterns).toEqual(["t9-extra"]);
  });

  it("info and the enrolment code come from the Agent in use", async () => {
    const { main } = setup();
    expect(await main.agent.info()).toEqual({ address: "127.0.0.1:41000", coreAddress: "127.0.0.1:41234", enrolled: false });
    expect(await main.agent.enrolCode()).toBe("T9QX-7MWN");
  });
});
