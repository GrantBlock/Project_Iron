// @vitest-environment node
// S13 acceptance (Lydia, written before the code): main's client to the demo launcher. Contract: ../../../../tickets/S13-CONTRACT.md §1.
import { describe, expect, it, vi } from "vitest";
import { createBuildsService, LAUNCHER_BASE, resolveLauncherBase } from "./service";

const row = (name: string, over: Record<string, unknown> = {}) => ({
  name, folder: `products/${name}/app`, port: 4401, path: "/", node: "[pc-1]", web: true, note: null, version: "0.1.0", branch: "development", running: false, status: "stopped", output: "", ...over,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function rig(env: Record<string, string | undefined> = {}, answer?: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; method: string; headers: Record<string, string> }[] = [];
  const fetchFake = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k.toLowerCase()] = v));
    calls.push({ url, method: init?.method ?? "GET", headers });
    if (answer) return answer(url, init);
    if (url.endsWith("/status")) return json({ host: "127.0.0.1", apps: [row("hoard"), row("collide")] });
    return json({ name: "hoard", status: "building" }, 202);
  });
  const svc = createBuildsService({ fetch: fetchFake as unknown as typeof fetch, env });
  return { svc, calls, fetchFake };
}

describe("S13 launcher base", () => {
  it("is fixed to http://127.0.0.1:4400 and ignores the URL variable outside SHATTER_E2E=1", () => {
    expect(LAUNCHER_BASE).toBe("http://127.0.0.1:4400");
    expect(resolveLauncherBase({})).toBe(LAUNCHER_BASE);
    expect(resolveLauncherBase({ SHATTER_IRON_DEMO_URL: "http://127.0.0.1:9999" })).toBe(LAUNCHER_BASE);
    expect(resolveLauncherBase({ SHATTER_E2E: "0", SHATTER_IRON_DEMO_URL: "http://127.0.0.1:9999" })).toBe(LAUNCHER_BASE);
  });
  it("under SHATTER_E2E=1 takes a loopback http URL (origin only)", () => {
    const e = (u?: string) => resolveLauncherBase({ SHATTER_E2E: "1", SHATTER_IRON_DEMO_URL: u });
    expect(e(undefined)).toBe(LAUNCHER_BASE);
    expect(e("")).toBe(LAUNCHER_BASE);
    expect(e("http://127.0.0.1:45123")).toBe("http://127.0.0.1:45123");
    expect(e("http://127.0.0.1:45123/")).toBe("http://127.0.0.1:45123");
    expect(e("http://localhost:45123")).toBe("http://localhost:45123");
  });
  it("refuses everything that is not 127.0.0.1 or localhost over http", () => {
    for (const u of ["http://example.com:4400", "http://192.0.2.10:4400", "http://0.0.0.0:4400", "http://[::1]:4400", "http://127.0.0.1.evil.example:4400", "http://localhost.evil.example:4400", "http://user@127.0.0.1:4400", "http://evil.example@127.0.0.1:4400", "https://127.0.0.1:4400", "ftp://127.0.0.1", "127.0.0.1:4400", "not a url"]) {
      expect(resolveLauncherBase({ SHATTER_E2E: "1", SHATTER_IRON_DEMO_URL: u }), u).toBeNull();
    }
  });
  it("a refused URL means no request at all: offline, and start/stop reject", async () => {
    const { svc, fetchFake } = rig({ SHATTER_E2E: "1", SHATTER_IRON_DEMO_URL: "http://192.0.2.10:4400" });
    expect(svc.base).toBeNull();
    expect(await svc.status()).toEqual({ online: false, apps: [] });
    await expect(svc.start("hoard")).rejects.toThrow();
    await expect(svc.stop("hoard")).rejects.toThrow();
    expect(fetchFake).not.toHaveBeenCalled();
  });
});

describe("S13 status", () => {
  it("asks GET <base>/status and returns the rows in order, online", async () => {
    const { svc, calls } = rig();
    expect(svc.base).toBe(LAUNCHER_BASE);
    const s = await svc.status();
    expect(s.online).toBe(true);
    expect(s.apps.map((a) => a.name)).toEqual(["hoard", "collide"]);
    expect(s.apps[0]).toMatchObject({ port: 4401, path: "/", web: true, note: null, version: "0.1.0", branch: "development", running: false, status: "stopped", output: "" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: "http://127.0.0.1:4400/status", method: "GET" });
    expect(calls[0].headers.origin).toBeUndefined();
  });
  it("uses the E2E launcher URL when allowed", async () => {
    const { svc, calls } = rig({ SHATTER_E2E: "1", SHATTER_IRON_DEMO_URL: "http://127.0.0.1:45123" });
    await svc.status();
    expect(calls[0].url).toBe("http://127.0.0.1:45123/status");
  });
  it("an unreachable launcher is offline, never a rejection", async () => {
    const { svc } = rig({}, () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    });
    expect(await svc.status()).toEqual({ online: false, apps: [] });
  });
  it("a non-200 answer, bad JSON or a body without apps is offline", async () => {
    expect(await rig({}, () => json({ error: "x" }, 500)).svc.status()).toEqual({ online: false, apps: [] });
    expect(await rig({}, () => new Response("<html>", { status: 200 })).svc.status()).toEqual({ online: false, apps: [] });
    expect(await rig({}, () => json({ host: "127.0.0.1" })).svc.status()).toEqual({ online: false, apps: [] });
    expect(await rig({}, () => json([row("a")])).svc.status()).toEqual({ online: false, apps: [] });
  });
  it("drops rows that are not valid and keeps the good ones", async () => {
    const { svc } = rig({}, () => json({ host: "127.0.0.1", apps: [row("hoard"), { name: 7 }, null, row("collide", { port: "x" }), row("netting", { web: false, note: "no web build yet" })] }));
    expect((await svc.status()).apps.map((a) => a.name)).toEqual(["hoard", "netting"]);
  });
});

describe("S13 start and stop: names only", () => {
  it("POSTs /apps/<name>/start and /stop and resolves the launcher's answer", async () => {
    const { svc, calls } = rig({}, (url) => (url.endsWith("/status") ? json({ host: "127.0.0.1", apps: [row("hoard")] }) : url.endsWith("/start") ? json({ name: "hoard", status: "building" }, 202) : json({ name: "hoard", status: "stopped" })));
    await svc.status();
    expect(await svc.start("hoard")).toEqual({ name: "hoard", status: "building" });
    expect(await svc.stop("hoard")).toEqual({ name: "hoard", status: "stopped" });
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts.map((c) => c.url)).toEqual(["http://127.0.0.1:4400/apps/hoard/start", "http://127.0.0.1:4400/apps/hoard/stop"]);
    for (const p of posts) expect(p.headers.origin).toBeUndefined();
  });
  it("refuses, with no request, a name that is not in the last status answer", async () => {
    const { svc, calls } = rig();
    await expect(svc.start("hoard")).rejects.toThrow(/unknown app/i); // no status yet
    await svc.status();
    const before = calls.length;
    for (const bad of ["nope", "HOARD", "hoard ", "../status", "hoard/stop?x=1", "hoard%2fstop", "", "__proto__", "constructor"]) {
      await expect(svc.start(bad), bad).rejects.toThrow(/unknown app/i);
      await expect(svc.stop(bad), bad).rejects.toThrow(/unknown app/i);
    }
    await expect(svc.start(42 as unknown as string)).rejects.toThrow();
    await expect(svc.stop({ name: "hoard" } as unknown as string)).rejects.toThrow();
    expect(calls).toHaveLength(before);
  });
  it("forgets names when the launcher goes offline", async () => {
    let up = true;
    const { svc, calls } = rig({}, (url) => {
      if (!up) throw new TypeError("fetch failed");
      return url.endsWith("/status") ? json({ host: "127.0.0.1", apps: [row("hoard")] }) : json({ name: "hoard", status: "building" }, 202);
    });
    await svc.status();
    up = false;
    await svc.status();
    const before = calls.length;
    await expect(svc.start("hoard")).rejects.toThrow(/unknown app/i);
    expect(calls).toHaveLength(before);
  });
  it("a launcher error answer rejects with the launcher's own message", async () => {
    const { svc } = rig({}, (url) => (url.endsWith("/status") ? json({ host: "127.0.0.1", apps: [row("netting", { web: false, note: "n" })] }) : json({ error: "netting has no web build" }, 409)));
    await svc.status();
    await expect(svc.start("netting")).rejects.toThrow("netting has no web build");
  });
  it("an unreachable launcher on start rejects with 'not running'", async () => {
    let up = true;
    const { svc } = rig({}, (url) => {
      if (url.endsWith("/status")) return json({ host: "127.0.0.1", apps: [row("hoard")] });
      if (!up) throw new TypeError("fetch failed");
      return json({ name: "hoard", status: "building" }, 202);
    });
    await svc.status();
    up = false;
    await expect(svc.start("hoard")).rejects.toThrow(/not running/i);
    await expect(svc.stop("hoard")).rejects.toThrow(/not running/i);
  });
});
