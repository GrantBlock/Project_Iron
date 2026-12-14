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

/** Statuses `request` retries with backoff (besides network errors). */
export const RETRY_STATUS = new Set([502, 503, 504]);
