// SPDX-License-Identifier: Apache-2.0
// createClient: the one way apps call Netting core (or their Agent). Rules (SPEC 3.1, TEST-CONTRACT NT02):
// - `Authorization: Bearer <token>`; the token lives in memory only, never in a URL, body, storage or error.
// - Network errors and 502/503/504 are retried `retries` times with backoffDelay; 401, 403 and other 4xx never.
// - A 401 fires `revoked`; from then on every call is refused locally (no request) until setToken().
// - Every POST carries an Idempotency-Key (the same on every retry); a PUT must say `ifMatch`; 412 -> ConflictError.
// fetch and storage are injected; there is no DOM and no global fetch here.
import { ApiError } from "@netting/api";
import type { ZodType } from "zod/v4";
import { backoffDelay, sleep } from "./backoff";
import { ConflictError, NettingError, RETRY_STATUS } from "./errors";
import { createEvents, type Events } from "./events";
import type { Storage } from "./storage";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ClientOptions = {
  /** e.g. `https://[netting-host]` or `http://127.0.0.1:3800`; `/api/v1` is added. */
  baseUrl: string;
  token: string | null;
  fetch: FetchLike;
  storage: Storage;
  /** Jitter source for backoff; Math.random by default. */
  random?: () => number;
  /** Retries after the first attempt for network errors and 502/503/504. Default 3. */
  retries?: number;
};

export type RequestOptions<T = unknown> = {
  method?: string;
  /** Relative to /api/v1, with a query when needed, e.g. "/files?path=%2FShared". */
  path: string;
  /** Object -> JSON; string or Uint8Array -> sent as is. */
  body?: unknown;
  headers?: Record<string, string>;
  /** Sent as Idempotency-Key on a POST; without it each POST call gets a fresh key that its retries reuse. */
  idempotencyKey?: string;
  /** Sent as If-Match; required on every PUT. */
  ifMatch?: string;
  signal?: AbortSignal;
  /** false: an open call (pairing, health) sent without the token; its 401 does not fire `revoked`. */
  auth?: boolean;
  retries?: number;
  /** A zod schema the 2xx JSON body must match (else `bad_response`). */
  schema?: ZodType<T>;
  /** How to read the 2xx body when there is no schema. Default "json". */
  as?: "json" | "text" | "bytes" | "none";
};

export type Signal = { readonly value: boolean; subscribe(fn: () => void): () => void };

export type Client = {
  request<T = unknown>(o: RequestOptions<T>): Promise<T>;
  setToken(token: string | null): void;
  revoked: Signal;
  events: Events;
  storage: Storage;
};

/** Internals shared with the event stream. */
export type Core = {
  apiUrl(path: string): string;
  fetch: FetchLike;
  random: () => number;
  guard(): void;
  authHeaders(): Record<string, string>;
  authFailed(status: number): void;
};

const MAX_MESSAGE = 200;

export function createClient(o: ClientOptions): Client {
  let token = o.token;
  let revoked = false;
  const listeners = new Set<() => void>();
  const base = o.baseUrl.replace(/\/+$/, "") + "/api/v1";
  const random = o.random ?? Math.random;
  const defaultRetries = o.retries ?? 3;
  const doFetch = o.fetch;

  /** Strip the token (any spelling) and cap the length: server messages are passed on, so they are cleaned. */
  const clean = (msg: unknown) => {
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
      return () => void listeners.delete(fn);
    },
  };

  const core: Core = {
    apiUrl: (path) => base + (path.startsWith("/") ? path : `/${path}`),
    fetch: (input, init) => doFetch(input, init),
    random,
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
    const code = e.success ? clean(e.data.code) : `http_${res.status}`;
    const message = e.success ? clean(e.data.message) : `Netting answered ${res.status}.`;
    if (res.status === 412) return new ConflictError(code, message, res.headers.get("etag"));
    return new NettingError(res.status, code, message);
  }

  async function readBody<T>(res: Response, r: RequestOptions<T>): Promise<T> {
    if (r.as === "none" || res.status === 204) {
      await res.body?.cancel().catch(() => undefined);
      return undefined as T;
    }
    let raw: ArrayBuffer;
    try {
      raw = await res.arrayBuffer();
    } catch {
      throw new NettingError(0, "network_error", "The connection dropped while reading the answer.");
    }
    if (!r.schema && r.as === "bytes") return new Uint8Array(raw) as T;
    const text = new TextDecoder().decode(raw);
    if (!r.schema && r.as === "text") return text as T;
    let value: unknown = undefined;
    if (text.length > 0) {
      try {
        value = JSON.parse(text);
      } catch {
        throw new NettingError(res.status, "bad_response", "Netting's answer was not JSON.");
      }
    }
    if (!r.schema) return value as T;
    const p = r.schema.safeParse(value);
    if (!p.success) throw new NettingError(res.status, "bad_response", "Netting's answer did not match the contract.");
    return p.data;
  }

  async function request<T = unknown>(r: RequestOptions<T>): Promise<T> {
    const method = (r.method ?? "GET").toUpperCase();
    const retries = r.retries ?? defaultRetries;
    const auth = r.auth !== false;
    if (method === "PUT" && !r.ifMatch) throw new NettingError(0, "missing_if_match", "A PUT needs ifMatch (the item's version).");
    const key = method === "POST" ? (r.idempotencyKey ?? globalThis.crypto.randomUUID()) : undefined;
    for (let attempt = 0; ; attempt++) {
      if (r.signal?.aborted) throw new NettingError(0, "aborted", "Request cancelled.");
      if (auth) core.guard();
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(r.headers ?? {})) if (k.toLowerCase() !== "authorization") headers[k.toLowerCase()] = v;
      if (auth) Object.assign(headers, core.authHeaders());
      if (key) headers["idempotency-key"] = key;
      if (r.ifMatch) headers["if-match"] = r.ifMatch;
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
        res = await doFetch(core.apiUrl(r.path), { method, headers, body, signal: r.signal });
      } catch {
        // The fetch error's own message is not copied: it may carry the URL or headers.
        if (r.signal?.aborted) throw new NettingError(0, "aborted", "Request cancelled.");
      }
      let failure: NettingError;
      if (!res) {
        failure = new NettingError(0, "network_error", "Netting did not answer.");
      } else if (res.status >= 200 && res.status < 300) {
        return readBody(res, r);
      } else {
        failure = await toError(res);
        if (res.status === 401 || res.status === 403) {
          if (auth) core.authFailed(res.status);
          throw failure;
        }
        if (!RETRY_STATUS.has(res.status)) throw failure;
      }
      if (attempt >= retries) throw failure;
      await sleep(backoffDelay(attempt, random), r.signal);
    }
  }

  return {
    request,
    setToken(next) {
      token = next;
      revoked = false;
    },
    revoked: revokedSignal,
    events: createEvents(core),
    storage: o.storage,
  };
}
