// NettingError: the one error type the client throws. It carries a status (0 for network), a code and a short
// message, and nothing else: no `cause`, no URL query, no headers and never the token.

export type ErrorCode = "network_error" | "bad_response" | "revoked" | "no_token" | (string & {});

export class NettingError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.name = "NettingError";
    this.status = status;
    this.code = code;
  }
}

export const isNettingError = (e: unknown): e is NettingError => e instanceof NettingError;

/** 401 or 403 (or refused locally because the token is gone): never retried, never served from cache. */
export const isAuthError = (e: unknown) => {
  const x = e as { status?: number; code?: string } | null;
  return !!x && (x.status === 401 || x.status === 403 || x.code === "revoked" || x.code === "no_token");
};

/** Network failures and 5xx: the cache may answer, the outbox keeps the item and tries later. */
export const isTransient = (e: unknown) => {
  const x = e as { status?: number; code?: string } | null;
  return !!x && (x.code === "network_error" || (typeof x.status === "number" && x.status >= 500));
};

/** Statuses `request` and the event stream retry with backoff (besides network errors): transient by definition. */
export const RETRY_STATUS = new Set([408, 425, 429, 502, 503, 504]);

const RETRY_AFTER_CAP_MS = 60_000;

/** `Retry-After` in seconds (capped at 60 s) for 429/503, else null. HTTP-date values are ignored (A). */
export function retryAfterMs(res: { status: number; headers: { get(name: string): string | null } }): number | null {
  if (res.status !== 429 && res.status !== 503) return null;
  const v = res.headers.get("retry-after");
  if (!v || !/^\d+$/.test(v.trim())) return null;
  return Math.min(RETRY_AFTER_CAP_MS, Number(v.trim()) * 1000);
}
