// A small route table: exact paths or `:param` segments, matched by method. No framework.
import { DROPPED, readJson, readRaw, sendError, sendJson } from "./http.mjs";

/**
 * @typedef {{ state: any }} Ctx  mutable holder, so /__fake/reset can swap the state object
 * @typedef {{
 *   req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, url: URL,
 *   params: Record<string, string>, ctx: Ctx, state: any,
 *   json: (status: number, body: unknown, headers?: Record<string, string>) => void,
 *   error: (status: number, code: string, message: string) => void,
 *   body: () => Promise<any>, raw: (limit?: number) => Promise<Buffer>,
 *   key: string | null, effect: (kind: string, id: string, body?: string) => void,
 *   emit: (type: string, data: unknown) => string,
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
  /**
   * @param {Partial<RouteArgs> & { dropMid?: boolean }} extra  the API pipeline's wrappers (json, effect, emit, ...)
   * @returns {Promise<boolean>} true when a route (or a 405) answered
   */
  return async function route(req, res, url, extra = {}) {
    const hits = table.filter((r) => r.re.test(url.pathname));
    if (hits.length === 0) return false;
    const r = hits.find((h) => h.method === req.method || (h.method === "GET" && req.method === "HEAD"));
    const json = extra.json ?? ((status, body, headers) => sendJson(res, status, body, headers));
    const error = (status, code, message) => json(status, { code, message });
    if (!r) {
      error(405, "method_not_allowed", `${req.method} not allowed on ${url.pathname}`);
      return true;
    }
    // Test control only takes JSON (even an empty POST), which a browser must preflight: no CORS, so no other page can.
    if (r.path.startsWith("/__fake/") && req.method !== "GET" && !/^application\/json\b/i.test(req.headers["content-type"] ?? "")) {
      error(415, "unsupported_media_type", "content-type must be application/json");
      return true;
    }
    const m = r.re.exec(url.pathname);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const dropMid = !!extra.dropMid;
    try {
      await r.handle({
        effect: () => undefined,
        emit: () => "",
        key: null,
        ...extra,
        req, res, url, params, ctx, state: ctx.state, json, error,
        body: () => readJson(req, { dropMid }),
        raw: (limit) => readRaw(req, { dropMid, ...(limit ? { limit } : {}) }),
      });
    } catch (e) {
      if (e === DROPPED || res.destroyed) return true;
      const status = typeof e?.status === "number" ? e.status : 500;
      const code = typeof e?.code === "string" ? e.code : status === 500 ? "internal" : "bad_request";
      if (!res.headersSent) {
        if (extra.json) error(status, code, String(e?.message ?? e));
        else sendError(res, status, code, String(e?.message ?? e));
      }
    }
    return true;
  };
}
