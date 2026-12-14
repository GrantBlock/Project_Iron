// Read-through cache stamped "as of" (SPEC Connection model 5) and an LRU store for opened file bodies
// (100 MB by default, OPEN-13 A). Everything lives in the storage adapter under `cache/`, so a restart sees it.
import { type Clock, systemClock } from "./backoff";
import { isTransient } from "./errors";
import type { Storage } from "./storage";

export const DEFAULT_MAX_BODY_BYTES = 100 * 1024 * 1024;

const JSON_PREFIX = "cache/json/";
const BODY_PREFIX = "cache/body/";
const BODY_INDEX = "cache/body-index";

export type CacheEntry<T> = { data: T; asOf: number; etag?: string };
export type Cached<T> = { data: T; asOf: number; fromCache: boolean };
type BodyIndex = { seq: number; items: Record<string, { size: number; used: number }> };

export class Cache {
  private readonly storage: Storage;
  private readonly clock: Clock;
  readonly maxBodyBytes: number;
  private index: Promise<BodyIndex> | null = null;
  /** Body operations run one at a time so the index stays consistent. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor({ storage, clock, maxBodyBytes }: { storage: Storage; clock?: Clock; maxBodyBytes?: number }) {
    this.storage = storage;
    this.clock = clock ?? systemClock;
    this.maxBodyBytes = maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  }

  // ---- JSON entries ----

  async getJson<T = unknown>(key: string): Promise<{ data: T; asOf: number } | undefined> {
    const e = await this.getEntry<T>(key);
    return e ? { data: e.data, asOf: e.asOf } : undefined;
  }

  /** The stored entry with its ETag (the client's conditional reads use it). */
  async getEntry<T = unknown>(key: string): Promise<CacheEntry<T> | undefined> {
    const e = (await this.storage.get(JSON_PREFIX + key)) as CacheEntry<T> | undefined;
    return e && typeof e === "object" && "asOf" in e ? e : undefined;
  }

  async putJson<T>(key: string, data: T, etag?: string): Promise<CacheEntry<T>> {
    const entry: CacheEntry<T> = { data, asOf: this.clock.now(), ...(etag ? { etag } : {}) };
    await this.storage.set(JSON_PREFIX + key, entry);
    return entry;
  }

  /** Fetch and store; on a network error or 5xx answer the stored copy (with its old stamp), else rethrow. */
  async readThrough<T>(key: string, fetcher: () => Promise<T>): Promise<Cached<T>> {
    try {
      const data = await fetcher();
      const entry = await this.putJson(key, data);
      return { data, asOf: entry.asOf, fromCache: false };
    } catch (e) {
      if (isTransient(e)) {
        const hit = await this.getJson<T>(key);
        if (hit) return { ...hit, fromCache: true };
      }
      throw e;
    }
  }

  // ---- File bodies (LRU by last getBody/putBody) ----

  private loadIndex(): Promise<BodyIndex> {
    this.index ??= this.storage.get(BODY_INDEX).then((v) => {
      const idx = v as BodyIndex | undefined;
      return idx && typeof idx === "object" && idx.items ? { seq: idx.seq ?? 0, items: { ...idx.items } } : { seq: 0, items: {} };
    });
    return this.index;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private total(idx: BodyIndex) {
    return Object.values(idx.items).reduce((n, i) => n + i.size, 0);
  }

  /** Store a body; false when it is bigger than the whole limit (then nothing is evicted). */
  putBody(id: string, bytes: Uint8Array): Promise<boolean> {
    return this.serial(async () => {
      if (bytes.byteLength > this.maxBodyBytes) return false;
      const idx = await this.loadIndex();
      delete idx.items[id];
      const lru = Object.entries(idx.items).sort((a, b) => a[1].used - b[1].used);
      let total = this.total(idx);
      const evicted: string[] = [];
      for (const [old, meta] of lru) {
        if (total + bytes.byteLength <= this.maxBodyBytes) break;
        delete idx.items[old];
        total -= meta.size;
        evicted.push(old);
      }
      // Index first, then the bodies: a crash in between leaves orphan bodies (harmless), never an over-count.
      await this.storage.set(BODY_INDEX, idx);
      for (const old of evicted) await this.storage.delete(BODY_PREFIX + old);
      await this.storage.set(BODY_PREFIX + id, bytes.slice());
      idx.items[id] = { size: bytes.byteLength, used: ++idx.seq };
      await this.storage.set(BODY_INDEX, idx);
      return true;
    });
  }

  getBody(id: string): Promise<Uint8Array | undefined> {
    return this.serial(async () => {
      const idx = await this.loadIndex();
      if (!idx.items[id]) return undefined;
      const v = await this.storage.get(BODY_PREFIX + id);
      if (!(v instanceof Uint8Array)) {
        delete idx.items[id];
        await this.storage.set(BODY_INDEX, idx);
        return undefined;
      }
      idx.items[id].used = ++idx.seq;
      await this.storage.set(BODY_INDEX, idx);
      return v;
    });
  }

  bodyBytes(): Promise<number> {
    return this.serial(async () => this.total(await this.loadIndex()));
  }

  /** Remove every cached entry and body (used when the token is revoked). */
  wipe(): Promise<void> {
    return this.serial(async () => {
      for (const k of await this.storage.keys("cache/")) await this.storage.delete(k);
      this.index = Promise.resolve({ seq: 0, items: {} });
    });
  }
}
