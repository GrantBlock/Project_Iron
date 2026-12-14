// Small HTTP helpers for the fake Netting server (plain Node `http`, no framework).
import { createHash } from "node:crypto";

/** @param {import("node:http").ServerResponse} res @param {number} status @param {unknown} body */
export function sendJson(res, status, body, headers = {}) {
  if (res.destroyed || res.headersSent) return;
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    ...(text ? { "content-type": "application/json; charset=utf-8" } : {}),
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
    ...headers,
  });
  res.end(text);
}

/** Errors are flat `{ code, message }` (netting-api ApiError), on every route. */
export const sendError = (res, status, code, message, headers = {}) => sendJson(res, status, { code, message }, headers);

/** An error a route throws to answer with `{ code, message }`. */
export const httpError = (status, code, message) => Object.assign(new Error(message), { status, code });

/** Thrown by a body reader when a `mid-body` drop cut the connection: nothing more is sent or applied. */
export const DROPPED = Symbol("dropped");

/**
 * Read a request body as bytes. `limit` caps the size (413). With `dropMid`, the socket is destroyed after about
 * 1 MB has arrived (or at the end of a smaller body), before the route applies anything.
 */
export function readRaw(req, { limit = 32 * 1024 * 1024, dropMid = false } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const cut = () => {
      done = true;
      req.socket.destroy();
      reject(DROPPED);
    };
    req.on("data", (c) => {
      if (done) return;
      size += c.length;
      if (size > limit) {
        done = true;
        reject(httpError(413, "too_large", "body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
      if (dropMid && size >= 1024 * 1024) cut();
    });
    req.on("end", () => {
      if (done) return;
      if (dropMid) return cut();
      done = true;
      resolve(Buffer.concat(chunks));
    });
    req.on("error", (e) => {
      if (!done) reject(e);
    });
  });
}

/** Read a JSON body (empty -> undefined). 415 unless application/json, 400 on bad JSON, 413 over 1 MB. */
export async function readJson(req, opts = {}) {
  // Only application/json bodies: a browser must preflight those, and the fake sends no CORS headers, so other
  // pages cannot reach /__fake/ with simple requests.
  const hasBody = Number(req.headers["content-length"] ?? 0) > 0 || req.headers["transfer-encoding"] !== undefined;
  if (hasBody && !/^application\/json\b/i.test(req.headers["content-type"] ?? "")) {
    throw httpError(415, "unsupported_media_type", "content-type must be application/json");
  }
  const text = (await readRaw(req, { limit: 1024 * 1024, ...opts })).toString("utf8");
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw httpError(400, "bad_request", "invalid JSON");
  }
}

/** A weak ETag over a JSON value. */
export const etagOf = (value) => `W/"${createHash("sha1").update(JSON.stringify(value)).digest("hex").slice(0, 16)}"`;
