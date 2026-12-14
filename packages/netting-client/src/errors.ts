// SPDX-License-Identifier: Apache-2.0
// NettingError: the one error type the client throws. A status (0 when nothing came back), a code and a short
// message, and nothing else: no `cause`, no URL, no headers and never the token.

export type ErrorCode =
  | "network_error"
  | "bad_response"
  | "revoked"
  | "no_token"
  | "missing_if_match"
  | "aborted"
  | (string & {});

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

/** 412 on a PUT with a stale If-Match. `currentEtag` is the server's ETag header, null when it sent none. */
export class ConflictError extends NettingError {
  readonly currentEtag: string | null;
  constructor(code: ErrorCode, message: string, currentEtag: string | null) {
    super(412, code, message);
    this.name = "ConflictError";
    this.currentEtag = currentEtag;
  }
}

/** Statuses `request` retries with backoff, besides network errors (SPEC 3.1). */
export const RETRY_STATUS = new Set([502, 503, 504]);
