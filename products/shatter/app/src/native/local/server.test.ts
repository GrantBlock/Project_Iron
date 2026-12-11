// @vitest-environment node
// T6 acceptance (Lydia, written before the code): the local-only port the `shatter` command talks to (SPEC
// "Architecture": `open-port` and `sessions` ask the running app on 127.0.0.1:3601 (A)). Real HTTP, ephemeral port.
//
// What the app must provide, exported from `src/native/local/index.ts`:
//   LOCAL_PORT = 3601
//   LocalSession = { id: string; name: string; slug: string; state: "wip" | "usable" | "archived" }
//   createLocalServer(deps: {
//     http: Pick<typeof import("node:http"), "createServer">;
//     sessions(): LocalSession[] | Promise<LocalSession[]>;     the sessions this PC sees (host list or the host's own)
//     openPort?(target: { node: string; port: number }): void | Promise<void>;   T9 fills it; absent until then
//   }): { listen(port: number): Promise<number>; close(): Promise<void> }
//     listen binds 127.0.0.1 only (never the tailnet or 0.0.0.0) and resolves with the bound port (0 = ephemeral).
//   Routes (no password: loopback only, A):
//     GET  /sessions     → 200 JSON array of { id, name, slug, state } (extra fields allowed), in the order given
//     POST /open-port    JSON { node: string, port: number } → 202 { ok: true } after openPort resolved
//                        | 400 { error } bad JSON, node not [A-Za-z0-9.-]{1,253}, port not an integer 1–65535
//                        | 501 { error } openPort not wired yet (the message says Open port is not available yet)
//                        | 500 { error } openPort threw (its message)
//     Any request carrying an Origin header → 403 (A: a web page in a browser can never drive the app).
//     Unknown path → 404; wrong method → 405. Every error body is JSON { error: string }.
import * as http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { LOCAL_PORT, createLocalServer, type LocalSession } from "./index";

const SESSIONS: LocalSession[] = [
  { id: "s-bracket", name: "Bracket review", slug: "bracket-review", state: "wip" },
  { id: "s-pump", name: "Pump housing", slug: "pump-housing", state: "usable" },
];

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function start(over: Partial<Parameters<typeof createLocalServer>[0]> = {}) {
  const servers: http.Server[] = [];
  const spyHttp = {
    createServer: ((...a: Parameters<typeof http.createServer>) => {
      const s = http.createServer(...(a as [http.RequestListener]));
      servers.push(s);
      return s;
    }) as typeof http.createServer,
  };
  const opened: { node: string; port: number }[] = [];
  const srv = createLocalServer({ http: spyHttp, sessions: () => SESSIONS, openPort: (t) => void opened.push(t), ...over });
  const port = await srv.listen(0);
  cleanups.push(() => srv.close());
  return { base: `http://127.0.0.1:${port}`, servers, opened, srv };
}
const postJson = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("T6 local port (127.0.0.1:3601)", () => {
  it("is port 3601 and binds 127.0.0.1 only", async () => {
    expect(LOCAL_PORT).toBe(3601);
    const { servers } = await start();
    expect(servers).toHaveLength(1);
    const a = servers[0].address();
    expect(typeof a === "object" && a ? a.address : a).toBe("127.0.0.1");
  });

  it("GET /sessions lists the sessions", async () => {
    const { base } = await start();
    const r = await fetch(`${base}/sessions`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/^application\/json/);
    const list = (await r.json()) as LocalSession[];
    expect(list.map((s) => ({ id: s.id, name: s.name, slug: s.slug, state: s.state }))).toEqual(SESSIONS);
  });

  it("GET /sessions accepts a promise from sessions()", async () => {
    const { base } = await start({ sessions: () => Promise.resolve([SESSIONS[1]]) });
    expect(((await (await fetch(`${base}/sessions`)).json()) as LocalSession[]).map((s) => s.id)).toEqual(["s-pump"]);
  });

  it("POST /open-port hands the node and port to openPort", async () => {
    const { base, opened } = await start();
    const r = await postJson(`${base}/open-port`, { node: "pc-3", port: 5900 });
    expect(r.status).toBe(202);
    expect(await r.json()).toEqual({ ok: true });
    expect(opened).toEqual([{ node: "pc-3", port: 5900 }]);
  });

  it("POST /open-port refuses bad targets with 400", async () => {
    const { base, opened } = await start();
    for (const body of ["{bad", {}, { node: "pc-3" }, { port: 5900 }, { node: "", port: 5900 }, { node: "pc 3", port: 5900 }, { node: "pc-3;rm", port: 5900 }, { node: "pc-3", port: 0 }, { node: "pc-3", port: 65536 }, { node: "pc-3", port: 59.5 }, { node: "pc-3", port: "5900" }]) {
      const r = await postJson(`${base}/open-port`, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(typeof ((await r.json()) as { error: unknown }).error).toBe("string");
    }
    expect(opened).toEqual([]);
  });

  it("POST /open-port answers 501 until Open port is wired, and 500 with the message when it fails", async () => {
    const a = await start({ openPort: undefined });
    const r = await postJson(`${a.base}/open-port`, { node: "pc-3", port: 5900 });
    expect(r.status).toBe(501);
    expect(((await r.json()) as { error: string }).error).toMatch(/open port/i);
    const b = await start({
      openPort: () => {
        throw new Error("pc-3 is offline");
      },
    });
    const r2 = await postJson(`${b.base}/open-port`, { node: "pc-3", port: 5900 });
    expect(r2.status).toBe(500);
    expect(((await r2.json()) as { error: string }).error).toContain("pc-3 is offline");
  });

  it("refuses any request with an Origin header (a web page) with 403", async () => {
    const { base, opened } = await start();
    const g = await fetch(`${base}/sessions`, { headers: { origin: "http://example.invalid" } });
    expect(g.status).toBe(403);
    await g.body?.cancel();
    const p = await postJson(`${base}/open-port`, { node: "pc-3", port: 5900 }, { origin: "http://localhost:1420" });
    expect(p.status).toBe(403);
    await p.body?.cancel();
    expect(opened).toEqual([]);
  });

  it("answers 404 for unknown paths and 405 for wrong methods", async () => {
    const { base } = await start();
    const n = await fetch(`${base}/nope`);
    expect(n.status).toBe(404);
    expect(typeof ((await n.json()) as { error: unknown }).error).toBe("string");
    const m = await fetch(`${base}/sessions`, { method: "DELETE" });
    expect(m.status).toBe(405);
    await m.body?.cancel();
    const m2 = await fetch(`${base}/open-port`);
    expect(m2.status).toBe(405);
    await m2.body?.cancel();
  });

  it("close() stops it and can be called twice", async () => {
    const { base, srv } = await start();
    await srv.close();
    await srv.close();
    await expect(fetch(`${base}/sessions`)).rejects.toThrow();
  });
});
