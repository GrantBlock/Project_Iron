// A small route table: exact paths or `:param` segments, matched by method. No framework.
import { readJson, sendError, sendJson } from "./http.mjs";

/**
 * @typedef {{ state: any }} Ctx  mutable holder, so /__fake/reset can swap the state object
 * @typedef {{
 *   req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, url: URL,
 *   params: Record<string, string>, ctx: Ctx, state: any,
 *   json: (status: number, body: unknown, headers?: Record<string, string>) => void,
 *   error: (status: number, code: string, message: string) => void,
 *   body: () => Promise<any>,
 * }} RouteArgs
 * @typedef {{ method: string, path: string, handle: (a: RouteArgs) => void | Promise<void> }} Route
 */

const compile = (path) => {
  const keys = [];
  const re = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\/:(\w+)/g, (_, k) => {
    keys.push(k);
    return "/([^/]+)";
  });
  return { re: new RegExp(`^${re}$`), keys };
};

/** @param {Route[]} routes @param {Ctx} ctx */
export function createRouter(routes, ctx) {
  const table = routes.map((r) => ({ ...r, ...compile(r.path) }));
  /** @returns {Promise<boolean>} true when a route (or a 405) answered */
  return async function route(req, res, url) {
    const hits = table.filter((r) => r.re.test(url.pathname));
    if (hits.length === 0) return false;
    const r = hits.find((h) => h.method === req.method);
    if (!r) {
      sendError(res, 405, "method_not_allowed", `${req.method} not allowed on ${url.pathname}`);
      return true;
    }
    // Test control only takes JSON (even an empty POST), which a browser must preflight: no CORS, so no other page can.
    if (r.path.startsWith("/__fake/") && req.method !== "GET" && !/^application\/json\b/i.test(req.headers["content-type"] ?? "")) {
      sendError(res, 415, "unsupported_media_type", "content-type must be application/json");
      return true;
    }
    const m = r.re.exec(url.pathname);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    try {
      await r.handle({
        req, res, url, params, ctx, state: ctx.state,
        json: (status, body, headers) => sendJson(res, status, body, headers),
        error: (status, code, message) => sendError(res, status, code, message),
        body: () => readJson(req),
      });
    } catch (e) {
      const status = typeof e?.status === "number" ? e.status : 500;
      if (!res.headersSent) sendError(res, status, status === 500 ? "internal" : status === 415 ? "unsupported_media_type" : "bad_request", String(e?.message ?? e));
    }
    return true;
  };
}
