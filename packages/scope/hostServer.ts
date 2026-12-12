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
/** The scrypt cost recorded in every new hash (review round 1, item 14); an old hash without it used Node's defaults. */
export const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;
type ScryptParams = { N: number; r: number; p: number };
const scryptOptions = (c: ScryptParams) => ({ N: c.N, r: c.r, p: c.p, maxmem: 256 * c.N * c.r + 1024 * 1024 });
/** A wrong password from one address waits this long once it has failed FAIL_LIMIT times (review round 1, item 6). */
export const FAIL_LIMIT = 5;
export const FAIL_DELAY_MS = 1000;
const FAIL_FORGET_MS = 15 * 60_000;
/** How long a request may take to arrive (headers, then the whole request) (A). */
export const HEADERS_TIMEOUT_MS = 10_000;
export const REQUEST_TIMEOUT_MS = 30_000;
export const KEY_HEADER = "x-frag-key";
/** The largest request body read: a thread is at most 5 MB of JSON (src/native/threads.ts LIMITS), plus room (A). */
export const MAX_BODY = 6 * 1024 * 1024;
/** A comment line on every /events stream this often, so idle timers keep it open (A). */
export const KEEP_ALIVE_MS = 25_000;

/** "scrypt$N=16384,r=8,p=1$<salt>$<hash>" (base64) of the access password; never holds the password. An empty password throws. */
export function hashPassword(password: string, crypto: Pick<Crypto, "randomBytes" | "scryptSync">): string {
  if (typeof password !== "string" || password.length === 0) throw new Error("The access password is empty. Type a password, then save again.");
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEY_LEN, scryptOptions(SCRYPT_PARAMS));
  const { N, r, p } = SCRYPT_PARAMS;
  return `${PREFIX}$N=${N},r=${r},p=${p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

/** "N=..,r=..,p=.." within safe bounds (a crafted hash never makes scrypt run for minutes), or null. */
function readParams(text: string): ScryptParams | null {
  const m = /^N=(\d{1,7}),r=(\d{1,2}),p=(\d{1,2})$/.exec(text);
  if (!m) return null;
  const [N, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const powerOfTwo = N >= 1024 && N <= 1 << 20 && (N & (N - 1)) === 0;
  return powerOfTwo && r >= 1 && r <= 32 && p >= 1 && p <= 16 ? { N, r, p } : null;
}

/** The cost, salt and hash of a stored value (the new format, or the old "scrypt$<salt>$<hash>"), or null when malformed. */
function parseStored(password: unknown, stored: unknown): { params: ScryptParams; salt: Buffer; want: Buffer } | null {
  if (typeof password !== "string" || !password || typeof stored !== "string") return null;
  const parts = stored.split("$");
  if (parts[0] !== PREFIX || (parts.length !== 3 && parts.length !== 4)) return null;
  const params = parts.length === 4 ? readParams(parts[1]) : { N: 16384, r: 8, p: 1 };
  const [saltB64, hashB64] = parts.slice(-2);
  if (!params || !saltB64 || !hashB64) return null;
  const salt = Buffer.from(saltB64, "base64");
  const want = Buffer.from(hashB64, "base64");
  return salt.length < 8 || want.length !== KEY_LEN ? null : { params, salt, want };
}

export function verifyPassword(password: string, stored: string, crypto: Pick<Crypto, "scryptSync" | "timingSafeEqual">): boolean {
  try {
    const p = parseStored(password, stored);
    return p ? crypto.timingSafeEqual(crypto.scryptSync(password, p.salt, KEY_LEN, scryptOptions(p.params)), p.want) : false;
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
      crypto.scrypt(password, p.salt, KEY_LEN, scryptOptions(p.params), (err, got) => {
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

const tooBig = () => new HttpError(413, `A thread may be at most ${MAX_BODY / 1024 / 1024} MB.`);

/** The body as text. A body over MAX_BODY is refused (413) as soon as it passes the cap, while it streams; nothing more
 *  is kept, and the connection is closed once the answer is sent (review round 1, item 7). */
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    if (Number(req.headers["content-length"] ?? 0) > MAX_BODY) return reject(tooBig());
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on("data", (c: Buffer) => {
      if (over) return;
      size += c.length;
      if (size > MAX_BODY) {
        over = true;
        chunks.length = 0;
        reject(tooBig());
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!over) resolve(Buffer.concat(chunks).toString("utf8"));
    });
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
  // Wrong passwords per address: after FAIL_LIMIT, each further try waits FAIL_DELAY_MS (forgotten after 15 min).
  const failures = new Map<string, { n: number; at: number }>();
  const authorized = async (req: IncomingMessage) => {
    const key = req.headers[KEY_HEADER];
    if (typeof key !== "string" || !key) return false;
    if (goodKey !== null && sameKey(key, goodKey)) return true;
    const ip = req.socket.remoteAddress ?? "?";
    const now = Date.now();
    const f = failures.get(ip);
    if (f && now - f.at > FAIL_FORGET_MS) failures.delete(ip);
    if ((failures.get(ip)?.n ?? 0) >= FAIL_LIMIT) await new Promise((r) => setTimeout(r, FAIL_DELAY_MS));
    const ok = await verifyPasswordAsync(key, deps.accessHash, deps.crypto);
    if (ok) {
      goodKey = key;
      failures.delete(ip);
    } else {
      if (failures.size > 10_000) failures.clear();
      failures.set(ip, { n: (failures.get(ip)?.n ?? 0) + 1, at: now });
    }
    return ok;
  };
  // The Host header must name this server (127.0.0.1, localhost, [::1] or the bound address, with the port), so a web
  // page that rebinds a name to this PC cannot use it (review round 1, item 6).
  let allowedHosts = new Set<string>();
  const hostAllowed = (req: IncomingMessage) => allowedHosts.has(String(req.headers.host ?? "").toLowerCase());

  const publish = (thread: SharedThread) => {
    const block = `event: thread-changed\ndata: ${JSON.stringify(thread)}\n\n`;
    for (const res of streams) res.write(block);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    if (!hostAllowed(req)) throw new HttpError(421, "This Frag host does not answer to that address. Use its own address and port.");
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
            if (status === 413) {
              // Too big: answer, then close the connection (nothing more of the body is read or kept).
              if (!res.headersSent) {
                res.setHeader("connection", "close");
                send(res, status, { error });
              }
              res.once("finish", () => req.destroy());
              return;
            }
            // Read what is left of a small body, so the answer reaches the PC.
            req.resume();
            if (!res.headersSent) send(res, status, { error });
            else res.end();
          });
        });
        s.headersTimeout = HEADERS_TIMEOUT_MS;
        s.requestTimeout = REQUEST_TIMEOUT_MS;
        s.once("error", reject);
        s.listen(port, address, () => {
          s.off("error", reject);
          server = s;
          const a = s.address();
          const bound = typeof a === "object" && a ? a.port : port;
          const own = address.includes(":") ? `[${address}]` : address;
          allowedHosts = new Set([`127.0.0.1:${bound}`, `localhost:${bound}`, `[::1]:${bound}`, `${own}:${bound}`]);
          resolve(bound);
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
