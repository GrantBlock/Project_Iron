// @vitest-environment node
// T7 part B, the Connected PC's client (Lydia, written before the code): REST + Server-Sent Events over `fetch` (passed in) to the host
// server of hostServer.ts, with a fake fetch. Real wiring against a real server is in t7-multi-instance.test.ts.
//
// Contract for Hrongar (Coder), packages/scope/client.ts:
//   createClient({ baseUrl, password, fetch? }): {
//     list(): Promise<SharedThread[]>                 GET  /threads
//     get(id): Promise<SharedThread | null>           GET  /threads/<id>; 404 -> null
//     push(thread): Promise<SharedThread>             PUT  /threads/<id>, JSON body, resolves with the host's merged thread
//     subscribe(onEvent: (e: { type: "thread-changed"; thread: SharedThread }) => void, onEnd?: () => void): Promise<() => void>
//                                                      GET  /events; resolves once the answer is 200 with a function that closes the stream;
//                                                      onEnd runs when the stream ends by itself, not after the returned function closed it
//   }
//   Every request carries `x-frag-key: <password>`; baseUrl may end with "/". Ids are URL-encoded.
//   A non-2xx answer rejects with ScopeHttpError (exported; `status`; 401 message "The Frag host refused the access password. Check it in Settings → This computer.").
//   A fetch that throws (host away, network down, timeout) rejects with HostUnreachable (exported), never with a raw TypeError.
//   push() sends the thread as JSON without `image` and `dataUrl` anywhere in it (no pictures ever go to the host).
import { describe, expect, it } from "vitest";
import { createClient, HostUnreachable, ScopeHttpError } from "./client";

const T = { id: "t 1", title: "Pump", scope: "shared", ownerPc: "PC-A", updatedAt: "2026-12-12T10:00:00.000Z", current: null, shots: [], messages: [{ id: "m1", role: "grant", text: "hi", at: 1 }] };
const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fake(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit; headers: Headers }[] = [];
  const fetchFake = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init, headers: new Headers(init.headers) });
    return handler(String(url), init);
  }) as unknown as typeof fetch;
  return { calls, client: createClient({ baseUrl: "http://host.test:3700/", password: "pw", fetch: fetchFake }) };
}

describe("the Frag host client", () => {
  it("list: GET /threads with the key", async () => {
    const f = fake(() => json(200, [T]));
    expect(await f.client.list()).toEqual([T]);
    expect(f.calls[0].url).toBe("http://host.test:3700/threads");
    expect(f.calls[0].headers.get("x-frag-key")).toBe("pw");
  });

  it("get: the thread, or null for 404; the id is URL-encoded", async () => {
    const f = fake((url) => (url.endsWith("missing") ? json(404, { error: "no" }) : json(200, T)));
    expect(await f.client.get("t 1")).toEqual(T);
    expect(f.calls[0].url).toBe("http://host.test:3700/threads/t%201");
    expect(await f.client.get("missing")).toBeNull();
  });

  it("push: PUT with the thread as JSON, resolves with the merged thread", async () => {
    const merged = { ...T, messages: [...T.messages, { id: "m2", role: "frag", text: "ok", at: 2 }] };
    const f = fake(() => json(200, merged));
    expect(await f.client.push(T)).toEqual(merged);
    expect(f.calls[0].init.method).toBe("PUT");
    expect(f.calls[0].url).toBe("http://host.test:3700/threads/t%201");
    expect(JSON.parse(String(f.calls[0].init.body))).toEqual(T);
  });

  it("push never sends pictures", async () => {
    const f = fake(() => json(200, T));
    const withPics = { ...T, shots: [{ id: "s", name: "n", path: "/p.png", takenAt: "x", dataUrl: "data:image/png;base64,AAA" }], messages: [{ ...T.messages[0], image: "data:image/png;base64,BBB" }] };
    await f.client.push(withPics);
    const body = String(f.calls[0].init.body);
    expect(body).not.toContain("data:");
    expect(body).not.toContain('"image"');
    expect(body).not.toContain("dataUrl");
  });

  it("a non-2xx answer rejects with ScopeHttpError and its status; 401 names the password", async () => {
    const f = fake(() => json(401, { error: "x" }));
    const e = await f.client.list().then(
      () => null,
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(ScopeHttpError);
    expect((e as ScopeHttpError).status).toBe(401);
    expect((e as Error).message).toBe("The Frag host refused the access password. Check it in Settings → This computer.");
    const g = fake(() => json(500, { error: "boom" }));
    await expect(g.client.push(T)).rejects.toMatchObject({ status: 500 });
  });

  it("a fetch that throws is HostUnreachable (host away), for every call", async () => {
    const f = fake(() => {
      throw new TypeError("fetch failed");
    });
    for (const run of [() => f.client.list(), () => f.client.get("a"), () => f.client.push(T), () => f.client.subscribe(() => undefined)]) {
      const e = await run().then(
        () => null,
        (x: unknown) => x,
      );
      expect(e).toBeInstanceOf(HostUnreachable);
      expect(e).not.toBeInstanceOf(TypeError);
    }
  });

  it("subscribe: parses thread-changed events, ignores keep-alive comments, onEnd runs when the stream ends by itself", async () => {
    const enc = new TextEncoder();
    const body = new ReadableStream({
      start(c) {
        c.enqueue(enc.encode(`: keep-alive\n\nevent: thread-changed\ndata: ${JSON.stringify(T)}\n\n`));
        setTimeout(() => c.close(), 20);
      },
    });
    const f = fake(() => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }));
    const events: unknown[] = [];
    let ended = 0;
    const stop = await f.client.subscribe((e) => events.push(e), () => ended++);
    await new Promise((r) => setTimeout(r, 80));
    expect(events).toEqual([{ type: "thread-changed", thread: T }]);
    expect(ended).toBe(1);
    stop();
    expect(ended).toBe(1);
    expect(f.calls[0].url).toBe("http://host.test:3700/events");
  });
});
