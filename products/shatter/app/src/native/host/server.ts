// T2: the Shatter host server (D5): a Node `http` server on the settings port (default 3600), REST + Server-Sent
// Events. Every request needs `x-shatter-key: <access password>` (checked against the salted hash first: 401 before
// anything else). `http` and `crypto` are passed in; the tests bind 127.0.0.1 on an ephemeral port.
//   GET/POST /sessions, GET/PUT/DELETE /sessions/:id, GET /sessions/:id/export.zip, GET /events
// T4: POST/GET /sessions/:id/clips, GET /sessions/:id/clips/:clipId/files/:name, SSE "clip-added".
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { PIN_LIMIT_BYTES } from "../clip";
import { verifyPasswordAsync } from "./access";
import { ClipError } from "./clips";
import { createHub, type HubEvent, type SessionHub } from "./hub";
import type { SessionStorage } from "./storage";

type Crypto = Parameters<typeof verifyPasswordAsync>[2];

export interface HostServerDeps {
  http: Pick<typeof import("node:http"), "createServer">;
  crypto: Crypto;
  storage: SessionStorage;
  /** hashPassword(access password). */
  accessHash: string;
  /** The hub to share with the host's own window (default: a new one over `storage`). */
  hub?: SessionHub;
}

export interface HostServer {
  /** Resolves with the bound port (0 = an ephemeral port). */
  listen(port: number, host: string): Promise<number>;
  /** Ends open /events streams and stops the server; calling it again resolves too. */
  close(): Promise<void>;
}

export const KEY_HEADER = "x-shatter-key";
/** The largest request body read (A). */
export const MAX_BODY = 1024 * 1024;
/** T4: the largest clip body (A): one file up to the 100 MB pin limit in base64, plus 1 MB for the rest. */
export const MAX_CLIP_BODY = Math.ceil((PIN_LIMIT_BYTES * 4) / 3) + 1024 * 1024;
/** A comment line on every /events stream this often, so proxies and idle timers keep it open (A). */
export const KEEP_ALIVE_MS = 25_000;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function send(res: ServerResponse, status: number, body?: unknown) {
  if (body === undefined) {
    res.writeHead(status).end();
    return;
  }
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(text);
}

function readBody(req: IncomingMessage, max = MAX_BODY): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new HttpError(413, "The request is too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "The request body is not valid JSON."));
      }
    });
    req.on("error", reject);
  });
}

const sseMessage = (e: HubEvent) => `event: ${e.type}\ndata: ${JSON.stringify(e.type === "session-removed" ? { id: e.id } : e.type === "clip-added" ? e.clip : e.session)}\n\n`;

/** The content type of a clip file, by its extension. */
export function contentTypeOf(name: string): string {
  if (/\.png$/i.test(name)) return "image/png";
  if (/\.json$/i.test(name)) return "application/json; charset=utf-8";
  if (/\.md$/i.test(name)) return "text/markdown; charset=utf-8";
  return "application/octet-stream";
}

export function createHostServer(deps: HostServerDeps): HostServer {
  const hub = deps.hub ?? createHub(deps.storage);
  const streams = new Set<ServerResponse>();
  // The one password that verified, kept in memory so each request is not a fresh scrypt (wrong ones always are),
  // compared in constant time.
  let verified: Buffer | null = null;

  const allowed = async (req: IncomingMessage): Promise<boolean> => {
    const key = req.headers[KEY_HEADER];
    if (typeof key !== "string" || !key) return false;
    const given = Buffer.from(key, "utf8");
    if (verified !== null && given.length === verified.length && deps.crypto.timingSafeEqual(given, verified)) return true;
    if (!(await verifyPasswordAsync(key, deps.accessHash, deps.crypto))) return false;
    verified = given;
    return true;
  };

  const events = (req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
    res.write(": shatter events\n\n");
    streams.add(res);
    const stop = hub.subscribe((e) => res.write(sseMessage(e)));
    const ping = setInterval(() => res.write(": keep-alive\n\n"), KEEP_ALIVE_MS);
    const end = () => {
      clearInterval(ping);
      stop();
      streams.delete(res);
    };
    req.on("close", end);
    res.on("close", end);
  };

  const clipsRoute = async (req: IncomingMessage, res: ServerResponse, seg: string[], m: string) => {
    const id = seg[1];
    if (seg.length === 3) {
      if (m === "GET") {
        const list = hub.listClips(id);
        return list ? send(res, 200, list) : send(res, 404, { error: "No such session." });
      }
      if (m === "POST") {
        if (!hub.get(id)) {
          req.resume();
          return send(res, 404, { error: "No such session." });
        }
        const body = await readBody(req, MAX_CLIP_BODY);
        try {
          const c = hub.addClip(id, body);
          return c ? send(res, 201, c) : send(res, 404, { error: "No such session." });
        } catch (e) {
          if (e instanceof ClipError) throw new HttpError(e.status, e.message);
          throw e;
        }
      }
      return send(res, 405, { error: "Method not allowed." });
    }
    if (seg.length === 6 && seg[4] === "files" && m === "GET") {
      const data = hub.clipFile(id, seg[3], seg[5]);
      if (!data) return send(res, 404, { error: "No such clip file." });
      res.writeHead(200, { "content-type": contentTypeOf(seg[5]), "content-length": String(data.byteLength), "cache-control": "no-store" }).end(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
      return;
    }
    return send(res, 404, { error: "Not found." });
  };

  const route = async (req: IncomingMessage, res: ServerResponse) => {
    if (!(await allowed(req))) return send(res, 401, { error: "The access password is missing or wrong." });
    const url = new URL(req.url ?? "/", "http://host");
    const parts = url.pathname.split("/").filter(Boolean);
    let seg: string[];
    try {
      seg = parts.map((p) => decodeURIComponent(p));
    } catch {
      return send(res, 404, { error: "Not found." });
    }
    const m = req.method ?? "GET";
    if (seg.length === 1 && seg[0] === "events" && m === "GET") return events(req, res);
    if (seg[0] === "sessions" && seg.length >= 3 && seg[2] === "clips") return clipsRoute(req, res, seg, m);
    if (seg[0] !== "sessions" || seg.length > 3) return send(res, 404, { error: "Not found." });
    if (seg.length === 1) {
      if (m === "GET") return send(res, 200, hub.list());
      if (m === "POST") {
        const body = await readBody(req);
        try {
          return send(res, 201, hub.create(body as never));
        } catch (e) {
          throw new HttpError(400, e instanceof Error ? e.message : String(e));
        }
      }
      return send(res, 405, { error: "Method not allowed." });
    }
    const id = seg[1];
    if (seg.length === 3) {
      if (seg[2] !== "export.zip" || m !== "GET") return send(res, 404, { error: "Not found." });
      const zip = hub.exportZip(id);
      if (!zip) return send(res, 404, { error: "No such session." });
      const s = hub.get(id);
      res.writeHead(200, { "content-type": "application/zip", "content-disposition": `attachment; filename="${s?.slug ?? "session"}.zip"`, "content-length": String(zip.byteLength) }).end(Buffer.from(zip));
      return;
    }
    if (m === "GET") {
      const s = hub.get(id);
      return s ? send(res, 200, s) : send(res, 404, { error: "No such session." });
    }
    if (m === "PUT") {
      const body = await readBody(req);
      if (!hub.get(id)) return send(res, 404, { error: "No such session." });
      let s;
      try {
        s = hub.update(id, body as never);
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : String(e));
      }
      return s ? send(res, 200, s) : send(res, 404, { error: "No such session." });
    }
    if (m === "DELETE") return hub.remove(id) ? send(res, 204) : send(res, 404, { error: "No such session." });
    return send(res, 405, { error: "Method not allowed." });
  };

  const server: Server = deps.http.createServer((req, res) => {
    route(req, res).catch((e: unknown) => {
      if (res.headersSent) return void res.destroy();
      if (e instanceof HttpError) send(res, e.status, { error: e.message });
      else send(res, 500, { error: e instanceof Error ? e.message : String(e) });
    });
  });

  let closing: Promise<void> | null = null;
  return {
    listen(port, host) {
      return new Promise((resolve, reject) => {
        const fail = (e: Error) => reject(e);
        server.once("error", fail);
        server.listen(port, host, () => {
          server.off("error", fail);
          const a = server.address();
          resolve(typeof a === "object" && a ? a.port : port);
        });
      });
    },
    close() {
      if (closing) return closing;
      closing = new Promise((resolve) => {
        for (const res of [...streams]) res.end();
        streams.clear();
        if (!server.listening) return resolve();
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
      return closing;
    },
  };
}
