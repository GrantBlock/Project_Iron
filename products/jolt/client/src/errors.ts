// SPDX-License-Identifier: Apache-2.0
// Typed errors of the kit. Every one extends JoltError, with the HTTP status (when there was an answer) and the Agent's
// error code (`error.code` of the body; "error" when the body is not JSON).

export class JoltError extends Error {
  readonly status?: number;
  readonly code: string;
  constructor(message: string, code = "error", status?: number) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}
/** 400: the request was not valid. */
export class JoltBadRequest extends JoltError {}
/** 401: no token, or a token the Agent does not know (register first). */
export class JoltUnauthorized extends JoltError {}
/** 403: not granted, clip refused, registration denied, app mismatch. */
export class JoltForbidden extends JoltError {}
/** 404: unknown item, clip, pin or request. */
export class JoltNotFound extends JoltError {}
/** A 5xx answer, or no answer at all after the retries (the Agent is not running). */
export class JoltUnavailable extends JoltError {}
/** An answer that is not JSON or does not fit the contract's schema (or carries a masked or blocked clip). */
export class JoltProtocolError extends JoltError {}

/** The typed error for an HTTP error answer. */
export function errorFor(status: number, code: string, message: string): JoltError {
  if (status === 400) return new JoltBadRequest(message, code, status);
  if (status === 401) return new JoltUnauthorized(message, code, status);
  if (status === 403) return new JoltForbidden(message, code, status);
  if (status === 404) return new JoltNotFound(message, code, status);
  if (status >= 500) return new JoltUnavailable(message, code, status);
  return new JoltError(message, code, status);
}
