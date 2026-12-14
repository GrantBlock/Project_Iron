// SPDX-License-Identifier: AGPL-3.0-only
// Fake Netting live channel (B08): `WS /api/live?token=` with a hand-written RFC 6455 upgrade (no dependency).
// Text frames out, JSON `{ topic, ... }` (`hello` with the fake clock on open; `runs` carries `at`, the update time); client frames are read only for close and ping. See e2e/CONTRACT-B08.md.
// Protocol checks (a fake, loopback only): the upgrade needs `Sec-WebSocket-Version: 13` (else 426); client frames that
// are unmasked, fragmented (FIN clear or continuation) or set reserved bits are closed with 1002, and frames over
// MAX_FRAME with 1009. Text, binary and pong frames are otherwise ignored.
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
/** How long `POST /__test/drop-live` refuses new upgrades. */
export const DROP_REFUSE_MS = 1000;
/** Largest client frame payload accepted (bytes); a larger declared length closes with 1009. */
export const MAX_FRAME = 1024 * 1024;

export interface LiveHub {
  /** Handles an HTTP upgrade; answers 401/404/503 and destroys the socket when refused. */
  upgrade(req: IncomingMessage, socket: Duplex, token: string): void;
  /** Sends `msg` as JSON to every open client. */
  publish(msg: { topic: string } & Record<string, unknown>): void;
  /** Closes every client and refuses upgrades for DROP_REFUSE_MS. */
  drop(): void;
  /** Ends a drop refusal (used by /__test/reset). */
  reset(): void;
  /** Closes every client (server shutdown). */
  closeAll(): void;
  readonly size: number;
}

/** One unmasked server frame. */
function frame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let head: Buffer;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, payload]);
}

function refuse(socket: Duplex, status: number, text: string, extra = ""): void {
  socket.end(`HTTP/1.1 ${status} ${text}\r\nconnection: close\r\n${extra}content-length: 0\r\n\r\n`);
  socket.destroy();
}

/** `now` is the fake clock; each client gets `{ topic: "hello", now }` on open, a starting point for `since`. */
export function createLiveHub(now: () => string): LiveHub {
  const clients = new Set<Duplex>();
  let refuseUntil = 0;

  const close = (socket: Duplex, code = 1000) => {
    if (!clients.delete(socket)) return;
    const p = Buffer.alloc(2);
    p.writeUInt16BE(code, 0);
    try {
      socket.write(frame(0x8, p));
    } catch {
      /* already gone */
    }
    socket.end();
    // Do not wait for the client's close frame: the drop must be prompt.
    setTimeout(() => socket.destroy(), 100).unref();
  };

  const read = (socket: Duplex) => {
    let buf = Buffer.alloc(0);
    let done = false;
    const fail = (code: number) => {
      done = true;
      buf = Buffer.alloc(0);
      close(socket, code);
    };
    socket.on("data", (chunk: Buffer) => {
      if (done) return;
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (buf.length < 2) return;
        const opcode = buf[0] & 0x0f;
        if ((buf[0] & 0x70) !== 0 || (buf[0] & 0x80) === 0 || opcode === 0 || (buf[1] & 0x80) === 0) return fail(1002);
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          off = 10;
        }
        if (len > MAX_FRAME) return fail(1009);
        const maskOff = off;
        if (masked) off += 4;
        if (buf.length < off + len) return;
        const payload = Buffer.from(buf.subarray(off, off + len));
        if (masked) for (let i = 0; i < len; i++) payload[i] ^= buf[maskOff + (i % 4)];
        buf = buf.subarray(off + len);
        if (opcode === 0x8) {
          // Echo the client's close code when it sent a valid one.
          const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
          done = true;
          return close(socket, code >= 1000 && code < 5000 && code !== 1005 && code !== 1006 ? code : 1000);
        } else if (opcode === 0x9) socket.write(frame(0xa, payload));
        // Text, binary and pong frames from the client are ignored.
      }
    });
    const gone = () => clients.delete(socket);
    socket.on("close", gone);
    socket.on("error", gone);
  };

  return {
    upgrade(req, socket, token) {
      // Node removes http's error listener from an upgraded socket: without one, a client that hangs up mid-refusal
      // (ECONNRESET/EPIPE) is an unhandled "error" event and kills the process.
      socket.on("error", () => {});
      const u = new URL(req.url ?? "/", "http://fake.local");
      const path = u.pathname.replace(/\/+$/, "");
      if (path !== "/api/live") return refuse(socket, 404, "Not Found");
      if (u.searchParams.get("token") !== token) return refuse(socket, 401, "Unauthorized");
      if (Date.now() < refuseUntil) return refuse(socket, 503, "Service Unavailable");
      const wsKey = req.headers["sec-websocket-key"];
      if (typeof wsKey !== "string" || String(req.headers.upgrade).toLowerCase() !== "websocket") return refuse(socket, 400, "Bad Request");
      if (req.headers["sec-websocket-version"] !== "13") return refuse(socket, 426, "Upgrade Required", "sec-websocket-version: 13\r\n");
      const accept = createHash("sha1").update(wsKey + GUID).digest("base64");
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\n" + `sec-websocket-accept: ${accept}\r\n\r\n`,
      );
      clients.add(socket);
      read(socket);
      socket.write(frame(0x1, Buffer.from(JSON.stringify({ topic: "hello", now: now() }), "utf8")));
    },
    publish(msg) {
      const f = frame(0x1, Buffer.from(JSON.stringify(msg), "utf8"));
      for (const c of clients) c.write(f);
    },
    drop() {
      refuseUntil = Date.now() + DROP_REFUSE_MS;
      for (const c of [...clients]) close(c, 1001);
    },
    reset() {
      refuseUntil = 0;
    },
    closeAll() {
      for (const c of [...clients]) {
        clients.delete(c);
        c.destroy();
      }
    },
    get size() {
      return clients.size;
    },
  };
}
