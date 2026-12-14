// SPDX-License-Identifier: AGPL-3.0-only
// NT12: Radicale behind /dav/ (A). Auth first (a Netting device token); without `radicaleUrl` the answer is 501,
// with it core forwards method, path below /dav/, body and status. The Netting bearer token is never forwarded.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../identity";

const DAV_METHODS = ["GET", "HEAD", "PUT", "POST", "DELETE", "OPTIONS", "PROPFIND", "PROPPATCH", "MKCOL", "MKCALENDAR", "REPORT", "COPY", "MOVE", "LOCK", "UNLOCK"];
const FORWARD_REQ = ["content-type", "depth", "if-match", "if-none-match", "destination", "overwrite", "accept", "prefer", "brief"];
const DROP_RES = new Set(["connection", "keep-alive", "transfer-encoding", "content-length", "content-encoding", "upgrade", "set-cookie"]);
const TIMEOUT_MS = 10_000;

export interface DavDeps {
  radicaleUrl?: string;
  authenticate: (req: FastifyRequest) => unknown;
}

export function registerDav(app: FastifyInstance, deps: DavDeps) {
  const withBody = new Set(["PROPFIND", "PROPPATCH", "MKCOL", "MKCALENDAR", "REPORT", "LOCK"]);
  const methods = DAV_METHODS.filter((m) => {
    if (app.supportedMethods.includes(m)) return true;
    try { app.addHttpMethod(m, { hasBody: withBody.has(m) }); return true; } catch { return false; }
  });
  app.register(async (sub) => {
    // Encapsulated: raw bodies for /dav/ only; the rest of core keeps its JSON parsers.
    sub.removeAllContentTypeParsers();
    sub.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
    const handler = async (req: FastifyRequest, reply: import("fastify").FastifyReply) => {
      deps.authenticate(req); // throws 401
      if (!deps.radicaleUrl) throw new HttpError(501, "not_implemented", "No calendar server is configured");
      const rest = req.url.replace(/^\/dav\/?/, "");
      // r2 N2: no dot segments (raw or percent-encoded), so the target stays below radicaleUrl's path.
      const path = rest.split("?")[0];
      let segs: string[];
      try { segs = path.split("/").map((x) => decodeURIComponent(x)); } catch { throw new HttpError(400, "bad_request", "Malformed path"); }
      if (segs.some((x) => x === ".." || x === "." || x.includes("/") || x.includes("\\"))) throw new HttpError(400, "bad_request", "Dot segments are not allowed");
      const target = deps.radicaleUrl.replace(/\/+$/, "") + "/" + rest;
      const headers: Record<string, string> = {};
      for (const h of FORWARD_REQ) {
        const v = req.headers[h];
        if (typeof v === "string") headers[h] = v;
      }
      const body = Buffer.isBuffer(req.body) && req.body.length > 0 && req.method !== "GET" && req.method !== "HEAD" ? new Uint8Array(req.body) : undefined;
      let res: Response;
      try {
        res = await fetch(target, { method: req.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch {
        throw new HttpError(502, "bad_gateway", "The calendar server could not be reached");
      }
      const out = Buffer.from(await res.arrayBuffer());
      reply.code(res.status);
      res.headers.forEach((v, k) => { if (!DROP_RES.has(k)) reply.header(k, v); });
      return reply.send(out);
    };
    sub.route({ method: methods, url: "/dav", handler });
    sub.route({ method: methods, url: "/dav/*", handler });
  });
}
