// The pairing session (H3): whether this phone is paired, its device name and server, and the connection state
// (SPEC "Connection model" 4). One small store, read by React with useSyncExternalStore.
// Rules (TEST-CONTRACT "H3"):
// - Unpaired: no token and no /api request until the user acts on S0.
// - The device token lives in IndexedDB `hoard`/`kv` (key `device/token`) and in the client's memory; never in a URL,
//   the DOM, localStorage, logs or __hoard.state().
// - A 401 on the stored token = revoked: wipe every kv entry (token, name, cache, outbox, anything else), reset the
//   client and show S0 with a notice. A network error or a 5xx never unpairs.
// - Every request goes through the H2 client; 401/403 are never retried, and the checks here do not retry at all
//   (the next check is the retry).
import { Device, DEVICE_NAME_MAX, Health, PairResponse } from "@hoard/netting-api";
import { isTransient, NettingError, type Client } from "@hoard/netting-client";
import { appStorage, baseStorage, getClient, onClientChange, pointClient, retireClient, withOneOffClient } from "../client";
import type { Connection } from "../shell/hook";
import { parsePairPayload } from "./payload";

const isNettingError = (e: unknown): e is NettingError => e instanceof NettingError;

const K_TOKEN = "device/token";
const K_NAME = "device/name";
const K_ORIGIN = "device/origin";

export type Session = {
  /** false until the stored pairing has been read. */
  loaded: boolean;
  paired: boolean;
  deviceName: string | null;
  /** The server origin this phone is paired with (null when unpaired). */
  origin: string | null;
  connection: Connection;
  /** When Netting last answered (ms), for "as of [time]". */
  lastOkAt: number | null;
  /** S0 shows "This phone was removed from Netting" after a revoke. */
  revokedNotice: boolean;
  /** Just paired on this screen: S0 stays a moment with every step done, then Home opens. */
  justPaired: boolean;
  /** Netting answered 403: "This phone isn't allowed to do that" (review r1, A). The connection state is kept. */
  forbiddenNotice: boolean;
  /** The last GET /health answer (H4: Home's Netting health line); kept while Netting is not answering. */
  health: Health | null;
};

let state: Session = { loaded: false, paired: false, deviceName: null, origin: null, connection: "unknown", lastOkAt: null, revokedNotice: false, justPaired: false, forbiddenNotice: false, health: null };
const listeners = new Set<() => void>();

function set(patch: Partial<Session>) {
  state = { ...state, ...patch };
  for (const fn of [...listeners]) fn();
}

export const session = {
  get: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

// ---- revoke wiring: whichever client is current, a 401 on the token wipes ----

let offRevoked: (() => void) | null = null;
function watchRevoked() {
  offRevoked?.();
  const c = getClient();
  offRevoked = c.revoked.subscribe(() => void wipe("revoked"));
}

let loading: Promise<void> | null = null;

/** Read the stored pairing once (at App mount). Paired: point the client at the server and check the connection. */
export function loadSession(): Promise<void> {
  loading ??= (async () => {
    onClientChange(watchRevoked);
    watchRevoked();
    const s = appStorage();
    let token: unknown, name: unknown, origin: unknown;
    try {
      [token, name, origin] = await Promise.all([s.get(K_TOKEN), s.get(K_NAME), s.get(K_ORIGIN)]);
    } catch {
      token = undefined;
    }
    if (typeof token === "string" && token && typeof origin === "string") {
      const c = pointClient(origin, token);
      c.outbox.start();
      set({ loaded: true, paired: true, deviceName: typeof name === "string" ? name : null, origin });
      void checkConnection();
    } else {
      // No pairing: anything left from an earlier one (a wipe that could not finish) goes now.
      await clearAll().catch(() => undefined);
      set({ loaded: true });
    }
  })();
  return loading;
}

// ---- connection check ----

type Probe = { connection: Connection; ok: boolean; forbidden?: boolean; health?: Health };

const isForbidden = (e: unknown) => isNettingError(e) && e.status === 403;

function classify(e: unknown): Connection {
  if (!isNettingError(e)) return "no-tailnet";
  if (e.status === 401 || e.code === "revoked") return "revoked";
  if (e.code === "network_error" || e.code === "bad_response") return "no-tailnet";
  return "server-down";
}

async function probe(c: Client): Promise<Probe> {
  let h: Health | undefined;
  try {
    h = await c.request({ path: "/health", schema: Health, retries: 0 });
    await c.request({ path: "/me", schema: Device, retries: 0 });
    return { connection: h.path === "relayed" ? "relayed" : "online", ok: true, health: h };
  } catch (e) {
    // A 403 is not "Netting not answering": keep the state, tell the user (never retried, never wipes).
    if (isForbidden(e)) return { connection: state.connection, ok: true, forbidden: true, health: h };
    return { connection: classify(e), ok: false };
  }
}

let checking: Promise<void> = Promise.resolve();

/** One GET /health and one authenticated GET /me, then `connection` is updated. Unpaired: no request. Calls queue,
 *  so a check asked for after a change always sees it. */
export function checkConnection(): Promise<void> {
  const run = async () => {
    if (!state.paired) return;
    const r = await probe(getClient());
    if (wiping) await wiping.catch(() => undefined); // a 401 fired `revoked` during the probe: let the wipe finish
    if (!state.paired) return;
    if (r.connection === "revoked") return wipe("revoked");
    set({
      connection: r.connection,
      ...(r.ok ? { lastOkAt: Date.now() } : {}),
      ...(r.forbidden ? { forbiddenNotice: true } : {}),
      ...(r.health ? { health: r.health } : {}),
    });
  };
  checking = checking.then(run, run);
  return checking;
}

// ---- S0 steps ----

export type TrustResult = "ok" | "ca-untrusted" | "server-down";

/** Step 2: GET /health without a token. A network error is taken as an untrusted CA (ISSUES 13). */
export async function trustCheck(): Promise<TrustResult> {
  try {
    const h = await getClient().request({ path: "/health", schema: Health, retries: 0, auth: false });
    set({ connection: h.path === "relayed" ? "relayed" : "online", lastOkAt: Date.now(), revokedNotice: false });
    return "ok";
  } catch (e) {
    const c = classify(e);
    const connection: Connection = c === "no-tailnet" ? "ca-untrusted" : "server-down";
    set({ connection });
    return connection === "ca-untrusted" ? "ca-untrusted" : "server-down";
  }
}

export type PairFailure = "payload" | "code" | "network" | "refused";
export type Pending = { origin: string; token: string; serverName: string };

/** Step 3: read the payload and redeem the code (one POST /devices/pair, never retried). The token stays in memory
 *  until Finish (step 4) stores it. */
export async function redeemCode(text: string, name: string): Promise<{ ok: true; pending: Pending } | { ok: false; why: PairFailure }> {
  const p = parsePairPayload(text);
  if (!p) return { ok: false, why: "payload" };
  try {
    // A one-off client: the app's client moves to this origin only once the pairing is finished (review r1).
    const r = await withOneOffClient(p.origin, (c) =>
      c.request({ method: "POST", path: "/devices/pair", body: { code: p.code, name }, schema: PairResponse, retries: 0, auth: false }),
    );
    return { ok: true, pending: { origin: p.origin, token: r.token, serverName: r.device.name } };
  } catch (e) {
    if (!isNettingError(e)) return { ok: false, why: "network" };
    if (e.status === 400) return { ok: false, why: "code" };
    if (e.status === 401 || e.status === 403) return { ok: false, why: "refused" };
    return { ok: false, why: "network" };
  }
}

/** Step 4: store the pairing, give Netting's device record the chosen name (PATCH /me, Draft, ISSUES 14) and open
 *  Home. A rename that cannot be sent now waits in the outbox (kind `rename`, A). */
export async function finishPairing(pending: Pending, name: string): Promise<void> {
  const deviceName = name.trim().slice(0, DEVICE_NAME_MAX) || pending.serverName;
  const s = appStorage();
  await s.set(K_TOKEN, pending.token);
  await s.set(K_NAME, deviceName);
  await s.set(K_ORIGIN, pending.origin);
  const c = pointClient(pending.origin, pending.token);
  c.outbox.start();
  set({ paired: true, justPaired: true, deviceName, origin: pending.origin, revokedNotice: false, connection: "unknown" });
  await renameOnServer(c, deviceName, pending.serverName);
  await checkConnection();
}

async function renameOnServer(c: Client, name: string, current: string): Promise<void> {
  if (name === current) return;
  try {
    await c.request({ method: "PATCH", path: "/me", body: { name }, schema: Device, retries: 0 });
  } catch (e) {
    if (isTransient(e)) await c.outbox.enqueue("rename", { name }).catch(() => undefined);
  }
}

export const dismissForbidden = () => set({ forbiddenNotice: false });

/** How long S0 shows "Paired" before Home opens. */
export const PAIRED_PAUSE_MS = 1200;
export const endPairedPause = () => set({ justPaired: false });

// ---- wipe ----

let wiping: Promise<void> | null = null;

const WIPE_TRIES = 3;

/** Delete a key and read it back; retried, throws when it is still there. */
async function removeConfirmed(key: string): Promise<void> {
  const raw = baseStorage();
  let last: unknown = null;
  for (let i = 0; i < WIPE_TRIES; i++) {
    try {
      await raw.delete(key);
      if ((await raw.get(key)) === undefined) return;
    } catch (e) {
      last = e;
    }
  }
  throw last ?? new Error("The device token could not be deleted.");
}

async function clearAll(): Promise<void> {
  const raw = baseStorage();
  for (const k of await raw.keys()) await raw.delete(k);
}

/** Forget this phone or react to a revoke (review r1, must-fix 1 and 2):
 *  1. delete the token and confirm it is gone (else Forget fails and the phone stays paired);
 *  2. retire the client: its storage view closes, so a request or flush still running cannot write again;
 *  3. delete every other kv entry (what cannot be deleted now goes at the next start, see loadSession);
 *  4. show S0. A revoke shows S0 even when step 1 fails: the server refuses that token anyway. */
export function wipe(reason: "revoked" | "forget"): Promise<void> {
  wiping ??= (async () => {
    try {
      await removeConfirmed(K_TOKEN);
    } catch (e) {
      if (reason === "forget") throw e;
    }
    const fresh = retireClient();
    await clearAll().catch(() => undefined);
    await fresh.outbox.list().catch(() => undefined);
    set({
      paired: false,
      justPaired: false,
      forbiddenNotice: false,
      deviceName: null,
      origin: null,
      health: null,
      connection: reason === "revoked" ? "revoked" : "unknown",
      revokedNotice: reason === "revoked",
    });
  })().finally(() => {
    wiping = null;
  });
  return wiping;
}

// ---- Settings: cache ----

/** Bytes held by the cache (JSON entries and file bodies). */
export async function cacheBytes(): Promise<number> {
  const s = appStorage();
  let n = 0;
  for (const k of await s.keys("cache/")) {
    const v = await s.get(k);
    if (v instanceof Uint8Array) n += v.byteLength;
    else if (v !== undefined) n += new TextEncoder().encode(JSON.stringify(v)).byteLength;
  }
  return n;
}

/** Empty the cache only; the token, device name and outbox stay. */
export const clearCache = () => getClient().cache.wipe();

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** A name to redeem the code with before the user names the phone (ISSUES 14, A). */
export function suggestedName(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android phone";
  return "Phone";
}
