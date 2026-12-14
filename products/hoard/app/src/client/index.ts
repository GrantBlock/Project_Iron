// The app's one Netting client (H2). Created on first use (at App mount, not at import). Before pairing it talks to
// the page's own origin (Hoard is served by Netting at https://[netting-host]/hoard/); pairing points it at the
// payload's origin (H3) with `useClient`. Every client shares the one IndexedDB storage. The token is set by the
// pairing session (src/pairing/session.ts), never here.
import { createClient, type Client, type Storage } from "@hoard/netting-client";
import { createAppStorage } from "./idbStorage";

let client: Client | null = null;
let storage: Storage | null = null;
let origin = "";
const listeners = new Set<() => void>();

export function appStorage(): Storage {
  storage ??= createAppStorage();
  return storage;
}

export function getClient(): Client {
  if (!client) {
    origin = window.location.origin;
    client = make(origin, null);
  }
  return client;
}

function make(base: string, token: string | null): Client {
  return createClient({ baseUrl: base, token, fetch: (input: string, init?: RequestInit) => window.fetch(input, init), storage: appStorage() });
}

/** The client for `base` (a new one when the origin changes; the old one's outbox loop is stopped). */
export function pointClient(base: string, token: string | null): Client {
  const cur = getClient();
  if (base === origin) {
    cur.setToken(token);
    return cur;
  }
  cur.outbox.stop();
  origin = base;
  client = make(base, token);
  for (const fn of [...listeners]) fn();
  return client;
}

export const clientOrigin = () => (getClient(), origin);

/** Called when getClient() starts returning a different client. */
export function onClientChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
