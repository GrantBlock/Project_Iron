// SPDX-License-Identifier: AGPL-3.0-only
// T2: the small HTTP layer both fakes share (Node http, 127.0.0.1 only): a restartable server that closes every open
// connection on stop(), a router, JSON and error answers, body reading and an SSE hub. Test code only: never in a
// packaged app (test/CONTRACT-TESTS.md, part 2).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { ZodType } from "zod";

export const HOST = "127.0.0.1";

/** An error answer: `{ error: { code, message } }` with this status. `extra` is merged into the body (409's `current`). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const badRequest = (message: string) => new HttpError(400, "bad_request", message);
export const notFound = (message = "Not found") => new HttpError(404, "not_found", message);
export const forbidden = (message: string, code = "forbidden") => new HttpError(403, code, message);

export interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  /** Route parameters (`:id`), decoded. */
  params: Record<string, string>;
  /** Extra headers on every answer (the Agent's CORS). */
  headers: Record<string, string>;
}

export type Handler = (ctx: Ctx) => unknown | Promise<unknown>;

interface Route {
  method: string;
  re: RegExp;
  keys: string[];
  handler: Handler;
}

/** A tiny router: `add("GET", "/v1/pins/:id/blob", fn)`. A handler returns a value to send as JSON (200), or handles `res`
 *  itself and returns undefined. */
export class Router {
  private routes: Route[] = [];
  add(method: string, pattern: string, handler: Handler): this {
    const keys: string[] = [];
    const re = new RegExp(
      "^" +
        pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:([a-zA-Z]+)/g, (_m, k: string) => {
          keys.push(k);
          return "([^/]+)";
        }) +
        "$",
    );
    this.routes.push({ method, re, keys, handler });
    return this;
  }
  /** A prefix route: `prefix("/v1/core/", fn)` matches every method and anything under it. */
  prefix(prefix: string, handler: Handler): this {
    this.routes.push({ method: "*", re: new RegExp("^" + prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), keys: [], handler });
    return this;
  }
  match(method: string, pathname: string): { handler: Handler; params: Record<string, string> } | null {
    for (const r of this.routes) {
      if (r.method !== "*" && r.method !== method) continue;
      const m = r.re.exec(pathname);
      if (!m) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1]!)));
      return { handler: r.handler, params };
    }
    return null;
  }
}

export function sendJson(ctx: Ctx, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  ctx.res.writeHead(status, { ...ctx.headers, "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text) });
  ctx.res.end(text);
}

export function sendBytes(ctx: Ctx, status: number, bytes: Uint8Array, headers: Record<string, string> = {}): void {
  ctx.res.writeHead(status, { ...ctx.headers, "content-type": "application/octet-stream", ...headers, "content-length": bytes.byteLength });
  ctx.res.end(bytes);
}

/** Sends bytes, honouring `Range: bytes=a-b`, `bytes=a-` and `bytes=-n` (206 + Content-Range); 416 for a range outside. */
export function sendRange(ctx: Ctx, bytes: Uint8Array, contentType = "application/octet-stream"): void {
  const range = ctx.req.headers.range;
  const total = bytes.byteLength;
  if (!range) return sendBytes(ctx, 200, bytes, { "content-type": contentType, "accept-ranges": "bytes" });
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  let start = NaN;
  let end = NaN;
  if (m && (m[1] || m[2])) {
    if (m[1] === "") {
      start = Math.max(0, total - Number(m[2]));
      end = total - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === "" ? total - 1 : Math.min(Number(m[2]), total - 1);
    }
  }
  if (!m || !(start >= 0) || !(end >= start) || start >= total) {
    ctx.headers["content-range"] = `bytes */${total}`;
    throw new HttpError(416, "range_not_satisfiable", `The range ${range} is outside the ${total} bytes of the file.`);
  }
  sendBytes(ctx, 206, bytes.subarray(start, end + 1), { "content-type": contentType, "content-range": `bytes ${start}-${end}/${total}`, "accept-ranges": "bytes" });
}

export async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/** The JSON body checked with `schema`: invalid JSON or a body that fails the schema is 400. An empty body is `{}`. */
export async function readJson<T>(ctx: Ctx, schema: ZodType<T>): Promise<T> {
  const raw = (await readBody(ctx.req)).toString("utf8");
  let value: unknown;
  try {
    value = raw.trim() === "" ? {} : JSON.parse(raw);
  } catch {
    throw badRequest("The body is not valid JSON.");
  }
  return check(schema, value);
}

/** `value` checked with `schema`, or 400 naming the first problem. */
export function check<T>(schema: ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const first = r.error.issues[0];
  throw badRequest(first ? `${first.path.join(".") || "body"}: ${first.message}` : "Bad input.");
}

/** The query parameters as a plain object (the last value wins). */
export const queryOf = (url: URL): Record<string, string> => Object.fromEntries(url.searchParams.entries());

/** Server-Sent Events: every open `GET /v1/events` stream gets each `emit`. */
export class SseHub {
  private clients = new Set<ServerResponse>();
  open(ctx: Ctx): void {
    const { res } = ctx;
    res.writeHead(200, { ...ctx.headers, "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    res.flushHeaders();
    res.write(": connected\n\n");
    this.clients.add(res);
    const drop = () => this.clients.delete(res);
    res.on("close", drop);
    ctx.req.on("close", drop);
  }
  emit(event: { type: string } & Record<string, unknown>): void {
    const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const c of this.clients) c.write(frame);
  }
  closeAll(): void {
    for (const c of this.clients) c.end();
    this.clients.clear();
  }
}

export interface Restartable {
  readonly port: number;
  readonly url: string;
  stop(): Promise<void>;
  start(): Promise<void>;
}

/**
 * Serves `router` on 127.0.0.1. `port` 0 or omitted picks a free port; start() after stop() listens on the same port
 * again. stop() closes the server and every open connection (SSE streams too). `headers` go on every answer; `onOptions`
 * answers a CORS preflight when given.
 */
export async function serve(opts: {
  port?: number;
  router: Router;
  headers?: Record<string, string>;
  onOptions?: (ctx: Ctx) => void;
  beforeStop?: () => void;
}): Promise<Restartable> {
  let port = opts.port ?? 0;
  let server: Server | null = null;

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const ctx: Ctx = { req, res, url: new URL(req.url ?? "/", `http://${HOST}`), params: {}, headers: { ...opts.headers } };
    try {
      if (req.method === "OPTIONS" && opts.onOptions) return opts.onOptions(ctx);
      const hit = opts.router.match(req.method ?? "GET", ctx.url.pathname);
      if (!hit) throw notFound(`No route ${req.method} ${ctx.url.pathname}.`);
      ctx.params = hit.params;
      const value = await hit.handler(ctx);
      if (value !== undefined && !res.headersSent) sendJson(ctx, 200, value);
    } catch (e) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (e instanceof HttpError) sendJson(ctx, e.status, { error: { code: e.code, message: e.message }, ...e.extra });
      else sendJson(ctx, 500, { error: { code: "internal", message: e instanceof Error ? e.message : String(e) } });
    }
  };

  const listen = () =>
    new Promise<void>((resolve, reject) => {
      const s = createServer((req, res) => void handle(req, res));
      s.once("error", reject);
      s.listen(port, HOST, () => {
        s.off("error", reject);
        port = (s.address() as AddressInfo).port;
        server = s;
        resolve();
      });
    });

  await listen();
  return {
    get port() {
      return port;
    },
    get url() {
      return `http://${HOST}:${port}`;
    },
    async stop() {
      const s = server;
      if (!s) return;
      server = null;
      opts.beforeStop?.();
      await new Promise<void>((resolve) => {
        s.close(() => resolve());
        s.closeAllConnections();
      });
    },
    async start() {
      if (server) return;
      await listen();
    },
  };
}
