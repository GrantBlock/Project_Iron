// T2: the Shatter host server (D5): a Node `http` server on the settings port (default 3600), REST + Server-Sent
// Events. Every request needs `x-shatter-key: <access password>` (checked against the salted hash first: 401 before
// anything else). `http` and `crypto` are passed in; the tests bind 127.0.0.1 on an ephemeral port.
//   GET/POST /sessions, GET/PUT/DELETE /sessions/:id, GET /sessions/:id/export.zip, GET /events
// T4: POST/GET /sessions/:id/clips, GET /sessions/:id/clips/:clipId/files/:name, SSE "clip-added".
// T6: POST/GET /sessions/:id/summaries, GET /sessions/:id/summaries/:summaryId (text/markdown), SSE "summary-added".
// T5: DELETE /sessions/:id/clips/:clipId (Unpin, SSE "clip-removed"); peer pull relayed through the host:
//   GET /events?pc=<name> (that PC is connected while its stream is open; it gets "peer-request" events),
//   GET /peers, GET /sessions/:id/peers/:pc/clips[/:clipId], POST /peer-replies/:requestId.
// T8: WebSocket upgrade /vnc?target=<host>:<port> (vnc/bridge.ts) for a Connected PC's VNC view: the same access
//   password, then `vnc.allow` (a configured vnc shortcut on the mesh), at most MAX_VNC_CONNECTIONS at once.
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { PC_NAME, PEER_PULL_TIMEOUT_MS, PEER_TIMEOUT_MS, PIN_LIMIT_BYTES, PeerReplySchema, type PeerReply, type PeerRequest } from "../clip";
import { newId } from "../session";
import { verifyPasswordAsync } from "./access";
import { ClipError } from "./clips";
import { SummaryError } from "./summaries";
import { createHub, type HubEvent, type SessionHub } from "./hub";
import type { SessionStorage } from "./storage";
import { createVncBridge } from "../vnc/bridge";

type Crypto = Parameters<typeof verifyPasswordAsync>[2];

export interface HostServerDeps {
  http: Pick<typeof import("node:http"), "createServer">;
  crypto: Crypto;
  storage: SessionStorage;
  /** hashPassword(access password). */
  accessHash: string;
  /** The hub to share with the host's own window (default: a new one over `storage`). */
  hub?: SessionHub;
  /** T5: the host PC itself as a peer (its own Copies), answered in process. */
  localPeer?: { name(): string; answer(r: PeerRequest): Promise<PeerReply> };
  /** T8: the VNC bridge's rule (which targets a Connected PC may reach); without it there is no /vnc. */
  vnc?: { allow(host: string, port: number): boolean | Promise<boolean>; resolve?(host: string): string; maxConnections?: number };
}

/** T5: what the host asks a PC. */
export type PeerAsk = { kind: "list"; sessionId: string } | { kind: "pull"; sessionId: string; clipId: string };

export interface HostServer {
  /** Resolves with the bound port (0 = an ephemeral port). */
  listen(port: number, host: string): Promise<number>;
  /** Ends open /events streams and stops the server; calling it again resolves too. */
  close(): Promise<void>;
  /** T5: the connected PCs (and the host PC itself), sorted. */
  peers(): string[];
  /** T5: ask a PC (404: not connected, 504: no answer within 2 s). */
  ask(pc: string, request: PeerAsk): Promise<{ reply: PeerReply | null; status: number }>;
}

export const KEY_HEADER = "x-shatter-key";

/** Why a PC refused a pull, in words. */
const REFUSED_TEXT: Record<number, string> = { 404: "No such clip on that PC.", 413: "That clip is larger than 100 MB, so it cannot be pulled.", 422: "That clip was masked, so it cannot be pulled." };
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

function eventData(e: HubEvent): unknown {
  switch (e.type) {
    case "session-removed":
      return { id: e.id };
    case "clip-added":
      return e.clip;
    case "clip-removed":
      return { id: e.id, sessionId: e.sessionId };
    case "summary-added":
      return e.summary;
    default:
      return e.session;
  }
}
const sseMessage = (e: HubEvent) => `event: ${e.type}\ndata: ${JSON.stringify(eventData(e))}\n\n`;

/** The content type of a clip file, by its extension. */
export function contentTypeOf(name: string): string {
  if (/\.png$/i.test(name)) return "image/png";
  if (/\.json$/i.test(name)) return "application/json; charset=utf-8";
  if (/\.md$/i.test(name)) return "text/markdown; charset=utf-8";
  if (/\.txt$/i.test(name)) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

export function createHostServer(deps: HostServerDeps): HostServer {
  const hub = deps.hub ?? createHub(deps.storage);
  const streams = new Set<ServerResponse>();
  // T5: the connected PCs (a newer stream for the same name takes over, A) and the peer requests waiting for an answer.
  const peers = new Map<string, ServerResponse>();
  type Ask = PeerAsk;
  type Pending = { pc: string; done: (r: PeerReply | null, status?: number) => void };
  const pending = new Map<string, Pending>();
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

  const events = (req: IncomingMessage, res: ServerResponse, pc: string | null) => {
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
    res.write(": shatter events\n\n");
    streams.add(res);
    const stop = hub.subscribe((e) => res.write(sseMessage(e)));
    const ping = setInterval(() => res.write(": keep-alive\n\n"), KEEP_ALIVE_MS);
    if (pc) peers.set(pc, res);
    const end = () => {
      clearInterval(ping);
      stop();
      streams.delete(res);
      if (pc && peers.get(pc) === res) {
        peers.delete(pc);
        // Requests the PC can no longer answer: as if it were not connected.
        for (const p of [...pending.values()]) if (p.pc === pc) p.done(null, 404);
      }
    };
    req.on("close", end);
    res.on("close", end);
  };

  /** Send a request to a connected PC and wait for its answer (null: not connected → 404, no answer → 504). */
  const localName = () => {
    try {
      const n = deps.localPeer?.name();
      return n && PC_NAME.test(n) ? n : null;
    } catch {
      return null;
    }
  };
  const peerNames = () => [...new Set([...peers.keys(), ...(localName() ? [localName()!] : [])])].sort();
  const askPeer = (pc: string, request: Ask): Promise<{ reply: PeerReply | null; status: number }> => {
    // A pull may carry up to 100 MB, so it gets longer than a list (review round 1).
    const wait = request.kind === "pull" ? PEER_PULL_TIMEOUT_MS : PEER_TIMEOUT_MS;
    if (deps.localPeer && pc === localName() && !peers.has(pc)) {
      const requestId = newId().replace(/[^A-Za-z0-9_-]/g, "");
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<{ reply: null; status: number }>((r) => (timer = setTimeout(() => r({ reply: null, status: 504 }), wait)));
      const answer = deps.localPeer.answer({ requestId, ...request } as PeerRequest).then(
        (reply) => ({ reply, status: 200 }),
        () => ({ reply: null, status: 404 }),
      );
      return Promise.race([answer, timeout]).finally(() => clearTimeout(timer));
    }
    const stream = peers.get(pc);
    if (!stream) return Promise.resolve({ reply: null, status: 404 });
    const requestId = newId().replace(/[^A-Za-z0-9_-]/g, "");
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(null, 504), wait);
      const done = (reply: PeerReply | null, status = 200) => {
        if (!pending.delete(requestId)) return;
        clearTimeout(timer);
        resolve({ reply, status });
      };
      pending.set(requestId, { pc, done });
      stream.write(`event: peer-request\ndata: ${JSON.stringify({ requestId, ...request })}\n\n`);
    });
  };

  const peerRoute = async (res: ServerResponse, seg: string[], m: string) => {
    // seg: sessions, :id, peers, :pc, clips[, :clipId]
    if (m !== "GET" || seg[4] !== "clips" || seg.length > 6) return send(res, 404, { error: "Not found." });
    const [, id, , pc] = seg;
    if (!hub.get(id)) return send(res, 404, { error: "No such session." });
    if (!PC_NAME.test(pc)) return send(res, 404, { error: "That PC is not connected." });
    const ask: Ask = seg.length === 6 ? { kind: "pull", sessionId: id, clipId: seg[5] } : { kind: "list", sessionId: id };
    const { reply, status } = await askPeer(pc, ask);
    if (!reply) return send(res, status, { error: status === 504 ? `${pc} did not answer in time.` : "That PC is not connected." });
    if (!reply.ok) return send(res, reply.status, { error: REFUSED_TEXT[reply.status] });
    if ("clips" in reply) return seg.length === 5 ? send(res, 200, reply.clips) : send(res, 502, { error: "The PC answered the wrong request." });
    if (seg.length !== 6) return send(res, 502, { error: "The PC answered the wrong request." });
    return send(res, 200, { clip: reply.clip, text: reply.text, files: reply.files });
  };

  // Only the PC that was asked may answer (?pc=<its name>, as on /events); any other is refused (review round 1).
  const peerReply = async (req: IncomingMessage, res: ServerResponse, requestId: string, from: string | null) => {
    const body = await readBody(req, MAX_CLIP_BODY);
    const r = PeerReplySchema.safeParse(body);
    if (!r.success) return send(res, 400, { error: "Not a peer reply." });
    const p = pending.get(requestId);
    if (!p) return send(res, 404, { error: "No such request, or it was already answered." });
    if (from !== p.pc) return send(res, 403, { error: "That request was sent to another PC." });
    p.done(r.data);
    return send(res, 204);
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
    if (seg.length === 4 && m === "DELETE") return hub.removeClip(id, seg[3]) ? send(res, 204) : send(res, 404, { error: "No such clip." });
    if (seg.length === 6 && seg[4] === "files" && m === "GET") {
      const data = hub.clipFile(id, seg[3], seg[5]);
      if (!data) return send(res, 404, { error: "No such clip file." });
      res.writeHead(200, { "content-type": contentTypeOf(seg[5]), "content-length": String(data.byteLength), "cache-control": "no-store" }).end(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
      return;
    }
    return send(res, 404, { error: "Not found." });
  };

  const summariesRoute = async (req: IncomingMessage, res: ServerResponse, seg: string[], m: string) => {
    const id = seg[1];
    if (seg.length === 3) {
      if (m === "GET") {
        const list = hub.listSummaries(id);
        return list ? send(res, 200, list) : send(res, 404, { error: "No such session." });
      }
      if (m === "POST") {
        if (!hub.get(id)) {
          req.resume();
          return send(res, 404, { error: "No such session." });
        }
        const body = await readBody(req, MAX_BODY + 64 * 1024);
        try {
          const s = hub.addSummary(id, body);
          return s ? send(res, 201, s) : send(res, 404, { error: "No such session." });
        } catch (e) {
          if (e instanceof SummaryError) throw new HttpError(e.status, e.message);
          throw e;
        }
      }
      return send(res, 405, { error: "Method not allowed." });
    }
    if (seg.length === 4 && m === "GET") {
      const text = hub.summaryBody(id, seg[3]);
      if (text === null) return send(res, 404, { error: "No such summary." });
      res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store" }).end(text);
      return;
    }
    return send(res, 404, { error: "Not found." });
  };

  // T7: GET / PUT /sessions/:id/shortcuts (the whole list; shortcut.ts checks it with zod).
  const shortcutsRoute = async (req: IncomingMessage, res: ServerResponse, id: string, m: string) => {
    if (m === "GET") {
      try {
        const list = hub.getShortcuts(id);
        return list ? send(res, 200, list) : send(res, 404, { error: "No such session." });
      } catch (e) {
        throw new HttpError(500, e instanceof Error ? e.message : String(e));
      }
    }
    if (m === "PUT") {
      if (!hub.get(id)) {
        req.resume();
        return send(res, 404, { error: "No such session." });
      }
      const body = await readBody(req);
      try {
        const list = hub.saveShortcuts(id, body);
        return list ? send(res, 200, list) : send(res, 404, { error: "No such session." });
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : String(e));
      }
    }
    return send(res, 405, { error: "Method not allowed." });
  };

  // T10: GET / PUT /sessions/:id/saved-chats (the whole list; savedChat.ts checks it with zod, chatRef included).
  const savedChatsRoute = async (req: IncomingMessage, res: ServerResponse, id: string, m: string) => {
    if (m === "GET") {
      try {
        const list = hub.getSavedChats(id);
        return list ? send(res, 200, list) : send(res, 404, { error: "No such session." });
      } catch (e) {
        throw new HttpError(500, e instanceof Error ? e.message : String(e));
      }
    }
    if (m === "PUT") {
      if (!hub.get(id)) {
        req.resume();
        return send(res, 404, { error: "No such session." });
      }
      const body = await readBody(req);
      try {
        const list = hub.saveSavedChats(id, body);
        return list ? send(res, 200, list) : send(res, 404, { error: "No such session." });
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : String(e));
      }
    }
    return send(res, 405, { error: "Method not allowed." });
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
    if (seg.length === 1 && seg[0] === "events" && m === "GET") {
      const pc = url.searchParams.get("pc");
      if (pc !== null && !PC_NAME.test(pc)) return send(res, 400, { error: "The PC name may hold letters, digits, '.', '_' and '-' only (1-128)." });
      return events(req, res, pc);
    }
    if (seg.length === 1 && seg[0] === "peers" && m === "GET") return send(res, 200, peerNames());
    if (seg.length === 2 && seg[0] === "peer-replies" && m === "POST") return peerReply(req, res, seg[1], url.searchParams.get("pc"));
    if (seg[0] === "sessions" && seg.length >= 5 && seg[2] === "peers") return peerRoute(res, seg, m);
    if (seg[0] === "sessions" && seg.length >= 3 && seg[2] === "clips") return clipsRoute(req, res, seg, m);
    if (seg[0] === "sessions" && (seg.length === 3 || seg.length === 4) && seg[2] === "summaries") return summariesRoute(req, res, seg, m);
    if (seg[0] === "sessions" && seg.length === 3 && seg[2] === "shortcuts") return shortcutsRoute(req, res, seg[1], m);
    if (seg[0] === "sessions" && seg.length === 3 && seg[2] === "saved-chats") return savedChatsRoute(req, res, seg[1], m);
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

  const vncBridge = deps.vnc ? createVncBridge({ allow: deps.vnc.allow, resolve: deps.vnc.resolve, authorize: allowed, maxConnections: deps.vnc.maxConnections }) : null;
  vncBridge?.attach(server);

  let closing: Promise<void> | null = null;
  return {
    peers: peerNames,
    ask: askPeer,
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
        for (const p of [...pending.values()]) p.done(null, 504);
        for (const res of [...streams]) res.end();
        streams.clear();
        vncBridge?.close();
        if (!server.listening) return resolve();
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
      return closing;
    },
  };
}
