// The app's one Netting client (H2). Created on first use (at App mount, not at import). Before pairing it talks to
// the page's own origin (Hoard is served by Netting at https://[netting-host]/hoard/); a successful pairing points it
// at the payload's origin (H3) with `pointClient`. The token is set by the pairing session (src/pairing/session.ts).
//
// Wipe fence (review r1, must-fix 1): every client writes through its own *fenced* view of the one IndexedDB storage.
// `retireClient()` closes that view (later writes are dropped, reads see nothing) and starts a new client on a new
// view, so a request, cache fill or outbox flush that was still running when the phone was forgotten or revoked
// cannot put data from the old pairing back.
import { createClient, createMemoryStorage, type Client, type Storage } from "@hoard/netting-client";
import { createAppStorage } from "./idbStorage";

type Fenced = Storage & { close(): void; readonly closed: boolean };

/** A view of `inner` that turns into a no-op once closed. */
export function fenceStorage(inner: Storage): Fenced {
  let closed = false;
  return {
    get closed() {
      return closed;
    },
    close() {
      closed = true;
    },
    async get(key) {
      return closed ? undefined : inner.get(key);
    },
    async set(key, value) {
      if (!closed) await inner.set(key, value);
    },
    async delete(key) {
      if (!closed) await inner.delete(key);
    },
    async keys(prefix) {
      return closed ? [] : inner.keys(prefix);
    },
  };
}

let base: Storage | null = null;
let view: Fenced | null = null;
let client: Client | null = null;
let origin = "";
const listeners = new Set<() => void>();

/** The storage itself (IndexedDB `hoard`/`kv`, memory where missing); only the wipe and loadSession use it. */
export function baseStorage(): Storage {
  base ??= createAppStorage();
  return base;
}

/** The current client's fenced view of the storage. */
export function appStorage(): Storage {
  view ??= fenceStorage(baseStorage());
  return view;
}

const fetcher = (input: string, init?: RequestInit) => window.fetch(input, init);

export function getClient(): Client {
  if (!client) {
    origin = window.location.origin;
    client = createClient({ baseUrl: origin, token: null, fetch: fetcher, storage: appStorage() });
  }
  return client;
}

function replace(next: string, token: string | null) {
  origin = next;
  client = createClient({ baseUrl: next, token, fetch: fetcher, storage: appStorage() });
  for (const fn of [...listeners]) fn();
  return client;
}

/** The client for `next` (a new one when the origin changes; the old one's outbox loop is stopped). */
export function pointClient(next: string, token: string | null): Client {
  const cur = getClient();
  if (next === origin) {
    cur.setToken(token);
    return cur;
  }
  cur.outbox.stop();
  return replace(next, token);
}

/** A throwaway client for one open call to another origin (the pair request), so a failed attempt never moves
 *  the app's client (review r1, must-fix 3). Memory storage, no token. */
export async function withOneOffClient<T>(at: string, fn: (c: Client) => Promise<T>): Promise<T> {
  const c = createClient({ baseUrl: at, token: null, fetch: fetcher, storage: createMemoryStorage() });
  try {
    return await fn(c);
  } finally {
    c.outbox.stop();
  }
}

/** Close the current client's storage view and stop it; a fresh, tokenless client on the page's origin follows. */
export function retireClient(): Client {
  const old = getClient();
  view?.close();
  old.outbox.stop();
  old.setToken(null);
  view = fenceStorage(baseStorage());
  return replace(window.location.origin, null);
}

export const clientOrigin = () => (getClient(), origin);

/** Called when getClient() starts returning a different client. */
export function onClientChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
