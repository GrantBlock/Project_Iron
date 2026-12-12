// T7: the Frag host server (Frag host mode, port 3700 from Settings): REST + Server-Sent Events over Node's `http`,
// the pattern of Shatter's host (products/shatter/app/src/native/host/). Every request needs `x-frag-key: <access
// password>`, checked against the salted scrypt hash first (401 before anything else). Never imported by index.ts:
// the renderer stays free of Node. `http` and `crypto` are passed in.
//   GET /threads · GET /threads/:id · PUT /threads/:id (merged, R6) · GET /events ("thread-changed")
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { SharedThread } from "./merge";
import { validThreadId, type SharedStore } from "./store";

type Crypto = Pick<typeof import("node:crypto"), "randomBytes" | "scryptSync" | "timingSafeEqual" | "scrypt">;

const PREFIX = "scrypt";
const KEY_LEN = 32;
export const KEY_HEADER = "x-frag-key";
/** The largest request body read: a thread is at most 5 MB of JSON (src/native/threads.ts LIMITS), plus room (A). */
export const MAX_BODY = 6 * 1024 * 1024;
/** A comment line on every /events stream this often, so idle timers keep it open (A). */
export const KEEP_ALIVE_MS = 25_000;

/** "scrypt$<salt>$<hash>" (base64) of the access password; never holds the password. An empty password throws. */
export function hashPassword(password: string, crypto: Pick<Crypto, "randomBytes" | "scryptSync">): string {
  if (typeof password !== "string" || password.length === 0) throw new Error("The access password is empty. Type a password, then save again.");
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEY_LEN);
  return `${PREFIX}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

function parseStored(password: unknown, stored: unknown): { salt: Buffer; want: Buffer } | null {
  if (typeof password !== "string" || !password || typeof stored !== "string") return null;
  const [prefix, saltB64, hashB64, ...rest] = stored.split("$");
  if (prefix !== PREFIX || !saltB64 || !hashB64 || rest.length) return null;
  const salt = Buffer.from(saltB64, "base64");
  const want = Buffer.from(hashB64, "base64");
  return salt.length < 8 || want.length !== KEY_LEN ? null : { salt, want };
}

export function verifyPassword(password: string, stored: string, crypto: Pick<Crypto, "scryptSync" | "timingSafeEqual">): boolean {
  try {
    const p = parseStored(password, stored);
    return p ? crypto.timingSafeEqual(crypto.scryptSync(password, p.salt, KEY_LEN), p.want) : false;
  } catch {
    return false;
  }
}

/** verifyPassword with the async scrypt (a wrong key never stalls the event loop). Never rejects. */
function verifyPasswordAsync(password: string, stored: string, crypto: Pick<Crypto, "scrypt" | "timingSafeEqual">): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const p = parseStored(password, stored);
      if (!p) return resolve(false);
      crypto.scrypt(password, p.salt, KEY_LEN, (err, got) => {
        try {
          resolve(!err && crypto.timingSafeEqual(got, p.want));
        } catch {
          resolve(false);
        }
      });
    } catch {
      resolve(false);
    }
  });
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:]+$/i;

/** One IP address that is not a wildcard, trimmed; anything else is null. */
export function validBindAddress(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const a = v.trim();
  if (IPV4.test(a)) return a === "0.0.0.0" ? null : a;
  if (IPV6.test(a) && a.includes(":") && a.length <= 39) return /^[0:]+$/.test(a) ? null : a.toLowerCase();
  return null;
}

/** Where the host listens: the tailnet address when it is one valid, non-wildcard IP, else 127.0.0.1 (this PC only). */
export function hostBindAddress(tailnetAddress?: string | null): string {
  return validBindAddress(tailnetAddress) ?? "127.0.0.1";
}

export interface HostServerDeps {
  http: Pick<typeof import("node:http"), "createServer">;
  crypto: Pick<Crypto, "scrypt" | "timingSafeEqual">;
  store: SharedStore;
  /** hashPassword(access password). */
  accessHash: string;
}

export interface HostServer {
  /** Resolves with the bound port (0 = ephemeral); rejects for a wildcard or invalid address. */
  listen(port: number, bindAddress: string): Promise<number>;
  /** Ends open /events streams and stops the server; calling it again resolves too. */
  close(): Promise<void>;
  /** Tell every /events stream about a thread the host PC changed itself. */
  publish(thread: SharedThread): void;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(body));
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The body as text; a body over MAX_BODY is read to its end and refused with 413. */
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = Number(req.headers["content-length"] ?? 0) > MAX_BODY;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) over = true;
      if (!over) chunks.push(c);
    });
    req.on("end", () => (over ? reject(new HttpError(413, `A thread may be at most ${MAX_BODY / 1024 / 1024} MB.`)) : resolve(Buffer.concat(chunks).toString("utf8"))));
    req.on("error", reject);
  });
}

/** A PUT body as a Shared thread, or a 400 that says what is wrong. */
function readThread(text: string, id: string): SharedThread {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new HttpError(400, "The thread was not readable JSON.");
  }
  if (!isObj(v)) throw new HttpError(400, "The thread was not an object.");
  if (v.id !== id) throw new HttpError(400, "The thread's id does not match its address.");
  if (v.scope !== "shared") throw new HttpError(400, "Only Shared threads go to the Frag host.");
  if (typeof v.title !== "string" || typeof v.ownerPc !== "string" || typeof v.updatedAt !== "string") throw new HttpError(400, "A thread needs a title, an owner PC and a time.");
  if (v.current !== null && v.current !== undefined && typeof v.current !== "string") throw new HttpError(400, "The thread's current item is not readable.");
  if (v.shots !== undefined && !Array.isArray(v.shots)) throw new HttpError(400, "The thread's shots are not a list.");
  if (!Array.isArray(v.messages)) throw new HttpError(400, "The thread has no message list.");
  for (const m of v.messages) {
    if (!isObj(m) || typeof m.id !== "string" || !m.id || typeof m.role !== "string" || typeof m.text !== "string" || typeof m.at !== "number" || !Number.isFinite(m.at))
      throw new HttpError(400, "Every message needs an id, a role, a text and a time.");
  }
  return { ...v, current: (v.current as string | null | undefined) ?? null, shots: (v.shots as unknown[] | undefined) ?? [] } as SharedThread;
}

export function createHostServer(deps: HostServerDeps): HostServer {
  const streams = new Set<ServerResponse>();
  let server: Server | null = null;
  // The one key that verified, kept in memory so each poll is not a fresh scrypt (wrong ones always are).
  let goodKey: string | null = null;

  const sameKey = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && deps.crypto.timingSafeEqual(x, y);
  };
  const authorized = async (req: IncomingMessage) => {
    const key = req.headers[KEY_HEADER];
    if (typeof key !== "string" || !key) return false;
    if (goodKey !== null && sameKey(key, goodKey)) return true;
    const ok = await verifyPasswordAsync(key, deps.accessHash, deps.crypto);
    if (ok) goodKey = key;
    return ok;
  };

  const publish = (thread: SharedThread) => {
    const block = `event: thread-changed\ndata: ${JSON.stringify(thread)}\n\n`;
    for (const res of streams) res.write(block);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    if (!(await authorized(req))) throw new HttpError(401, "The access password is missing or wrong.");
    let route: string;
    try {
      route = new URL(req.url ?? "/", "http://frag-host").pathname;
    } catch {
      throw new HttpError(404, "Not found.");
    }
    const parts = route.split("/").filter(Boolean);
    if (parts[0] === "events" && parts.length === 1 && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
      res.flushHeaders();
      streams.add(res);
      const alive = setInterval(() => res.write(": keep-alive\n\n"), KEEP_ALIVE_MS);
      alive.unref?.();
      const end = () => {
        clearInterval(alive);
        streams.delete(res);
      };
      req.on("close", end);
      res.on("close", end);
      return;
    }
    if (parts[0] !== "threads" || parts.length > 2) throw new HttpError(404, "Not found.");
    if (parts.length === 1) {
      if (req.method !== "GET") throw new HttpError(404, "Not found.");
      return send(res, 200, deps.store.list());
    }
    let id: string;
    try {
      id = decodeURIComponent(parts[1]);
    } catch {
      throw new HttpError(404, "No such thread.");
    }
    if (!validThreadId(id)) throw new HttpError(404, "No such thread.");
    if (req.method === "GET") {
      const t = deps.store.get(id);
      if (!t) throw new HttpError(404, "No such thread.");
      return send(res, 200, t);
    }
    if (req.method === "PUT") {
      const thread = readThread(await readBody(req), id);
      const merged = deps.store.put(thread);
      send(res, 200, merged);
      publish(merged);
      return;
    }
    throw new HttpError(404, "Not found.");
  };

  return {
    listen(port, bindAddress) {
      const address = validBindAddress(bindAddress);
      if (!address) return Promise.reject(new Error(`The Frag host will not listen on "${bindAddress}": use one IP address of this PC (never 0.0.0.0 or ::).`));
      return new Promise((resolve, reject) => {
        const s = deps.http.createServer((req, res) => {
          handle(req, res).catch((e: unknown) => {
            const status = e instanceof HttpError ? e.status : 500;
            const error = e instanceof HttpError ? e.message : "The Frag host could not do that.";
            // Read what is left of the body, so the answer reaches the PC.
            req.resume();
            if (!res.headersSent) send(res, status, { error });
            else res.end();
          });
        });
        s.once("error", reject);
        s.listen(port, address, () => {
          s.off("error", reject);
          server = s;
          const a = s.address();
          resolve(typeof a === "object" && a ? a.port : port);
        });
      });
    },
    close() {
      for (const res of streams) res.end();
      streams.clear();
      const s = server;
      server = null;
      if (!s) return Promise.resolve();
      return new Promise((resolve) => {
        s.close(() => resolve());
        s.closeAllConnections?.();
      });
    },
    publish,
  };
}
