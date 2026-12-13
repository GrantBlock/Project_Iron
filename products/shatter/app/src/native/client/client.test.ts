// @vitest-environment node
// T2 acceptance (Lydia, written before the code): the Shatter host server and Connected PCs over real HTTP on
// 127.0.0.1, ephemeral ports and temp save locations. "Two PCs" = two client instances; the SSE subscriber is client C.
//
// What the app must provide:
//   `src/native/host/server.ts`
//     createHostServer(deps: { http: typeof import("node:http"); crypto: typeof import("node:crypto");
//                              storage: SessionStorage (src/native/host/storage.ts); accessHash: string (hashPassword) })
//       → { listen(port: number, host: string): Promise<number>   resolves with the bound port (port 0 = ephemeral)
//           close(): Promise<void> }                              also ends open /events streams, so it never hangs;
//                                                                  calling it again resolves too
//     Every request needs header `x-shatter-key: <access password>`; missing or wrong → 401 (JSON { error }), checked
//     before anything else. JSON in and out (content-type application/json).
//       GET    /sessions                → 200 Session[] (storage.list() order)
//       POST   /sessions  {name,tags?,state?,pinned?} → 201 Session; bad JSON / bad fields / empty name → 400
//       GET    /sessions/:id            → 200 Session | 404
//       PUT    /sessions/:id  {name?,state?,pinned?,tags?} → 200 Session | 404 | 400 (bad JSON or field)
//       DELETE /sessions/:id            → 204 | 404
//       GET    /sessions/:id/export.zip → 200 content-type application/zip (storage.exportZip) | 404
//       GET    /events                  → 200 content-type text/event-stream; one SSE message per change:
//                                           "event: session-created\ndata: <Session JSON>\n\n"
//                                           "event: session-changed\ndata: <Session JSON>\n\n"
//                                           "event: session-removed\ndata: {\"id\":\"<id>\"}\n\n"
//                                         (comment lines ": ..." allowed as keep-alives)
//       anything else                    → 404; an id that is not a session (also "..%2F..") never gives 200
//   `src/native/client/index.ts`
//     createClient(opts: { baseUrl: string; password: string; fetch?: typeof fetch }): ShatterClient
//     ShatterClient {
//       list(): Promise<Session[]>; get(id): Promise<Session | null>  (404 → null)
//       create(input: { name: string; tags?: string[]; state?: SessionState; pinned?: boolean }): Promise<Session>
//       update(id, patch): Promise<Session>; remove(id): Promise<void>; exportZip(id): Promise<Uint8Array>
//       subscribe(onEvent: (e: SessionEvent) => void): Promise<() => void>
//         resolves once the /events response has arrived (status 200), with a function that closes the stream
//     }
//     SessionEvent = { type: "session-created" | "session-changed"; session: Session } | { type: "session-removed"; id: string }
//     Any non-2xx answer (other than get's 404) rejects with ShatterHttpError (exported) with `status: number`.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import * as http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import { hashPassword } from "../host/access";
import { createHostServer } from "../host/server";
import { createStorage } from "../host/storage";
import { createClient, ShatterHttpError, type SessionEvent } from "./index";

const PASSWORD = "test-access-password";
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function startHost() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "shatter-host-")));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const storage = createStorage({ fs, path, root });
  const server = createHostServer({ http, crypto, storage, accessHash: hashPassword(PASSWORD, crypto) });
  const port = await server.listen(0, "127.0.0.1");
  cleanups.push(() => server.close());
  expect(port).toBeGreaterThan(0);
  return { root, storage, server, port, baseUrl: `http://127.0.0.1:${port}` };
}

const raw = (baseUrl: string, route: string, init: RequestInit & { key?: string | null } = {}) => {
  const { key = PASSWORD, headers, ...rest } = init;
  const h = new Headers(headers);
  if (key !== null) h.set("x-shatter-key", key);
  return fetch(baseUrl + route, { ...rest, headers: h });
};
const json = { "content-type": "application/json" };

/** Collect events from a client; `next(pred)` resolves with the first matching event within `ms`. */
function collector() {
  const events: SessionEvent[] = [];
  const waiters: { pred: (e: SessionEvent) => boolean; resolve: (e: SessionEvent) => void }[] = [];
  const on = (e: SessionEvent) => {
    events.push(e);
    for (const w of [...waiters]) if (w.pred(e)) {
      waiters.splice(waiters.indexOf(w), 1);
      w.resolve(e);
    }
  };
  const next = (pred: (e: SessionEvent) => boolean, ms = 2000) =>
    new Promise<SessionEvent>((resolve, reject) => {
      const had = events.find(pred);
      if (had) return resolve(had);
      const timer = setTimeout(() => reject(new Error(`no matching event within ${ms} ms; got ${JSON.stringify(events)}`)), ms);
      waiters.push({ pred, resolve: (e) => (clearTimeout(timer), resolve(e)) });
    });
  return { events, on, next };
}

describe("Shatter host server and Connected PCs", () => {
  it("a wrong or missing access password gets 401 on every route", async () => {
    const { baseUrl } = await startHost();
    for (const key of [null, "", "wrong", `${PASSWORD}x`, PASSWORD.toUpperCase()]) {
      for (const [method, route] of [["GET", "/sessions"], ["POST", "/sessions"], ["GET", "/sessions/x"], ["PUT", "/sessions/x"], ["DELETE", "/sessions/x"], ["GET", "/sessions/x/export.zip"], ["GET", "/events"], ["GET", "/nope"]]) {
        const res = await raw(baseUrl, route, { method, key, headers: json, body: method === "POST" || method === "PUT" ? '{"name":"x"}' : undefined });
        expect(res.status, `${method} ${route} key=${String(key)}`).toBe(401);
        await res.body?.cancel();
      }
    }
    const bad = createClient({ baseUrl, password: "wrong" });
    await expect(bad.list()).rejects.toBeInstanceOf(ShatterHttpError);
    await expect(bad.list()).rejects.toMatchObject({ status: 401 });
    await expect(bad.create({ name: "x" })).rejects.toMatchObject({ status: 401 });
    await expect(bad.subscribe(() => undefined)).rejects.toMatchObject({ status: 401 });
  });

  it("a session created on a Connected PC is on the host and reaches the other PC within 2 s (SSE)", async () => {
    const host = await startHost();
    const b = createClient({ baseUrl: host.baseUrl, password: PASSWORD });
    const c = createClient({ baseUrl: host.baseUrl, password: PASSWORD });
    const seen = collector();
    const stop = await c.subscribe(seen.on);
    cleanups.push(() => stop());

    const t0 = Date.now();
    const created = await b.create({ name: "From PC 1", tags: ["t2"] });
    const ev = await seen.next((e) => e.type === "session-created" && e.session.id === created.id);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(ev).toEqual({ type: "session-created", session: created });
    expect(created).toMatchObject({ name: "From PC 1", state: "wip", pinned: false, tags: ["t2"] });

    // On the host: in its storage (its save location) and in GET /sessions for every PC.
    expect(host.storage.get(created.id)).toEqual(created);
    expect(fs.existsSync(path.join(host.root, created.slug, "session.json"))).toBe(true);
    expect((await c.list()).map((s) => s.id)).toEqual([created.id]);
    expect(await c.get(created.id)).toEqual(created);

    const changed = await b.update(created.id, { name: "Renamed", state: "usable", pinned: true });
    expect(changed).toMatchObject({ id: created.id, name: "Renamed", state: "usable", pinned: true });
    expect(await seen.next((e) => e.type === "session-changed" && e.session.name === "Renamed")).toEqual({ type: "session-changed", session: changed });

    await b.remove(created.id);
    expect(await seen.next((e) => e.type === "session-removed")).toEqual({ type: "session-removed", id: created.id });
    expect(await c.list()).toEqual([]);
    expect(await c.get(created.id)).toBeNull();
    expect(Date.now() - t0).toBeLessThan(6000);
  });

  it("the wire format: REST status codes and raw SSE messages", async () => {
    const { baseUrl } = await startHost();
    const res = await raw(baseUrl, "/events");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    const reader = res.body!.getReader();
    let text = "";
    const readUntil = async (needle: string | RegExp) => {
      const end = Date.now() + 2000;
      while (typeof needle === "string" ? !text.includes(needle) : !needle.test(text)) {
        if (Date.now() > end) throw new Error(`SSE stream did not contain ${needle}: ${text}`);
        const { value, done } = await reader.read();
        if (done) throw new Error(`SSE stream ended: ${text}`);
        text += new TextDecoder().decode(value);
      }
    };

    expect((await raw(baseUrl, "/sessions")).status).toBe(200);
    const post = await raw(baseUrl, "/sessions", { method: "POST", headers: json, body: JSON.stringify({ name: "Wire" }) });
    expect(post.status).toBe(201);
    const s = (await post.json()) as { id: string; name: string; slug: string };
    await readUntil(/event: session-created\ndata: .*\n\n/);
    const created = /event: session-created\ndata: (.*)\n\n/.exec(text);
    expect(created, text).not.toBeNull();
    expect(JSON.parse(created![1])).toEqual(s);

    expect((await raw(baseUrl, "/sessions", { method: "POST", headers: json, body: "{not json" })).status).toBe(400);
    expect((await raw(baseUrl, "/sessions", { method: "POST", headers: json, body: '{"name":"  "}' })).status).toBe(400);
    expect((await raw(baseUrl, `/sessions/${s.id}`, { method: "PUT", headers: json, body: '{"state":"done"}' })).status).toBe(400);
    expect((await raw(baseUrl, `/sessions/${s.id}`, { method: "PUT", headers: json, body: "{" })).status).toBe(400);
    expect((await raw(baseUrl, "/sessions/no-such-id")).status).toBe(404);
    expect((await raw(baseUrl, "/sessions/no-such-id", { method: "PUT", headers: json, body: '{"name":"x"}' })).status).toBe(404);
    expect((await raw(baseUrl, "/sessions/no-such-id", { method: "DELETE" })).status).toBe(404);
    expect((await raw(baseUrl, "/sessions/no-such-id/export.zip")).status).toBe(404);
    expect((await raw(baseUrl, "/sessions/..%2F..%2Fsession.json")).status).not.toBe(200);
    expect((await raw(baseUrl, "/nope")).status).toBe(404);

    const zip = await raw(baseUrl, `/sessions/${s.id}/export.zip`);
    expect(zip.status).toBe(200);
    expect(zip.headers.get("content-type")).toMatch(/^application\/zip/);
    const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    // A "<slug>/" folder entry of its own is allowed (fflate writes one).
    expect(Object.keys(entries).filter((k) => k !== `${s.slug}/`).sort()).toEqual([`${s.slug}/clips/`, `${s.slug}/session.json`, `${s.slug}/shortcuts.json`, `${s.slug}/summaries/`]);
    expect(JSON.parse(strFromU8(entries[`${s.slug}/session.json`]))).toMatchObject({ id: s.id, name: "Wire" });

    const put = await raw(baseUrl, `/sessions/${s.id}`, { method: "PUT", headers: json, body: '{"name":"Wire 2"}' });
    expect(put.status).toBe(200);
    await readUntil("session-changed");
    await readUntil("Wire 2");
    const del = await raw(baseUrl, `/sessions/${s.id}`, { method: "DELETE" });
    expect(del.status).toBe(204);
    await readUntil(/event: session-removed\ndata: .*\n\n/);
    const removed = /event: session-removed\ndata: (.*)\n\n/.exec(text.slice(text.indexOf("event: session-removed")));
    expect(JSON.parse(removed![1])).toEqual({ id: s.id });
    await reader.cancel();
  });

  it("the client exports a zip; close() ends open event streams", async () => {
    const host = await startHost();
    const b = createClient({ baseUrl: host.baseUrl, password: PASSWORD });
    const s = await b.create({ name: "Zip" });
    const entries = unzipSync(await b.exportZip(s.id));
    expect(Object.keys(entries)).toContain(`${s.slug}/session.json`);
    await expect(b.update("no-such-id", { name: "x" })).rejects.toMatchObject({ status: 404 });
    await expect(b.update(s.id, { state: "done" as never })).rejects.toMatchObject({ status: 400 });

    await b.subscribe(() => undefined);
    const t0 = Date.now();
    await host.server.close();
    expect(Date.now() - t0).toBeLessThan(2000);
    await expect(b.list()).rejects.toThrow();
  });

  it("two hosts on different ports keep their own save locations", async () => {
    const one = await startHost();
    const two = await startHost();
    expect(one.port).not.toBe(two.port);
    const s = await createClient({ baseUrl: one.baseUrl, password: PASSWORD }).create({ name: "Only on one" });
    expect(two.storage.get(s.id)).toBeNull();
    expect(await createClient({ baseUrl: two.baseUrl, password: PASSWORD }).list()).toEqual([]);
  });
});
