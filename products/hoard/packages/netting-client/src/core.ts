// The low-level call every other part of the client uses: auth header, retries with backoff, error mapping and
// zod parsing. Rules (SPEC Connection model 2, TEST-CONTRACT "H2"):
// - `Authorization: Bearer <token>` on every request; the token lives only in memory, never in a URL or an error.
// - Network errors and 502/503/504 are retried `retries` times with backoffDelay; 401/403 and other 4xx never.
// - A 401 fires `revoked`; from then on every call is refused locally (no request) until setToken().
import type { ZodType } from "zod";
import { ApiError } from "@hoard/netting-api";
import { backoffDelay, type Clock } from "./backoff";
import { NettingError, RETRY_STATUS, retryAfterMs } from "./errors";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

type RequestBase = {
  method?: string;
  /** Relative to /api/v1, e.g. "/nodes?limit=20". */
  path: string;
  /** Object -> JSON; string or Uint8Array -> sent as is (set content-type in `headers`). */
  body?: unknown;
  headers?: Record<string, string>;
  /** Sent as Idempotency-Key; a POST without one gets a fresh key that every retry of this call reuses. */
  idempotencyKey?: string;
  retries?: number;
  signal?: AbortSignal;
  /** false: an open endpoint (GET /health, POST /devices/pair) sent without the token, also while unpaired or
   *  revoked; a 401/403 answer is still never retried but does not fire `revoked` (H3). Default true. */
  auth?: boolean;
};

/** Every call says how its 2xx answer is checked: a zod `schema` for JSON (always validated, review r1), or
 *  `as: "text" | "bytes"` for raw bodies, or `as: "none"` when the body is ignored (e.g. 204). */
export type RequestOptions<T = unknown> = RequestBase &
  ({ schema: ZodType<T>; as?: "json" } | { as: "text" | "bytes" | "none"; schema?: undefined });

export type Exchange<T> = { status: number; headers: Headers; data: T };

export type Signal = { readonly value: boolean; subscribe(fn: () => void): () => void };

export type Core = {
  apiUrl(path: string): string;
  clock: Clock;
  random: () => number;
  retries: number;
  fetch: FetchLike;
  /** Throws `revoked` / `no_token` when no request may be sent. */
  guard(): void;
  authHeaders(): Record<string, string>;
  /** Call for every 401/403 answer. A 401 fires `revoked`. */
  authFailed(status: number): void;
  exchange<T>(o: RequestOptions<T>): Promise<Exchange<T>>;
  request<T>(o: RequestOptions<T>): Promise<T>;
  revoked: Signal;
  setToken(token: string | null): void;
  newKey(): string;
};

const MAX_MESSAGE = 200;

export function createCore(o: {
  baseUrl: string;
  token: string | null;
  fetch: FetchLike;
  clock: Clock;
  random: () => number;
  retries: number;
}): Core {
  let token = o.token;
  let revoked = false;
  const listeners = new Set<() => void>();
  const base = o.baseUrl.replace(/\/+$/, "") + "/api/v1";

  /** Strip the token (in any spelling) and cap the length: server messages are passed on, so they are cleaned. */
  const clean = (msg: string) => {
    let m = String(msg ?? "");
    if (token) for (const t of [token, encodeURIComponent(token)]) m = m.split(t).join("[redacted]");
    return m.length > MAX_MESSAGE ? m.slice(0, MAX_MESSAGE) + "…" : m;
  };

  const revokedSignal: Signal = {
    get value() {
      return revoked;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  const core: Core = {
    apiUrl: (path) => base + (path.startsWith("/") ? path : `/${path}`),
    clock: o.clock,
    random: o.random,
    retries: o.retries,
    fetch: o.fetch,
    revoked: revokedSignal,
    newKey: () => globalThis.crypto.randomUUID(),
    setToken(next) {
      token = next;
      revoked = false;
    },
    guard() {
      if (revoked) throw new NettingError(401, "revoked", "The device token was refused; pair again.");
      if (!token) throw new NettingError(0, "no_token", "Not paired.");
    },
    authHeaders: (): Record<string, string> => (token ? { authorization: `Bearer ${token}` } : {}),
    authFailed(status) {
      if (status !== 401 || revoked) return;
      revoked = true;
      for (const fn of [...listeners]) {
        try {
          fn();
        } catch {
          // A listener's failure must not break the request path.
        }
      }
    },

    async exchange<T>(r: RequestOptions<T>): Promise<Exchange<T>> {
      const method = (r.method ?? "GET").toUpperCase();
      const retries = r.retries ?? o.retries;
      const key = r.idempotencyKey ?? (method === "POST" ? core.newKey() : undefined);
      const auth = r.auth !== false;
      for (let attempt = 0; ; attempt++) {
        if (auth) core.guard();
        const headers: Record<string, string> = { ...(r.headers ?? {}), ...(auth ? core.authHeaders() : {}) };
        if (key) headers["idempotency-key"] = key;
        let body: BodyInit | undefined;
        if (r.body instanceof Uint8Array) {
          body = r.body as unknown as BodyInit;
          headers["content-type"] ??= "application/octet-stream";
        } else if (typeof r.body === "string") {
          body = r.body;
          headers["content-type"] ??= "text/plain; charset=utf-8";
        } else if (r.body !== undefined) {
          body = JSON.stringify(r.body);
          headers["content-type"] ??= "application/json";
        }

        let res: Response | null = null;
        try {
          res = await o.fetch(core.apiUrl(r.path), { method, headers, body, signal: r.signal });
        } catch {
          // The fetch error's own message is not copied: it may carry the URL or headers.
          if (r.signal?.aborted) throw new NettingError(0, "aborted", "Request cancelled.");
        }
        let failure: NettingError;
        let wait: number | null = null;
        if (!res) {
          failure = new NettingError(0, "network_error", "Netting did not answer.");
        } else if ((res.status >= 200 && res.status < 300) || res.status === 304) {
          return { status: res.status, headers: res.headers, data: await readBody(res, r) };
        } else {
          wait = retryAfterMs(res);
          failure = await toError(res);
          if (res.status === 401 || res.status === 403) {
            if (auth) core.authFailed(res.status);
            throw failure;
          }
          if (!RETRY_STATUS.has(res.status)) throw failure;
        }
        if (attempt >= retries) throw failure;
        const delay = backoffDelay(attempt, o.random);
        await o.clock.sleep(wait === null ? delay : Math.max(delay, wait));
      }
    },

    async request<T>(r: RequestOptions<T>): Promise<T> {
      return (await core.exchange(r)).data;
    },
  };

  async function toError(res: Response): Promise<NettingError> {
    let text = "";
    try {
      text = await res.text();
    } catch {
      // Body lost: the status is enough.
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    const e = ApiError.safeParse(parsed);
    return e.success
      ? new NettingError(res.status, e.data.code, clean(e.data.message))
      : new NettingError(res.status, `http_${res.status}`, `Netting answered ${res.status}.`);
  }

  async function readBody<T>(res: Response, r: RequestOptions<T>): Promise<T> {
    if (res.status === 204 || res.status === 304 || r.as === "none") {
      await res.body?.cancel().catch(() => undefined);
      return undefined as T;
    }
    let raw: ArrayBuffer;
    try {
      raw = await res.arrayBuffer();
    } catch {
      throw new NettingError(0, "network_error", "The connection dropped while reading the answer.");
    }
    if (r.as === "bytes") return new Uint8Array(raw) as T;
    const text = new TextDecoder().decode(raw);
    if (r.as === "text") return text as T;
    let value: unknown = undefined;
    if (text.length > 0) {
      try {
        value = JSON.parse(text);
      } catch {
        throw new NettingError(res.status, "bad_response", "Netting's answer was not JSON.");
      }
    }
    if (!r.schema) throw new NettingError(res.status, "bad_response", "No schema to check Netting's answer.");
    const p = r.schema.safeParse(value);
    if (!p.success) throw new NettingError(res.status, "bad_response", "Netting's answer did not match the contract.");
    return p.data;
  }

  return core;
}
