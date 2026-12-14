import { afterEach, describe, expect, it } from "vitest";
import type { FileEntry, NodeStatus, SseEvent } from "@hoard/netting-api";
import type { Cached, Client, SubscribeOptions } from "@hoard/netting-client";
import { homeStore, markStale, newestFiles, refreshNodes, refreshRecent, startHome, stopHome, upsertNode } from "./store";

// H4 review r1, must-fix 3: the store's merge rules, with a fake client whose nodes(), request(), cache and events
// are driven by the test.

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

const node = (id: string, over: Partial<NodeStatus> = {}): NodeStatus => ({
  id, name: `[${id}]`, os: "windows", online: true, lastSeen: null, path: "direct", apps: [], ...over,
});
const file = (name: string, modifiedAt: string, kind: "file" | "folder" = "file"): FileEntry => ({
  id: name, path: `/Shared/${name}`, name, kind, mime: "text/plain", size: 0, modifiedAt, modifiedBy: "[pc-1]", etag: "e",
});
const page = <T,>(items: T[]) => ({ items, nextCursor: null });

function fakeClient(cache: Record<string, { data: unknown; asOf: number }> = {}) {
  const nodeCalls: Deferred<Cached<{ items: NodeStatus[]; nextCursor: null }>>[] = [];
  const recentCalls: Deferred<{ items: FileEntry[]; nextCursor: null }>[] = [];
  const writes: { key: string; data: unknown }[] = [];
  let onEvent: ((e: SseEvent) => void) | null = null;
  let opts: SubscribeOptions = {};
  let unsubscribed = 0;
  let seq = 0;
  const client = {
    nodes: () => {
      const d = deferred<Cached<{ items: NodeStatus[]; nextCursor: null }>>();
      nodeCalls.push(d);
      return d.promise;
    },
    request: () => {
      const d = deferred<{ items: FileEntry[]; nextCursor: null }>();
      recentCalls.push(d);
      return d.promise;
    },
    cache: {
      getJson: async (key: string) => cache[key],
      putJson: async (key: string, data: unknown) => {
        writes.push({ key, data });
        cache[key] = { data, asOf: Date.now() };
        return { data, asOf: Date.now() };
      },
    },
    events: {
      subscribe: (fn: (e: SseEvent) => void, o: SubscribeOptions = {}) => {
        onEvent = fn;
        opts = o;
        return () => void unsubscribed++;
      },
    },
  } as unknown as Client;
  return {
    client,
    nodeCalls,
    recentCalls,
    writes,
    emit: (n: NodeStatus) => onEvent?.({ id: String(++seq), type: "node.status", data: n }),
    open: () => opts.onState?.("open"),
    get unsubscribed() {
      return unsubscribed;
    },
  };
}
const live = (items: NodeStatus[]) => ({ data: page(items), asOf: 1000, fromCache: false });
const ids = () => (homeStore.get().nodes ?? []).map((n) => `${n.id}:${n.online ? "on" : "off"}`);

afterEach(() => stopHome());

describe("H4 home store: pure helpers", () => {
  it("upsertNode replaces by id or appends", () => {
    expect(upsertNode([node("a"), node("b")], node("a", { online: false })).map((n) => n.online)).toEqual([false, true]);
    expect(upsertNode([node("a")], node("c")).map((n) => n.id)).toEqual(["a", "c"]);
  });
  it("newestFiles: files only, newest first, at most 5", () => {
    const items = [1, 2, 3, 4, 5, 6].map((n) => file(`f${n}`, `2030-01-0${n}T00:00:00.000Z`));
    items.push(file("folder", "2031-01-01T00:00:00.000Z", "folder"));
    expect(newestFiles(items).map((f) => f.name)).toEqual(["f6", "f5", "f4", "f3", "f2"]);
  });
});

describe("H4 home store: nodes", () => {
  it("cache first (not live), then the GET makes it live", async () => {
    const f = fakeClient({ nodes: { data: page([node("a")]), asOf: 500 } });
    startHome(f.client);
    await tick();
    expect(homeStore.get()).toMatchObject({ live: false, nodesAsOf: 500 });
    f.nodeCalls[0].resolve(live([node("a"), node("b")]));
    await tick();
    expect(homeStore.get()).toMatchObject({ live: true, nodesAsOf: 1000 });
    expect(ids()).toEqual(["a:on", "b:on"]);
  });

  it("must-fix 1: an event before any list waits, is merged into the first list and never overwrites the cache", async () => {
    const f = fakeClient();
    startHome(f.client);
    await tick(); // the first GET is on its way
    f.emit(node("b", { online: false }));
    expect(homeStore.get().nodes).toBeNull();
    expect(f.writes.filter((w) => w.key === "nodes")).toEqual([]);
    await tick();
    f.nodeCalls[0].resolve(live([node("a"), node("b")]));
    await tick();
    expect(ids()).toEqual(["a:on", "b:off"]);
  });

  it("must-fix 1: an early event is merged into the cached list too", async () => {
    const f = fakeClient({ nodes: { data: page([node("a"), node("b")]), asOf: 500 } });
    startHome(f.client);
    f.emit(node("b", { online: false }));
    await tick();
    expect(ids()).toEqual(["a:on", "b:off"]);
    expect(homeStore.get().live).toBe(false);
  });

  it("an event while a GET is on its way beats that GET's copy", async () => {
    const f = fakeClient();
    startHome(f.client);
    await tick();
    f.nodeCalls[0].resolve(live([node("a")]));
    await tick();
    void refreshNodes();
    await tick();
    f.emit(node("a", { online: false }));
    f.nodeCalls[1].resolve(live([node("a", { online: true })]));
    await tick();
    expect(ids()).toEqual(["a:off"]);
    // the event wrote the full list to the cache
    expect(f.writes.at(-1)).toEqual({ key: "nodes", data: page([node("a", { online: false })]) });
  });

  it("must-fix 2: a GET that fell back to the cache never replaces the shown list and marks it stale", async () => {
    const f = fakeClient();
    startHome(f.client);
    await tick();
    f.nodeCalls[0].resolve(live([node("a"), node("b")]));
    await tick();
    expect(homeStore.get().live).toBe(true);
    f.open(); // a stream reopen re-reads /nodes
    await tick();
    f.nodeCalls[1].resolve({ data: page([node("a", { online: false })]), asOf: 10, fromCache: true });
    await tick();
    expect(ids()).toEqual(["a:on", "b:on"]);
    expect(homeStore.get()).toMatchObject({ live: false, nodesAsOf: 1000 });
  });

  it("a cache fallback fills an empty strip, not live", async () => {
    const f = fakeClient();
    startHome(f.client);
    await tick();
    f.nodeCalls[0].resolve({ data: page([node("a")]), asOf: 10, fromCache: true });
    await tick();
    expect(homeStore.get()).toMatchObject({ live: false, nodesAsOf: 10 });
  });

  it("stop unsubscribes, resets the data, and a stale run's answers are ignored", async () => {
    const f = fakeClient();
    startHome(f.client);
    await tick();
    stopHome();
    expect(f.unsubscribed).toBe(1);
    f.nodeCalls[0].resolve(live([node("a")]));
    f.emit(node("z"));
    await tick();
    expect(homeStore.get().nodes).toBeNull();
  });

  it("markStale turns live data unconfirmed", async () => {
    const f = fakeClient();
    startHome(f.client);
    await tick();
    f.nodeCalls[0].resolve(live([node("a")]));
    await tick();
    markStale();
    expect(homeStore.get().live).toBe(false);
  });
});

describe("H4 home store: recent", () => {
  it("startHome reads Recent after the cache (nit 2); a cached list is not live", async () => {
    const f = fakeClient({ recent: { data: page([file("old.md", "2030-01-01T00:00:00.000Z")]), asOf: 7 } });
    startHome(f.client);
    await tick();
    await tick();
    expect(homeStore.get()).toMatchObject({ recentLive: false, recentAsOf: 7 });
    expect(f.recentCalls).toHaveLength(1);
    f.recentCalls[0].resolve(page([file("new.md", "2030-02-01T00:00:00.000Z")]));
    await tick();
    expect(homeStore.get().recent?.map((x) => x.name)).toEqual(["new.md"]);
    expect(homeStore.get().recentLive).toBe(true);
  });

  it("nit 1: an older answer that resolves last is ignored", async () => {
    const f = fakeClient();
    startHome(f.client);
    await tick();
    await tick();
    void refreshRecent();
    f.recentCalls[1].resolve(page([file("newer.md", "2030-02-01T00:00:00.000Z")]));
    await tick();
    f.recentCalls[0].resolve(page([file("older.md", "2030-01-01T00:00:00.000Z")]));
    await tick();
    expect(homeStore.get().recent?.map((x) => x.name)).toEqual(["newer.md"]);
  });
});
