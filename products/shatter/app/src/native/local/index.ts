// T6: the local-only port the `shatter` command talks to (SPEC "Architecture"): 127.0.0.1:3601, never the tailnet.
// No password (loopback only, A); any request with an Origin header is refused, so a web page in a browser can
// never drive the app (A). The Host header must name this port on 127.0.0.1 or localhost, so a page that rebinds a
// DNS name to 127.0.0.1 (a same-origin request carries no Origin) is refused too (review round 1). `http` is passed in.
//   GET  /sessions   → 200 [{ id, name, slug, state }]
//   POST /open-port  { node, port } → 202 { ok: true } | 400 | 404 / 409 (T9: openPort threw a LocalRequestError: an
//                    unknown node, no session in front) | 501 (openPort not wired) | 500
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { SessionState } from "../session";

export const LOCAL_PORT = 3601;
export const LOCAL_HOST = "127.0.0.1";

export type LocalSession = { id: string; name: string; slug: string; state: SessionState };

export interface LocalServerDeps {
  http: Pick<typeof import("node:http"), "createServer">;
  sessions(): LocalSession[] | Promise<LocalSession[]>;
  openPort?(target: { node: string; port: number }): void | Promise<void>;
}

export interface LocalServer {
  listen(port: number): Promise<number>;
  close(): Promise<void>;
}

/** T9: a refusal with its HTTP status (openPort: 404 not a node of the mesh, 409 no session in front). */
export class LocalRequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "LocalRequestError";
    this.status = status;
  }
}

const NODE = /^[A-Za-z0-9.-]{1,253}$/;
const MAX_BODY = 16 * 1024;

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(body));
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve(undefined);
      }
    });
    req.on("error", reject);
  });
}

/** True when the Host header is 127.0.0.1:<port> or localhost:<port> (any case). */
export function isLocalHost(host: string | undefined, port: number): boolean {
  if (typeof host !== "string" || !port) return false;
  const h = host.trim().toLowerCase();
  return h === `127.0.0.1:${port}` || h === `localhost:${port}`;
}

export function createLocalServer(deps: LocalServerDeps): LocalServer {
  let boundPort = 0;
  const route = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers.origin !== undefined || !isLocalHost(req.headers.host, boundPort)) {
      req.resume();
      return send(res, 403, { error: "Shatter's local port does not answer web pages." });
    }
    const url = new URL(req.url ?? "/", "http://local");
    const m = req.method ?? "GET";
    if (url.pathname === "/sessions") {
      if (m !== "GET") return send(res, 405, { error: "Method not allowed." });
      const list = await deps.sessions();
      return send(res, 200, list.map((s) => ({ id: s.id, name: s.name, slug: s.slug, state: s.state })));
    }
    if (url.pathname === "/open-port") {
      if (m !== "POST") return send(res, 405, { error: "Method not allowed." });
      const body = (await readJson(req)) as { node?: unknown; port?: unknown } | undefined;
      if (!body || typeof body !== "object") return send(res, 400, { error: "The request body is not valid JSON." });
      const { node, port } = body;
      if (typeof node !== "string" || !NODE.test(node)) return send(res, 400, { error: "The node name may hold letters, digits, '.' and '-' only." });
      if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) return send(res, 400, { error: "The port is a whole number from 1 to 65535." });
      if (!deps.openPort) return send(res, 501, { error: "Open port is not available yet in this version of Shatter." });
      try {
        await deps.openPort({ node, port });
      } catch (e) {
        if (e instanceof LocalRequestError && e.status >= 400 && e.status < 500) return send(res, e.status, { error: e.message });
        return send(res, 500, { error: e instanceof Error ? e.message : String(e) });
      }
      return send(res, 202, { ok: true });
    }
    return send(res, 404, { error: "Not found." });
  };

  const server: Server = deps.http.createServer((req, res) => {
    route(req, res).catch((e: unknown) => {
      if (res.headersSent) return void res.destroy();
      send(res, 500, { error: e instanceof Error ? e.message : String(e) });
    });
  });
  let closing: Promise<void> | null = null;
  return {
    listen(port) {
      return new Promise((resolve, reject) => {
        const fail = (e: Error) => reject(e);
        server.once("error", fail);
        server.listen(port, LOCAL_HOST, () => {
          server.off("error", fail);
          const a = server.address();
          boundPort = typeof a === "object" && a ? a.port : port;
          resolve(boundPort);
        });
      });
    },
    close() {
      if (closing) return closing;
      closing = new Promise((resolve) => {
        if (!server.listening) return resolve();
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
      return closing;
    },
  };
}
