// createClient: the one object Hoard talks to Netting core through. No DOM: fetch, storage and the clock are passed in.
import type { ZodType } from "zod";
import { Clip, FragSession, Health, MobilePort, NodeStatus, Page } from "@hoard/netting-api";
import { type Clock, systemClock } from "./backoff";
import { Cache, type Cached } from "./cache";
import { createCore, type Core, type FetchLike, type RequestOptions, type Signal } from "./core";
import { isTransient, NettingError } from "./errors";
import { createEvents, type Events } from "./events";
import { Outbox } from "./outbox";
import type { Storage } from "./storage";

export type ClientOptions = {
  /** The Netting origin, e.g. https://[netting-host]; the client adds /api/v1. */
  baseUrl: string;
  /** The device token (memory only; never written to storage). null until paired. */
  token: string | null;
  fetch: FetchLike | typeof fetch;
  storage: Storage;
  clock?: Clock;
  random?: () => number;
  /** Retries of network errors and 502/503/504 per request (default 3). */
  retries?: number;
  /** File-body cache limit (default 100 MB). */
  maxBodyBytes?: number;
};

export type Client = {
  ready: Promise<void>;
  setToken(token: string | null): void;
  revoked: Signal;
  health(): Promise<Cached<Health>>;
  nodes(): Promise<Cached<Page<NodeStatus>>>;
  clips(): Promise<Cached<Page<Clip>>>;
  sessions(): Promise<Cached<Page<FragSession>>>;
  ports(): Promise<Cached<Page<MobilePort>>>;
  request<T = unknown>(o: RequestOptions<T>): Promise<T>;
  events: Events;
  outbox: Outbox;
  cache: Cache;
  /** Internal parts, for uploadFile and later tasks. */
  readonly core: Core;
  readonly storage: Storage;
};

export function createClient(o: ClientOptions): Client {
  const clock = o.clock ?? systemClock;
  const random = o.random ?? Math.random;
  const userFetch = o.fetch as FetchLike;
  const core = createCore({
    baseUrl: o.baseUrl,
    token: o.token,
    // Called through a wrapper so a bound/global fetch keeps its `this`.
    fetch: (input, init) => userFetch(input, init),
    clock,
    random,
    retries: o.retries ?? 3,
  });
  const cache = new Cache({ storage: o.storage, clock, maxBodyBytes: o.maxBodyBytes });
  const outbox = new Outbox({ core, storage: o.storage });
  const events = createEvents(core);
  // SPEC Connection model 4, Revoked: the cache is wiped when the token is refused (the app drops the token, H3).
  core.revoked.subscribe(() => void cache.wipe().catch(() => undefined));

  /** Read-through with ETag: sends If-None-Match from the stored entry; a 304 re-stamps it as current. */
  async function cachedGet<T>(key: string, path: string, schema: ZodType<T>, conditional: boolean): Promise<Cached<T>> {
    await outbox.ready;
    const stored = await cache.getEntry<T>(key);
    try {
      const headers: Record<string, string> = {};
      if (conditional && stored?.etag) headers["if-none-match"] = stored.etag;
      const res = await core.exchange({ method: "GET", path, headers, schema });
      if (res.status === 304 && stored) {
        const entry = await cache.putJson(key, stored.data, stored.etag);
        return { data: stored.data, asOf: entry.asOf, fromCache: false };
      }
      if (res.status === 304) throw new NettingError(304, "bad_response", "Not modified, but nothing is cached.");
      const entry = await cache.putJson(key, res.data, res.headers.get("etag") ?? undefined);
      return { data: res.data, asOf: entry.asOf, fromCache: false };
    } catch (e) {
      if (isTransient(e) && stored) return { data: stored.data, asOf: stored.asOf, fromCache: true };
      throw e;
    }
  }

  return {
    ready: outbox.ready,
    setToken: (t) => core.setToken(t),
    revoked: core.revoked,
    health: () => cachedGet("health", "/health", Health, false),
    nodes: () => cachedGet("nodes", "/nodes", Page(NodeStatus), true),
    clips: () => cachedGet("clips", "/jolt/clips?scope=shared", Page(Clip), true),
    sessions: () => cachedGet("sessions", "/frag/sessions", Page(FragSession), true),
    ports: () => cachedGet("ports", "/ports?mobile=true", Page(MobilePort), true),
    request: (r) => core.request(r),
    events,
    outbox,
    cache,
    core,
    storage: o.storage,
  };
}
