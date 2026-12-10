// Server-only helpers for the mesh route handlers (app/api/mesh/...): JSON bodies with a size cap
// and a JSON Content-Type, mesh errors as HTTP answers, nosniff on every response.
import "server-only";
import { meshErrorHttpStatus, MeshProviderError } from "@iron/designer/server";
import { declaredLength, readBodyCapped } from "./read-body";

/** Largest JSON body the mesh routes read (A: a 600-character prompt fits many times over). */
export const MAX_JSON_BYTES = 16 * 1024;

export const NOSNIFF = { "x-content-type-options": "nosniff" } as const;

/** Thrown for a bad request before the provider is called. */
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415,
  ) {
    super(message);
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { ...NOSNIFF, "cache-control": "no-store" } });
}

export function errorResponse(message: string, status: number, code?: string): Response {
  return jsonResponse(code ? { error: message, code } : { error: message }, status);
}

/**
 * The request's JSON object. Only `application/json`: a cross-site form or no-cors fetch cannot
 * send that type without a preflight, which this shell does not answer.
 */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new RequestError("Content-Type must be application/json", 415);
  const declared = declaredLength(request.headers.get("content-length"));
  if (declared !== null && declared > MAX_JSON_BYTES) throw new RequestError("Request too large", 413);
  const bytes = await readBodyCapped(request.body, MAX_JSON_BYTES);
  if (bytes === null) throw new RequestError("Request too large", 413);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new RequestError("Body is not valid JSON", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new RequestError("Body must be a JSON object", 400);
  return body as Record<string, unknown>;
}

/** A request or mesh error as an HTTP answer; anything else is rethrown (Next answers 500). */
export function meshFail(caught: unknown): Response {
  if (caught instanceof RequestError) return errorResponse(caught.message, caught.status);
  if (caught instanceof MeshProviderError) return errorResponse(caught.message, meshErrorHttpStatus(caught.code), caught.code);
  throw caught;
}
