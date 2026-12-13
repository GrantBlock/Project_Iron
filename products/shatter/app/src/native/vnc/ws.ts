// T8: a small WebSocket (RFC 6455) layer over Node's HTTP upgrade, for the VNC bridge (no `ws` package: the packaged
// main bundle needs no node_modules). Enough for a websockify-style byte pipe: binary and text frames (passed on as
// bytes), fragmentation, ping/pong, close; no extensions, no subprotocol other than an optional "binary" echo.
//   server: acceptUpgrade(req, socket, head) answers 101 and gives a WsConnection (client frames must be masked);
//   client: connectWs({ request, host, port, path, headers }) for a Connected PC's main process to the host's bridge.
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

export const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
/** The largest message accepted (A): far above a 4K raw frame update, small enough to refuse a runaway sender. */
export const MAX_MESSAGE = 64 * 1024 * 1024;

export function acceptKey(key: string): string {
  return createHash("sha1").update(key + WS_GUID).digest("base64");
}

/** One frame: FIN set, the given opcode; masked with a random key when `mask` (a client must mask). */
export function encodeFrame(opcode: number, payload: Uint8Array, mask: boolean): Buffer {
  const len = payload.length;
  const head = len < 126 ? 2 : len < 65536 ? 4 : 10;
  const out = Buffer.alloc(head + (mask ? 4 : 0) + len);
  out[0] = 0x80 | opcode;
  if (len < 126) out[1] = len;
  else if (len < 65536) {
    out[1] = 126;
    out.writeUInt16BE(len, 2);
  } else {
    out[1] = 127;
    out.writeBigUInt64BE(BigInt(len), 2);
  }
  if (mask) {
    out[1] |= 0x80;
    const key = randomBytes(4);
    key.copy(out, head);
    for (let i = 0; i < len; i++) out[head + 4 + i] = payload[i] ^ key[i & 3];
  } else out.set(payload, head);
  return out;
}

export interface WsConnection {
  /** False when the socket's buffer is full: wait for onDrain before sending more (backpressure). */
  send(data: Uint8Array): boolean;
  /** Stop / start reading from the socket (backpressure towards the peer). */
  pause(): void;
  resume(): void;
  /** Each time the socket's buffer has emptied after send() returned false. */
  onDrain(cb: () => void): void;
  /** Send a close frame (once) and end the socket. */
  close(code?: number): void;
  onMessage(cb: (data: Buffer) => void): void;
  /** Once, when the connection is gone (either side closed, or the socket failed). */
  onClose(cb: () => void): void;
  readonly closed: boolean;
}

/** Frames over an upgraded socket. `role` server: incoming frames must be masked; client: they must not be. */
export function wsConnection(socket: Duplex, role: "server" | "client", head?: Buffer): WsConnection {
  // Received bytes: chunks joined only once a whole frame is there (no join per chunk for a large frame).
  let buf: Buffer = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let chunksLen = 0;
  let want = 2;
  let parts: Buffer[] = [];
  let partsLen = 0;
  let inMessage = false;
  let sentClose = false;
  let gone = false;
  const messageCbs: ((d: Buffer) => void)[] = [];
  const closeCbs: (() => void)[] = [];
  const mask = role === "client";

  const finish = () => {
    if (gone) return;
    gone = true;
    socket.destroy();
    for (const cb of closeCbs.splice(0)) cb();
  };
  const write = (b: Buffer): boolean => (!gone && !socket.destroyed ? socket.write(b) : true);
  const close = (code = 1000) => {
    if (gone) return;
    if (!sentClose) {
      sentClose = true;
      const p = Buffer.alloc(2);
      p.writeUInt16BE(code, 0);
      write(encodeFrame(8, p, mask));
    }
    socket.end();
    // A peer that never answers the close is cut off (A: 2 s).
    setTimeout(finish, 2000).unref?.();
  };

  const parse = () => {
    for (;;) {
      want = 2;
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let at = 2;
      if (len === 126) {
        want = 4;
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        want = 10;
        if (buf.length < 10) return;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE)) return close(1009);
        len = Number(big);
        at = 10;
      }
      if ((buf[0] & 0x70) !== 0 || masked !== (role === "server")) return close(1002);
      if (len > MAX_MESSAGE || partsLen + len > MAX_MESSAGE) return close(1009);
      const need = at + (masked ? 4 : 0) + len;
      want = need;
      if (buf.length < need) return;
      let payload = buf.subarray(at + (masked ? 4 : 0), need);
      if (masked) {
        const key = buf.subarray(at, at + 4);
        const out = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ key[i & 3];
        payload = out;
      } else payload = Buffer.from(payload);
      buf = buf.subarray(need);
      if (opcode >= 8) {
        if (!fin || len > 125) return close(1002);
        if (opcode === 8) {
          if (!sentClose) {
            sentClose = true;
            write(encodeFrame(8, payload.subarray(0, 2), mask));
          }
          socket.end();
          return finish();
        }
        if (opcode === 9) write(encodeFrame(10, payload, mask));
        continue;
      }
      if (opcode === 0 ? !inMessage : inMessage) return close(1002);
      if (opcode !== 0 && opcode !== 1 && opcode !== 2) return close(1003);
      parts.push(payload);
      partsLen += payload.length;
      inMessage = !fin;
      if (fin) {
        const msg = parts.length === 1 ? parts[0] : Buffer.concat(parts);
        parts = [];
        partsLen = 0;
        for (const cb of messageCbs) cb(msg);
      }
    }
  };

  socket.on("data", (d: Buffer) => {
    chunks.push(d);
    chunksLen += d.length;
    if (buf.length + chunksLen < want) return;
    buf = buf.length || chunks.length > 1 ? Buffer.concat([buf, ...chunks]) : chunks[0];
    chunks.length = 0;
    chunksLen = 0;
    parse();
  });
  const drainCbs: (() => void)[] = [];
  socket.on("drain", () => {
    for (const cb of drainCbs) cb();
  });
  socket.on("end", () => finish());
  socket.on("close", () => finish());
  socket.on("error", () => finish());
  if (buf.length) queueMicrotask(parse);

  return {
    send(data) {
      if (gone || sentClose) return true;
      return write(encodeFrame(2, data, mask));
    },
    pause: () => void socket.pause(),
    resume: () => void socket.resume(),
    onDrain: (cb) => void drainCbs.push(cb),
    close,
    onMessage: (cb) => void messageCbs.push(cb),
    onClose(cb) {
      if (gone) queueMicrotask(cb);
      else closeCbs.push(cb);
    },
    get closed() {
      return gone;
    },
  };
}

/** Answer an HTTP error on an upgrade socket and close it. */
export function refuseUpgrade(socket: Duplex, status: number, text: string): void {
  if (socket.destroyed) return;
  const body = `${text}\n`;
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
}

/** Whether the request is a WebSocket upgrade we can answer (version 13, a 16-byte key). */
export function isWsRequest(req: IncomingMessage): boolean {
  const key = req.headers["sec-websocket-key"];
  return String(req.headers.upgrade ?? "").toLowerCase() === "websocket" && req.headers["sec-websocket-version"] === "13" && typeof key === "string" && Buffer.from(key, "base64").length === 16;
}

/** Complete the server handshake (101) and give the connection. */
export function acceptUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): WsConnection {
  const key = String(req.headers["sec-websocket-key"]);
  const offered = String(req.headers["sec-websocket-protocol"] ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const lines = ["HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", "Connection: Upgrade", `Sec-WebSocket-Accept: ${acceptKey(key)}`];
  if (offered.includes("binary")) lines.push("Sec-WebSocket-Protocol: binary");
  socket.write(`${lines.join("\r\n")}\r\n\r\n`);
  (socket as Duplex & { setNoDelay?: (b: boolean) => void }).setNoDelay?.(true);
  return wsConnection(socket, "server", head);
}

export interface WsClientOptions {
  request: typeof import("node:http").request;
  host: string;
  port: number;
  path: string;
  headers?: Record<string, string>;
  /** Give up on the handshake after this long (default 10 s). */
  timeoutMs?: number;
}

/** A WebSocket client connection (masking its frames), e.g. a Connected PC's main process to the host's bridge. */
export function connectWs(o: WsClientOptions): Promise<WsConnection> {
  return new Promise((resolve, reject) => {
    const key = randomBytes(16).toString("base64");
    const req = o.request({
      host: o.host,
      port: o.port,
      path: o.path,
      headers: { ...o.headers, Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Key": key, "Sec-WebSocket-Version": "13" },
    });
    const timer = setTimeout(() => {
      req.destroy();
      reject(new Error("The Shatter host's VNC bridge did not answer in time."));
    }, o.timeoutMs ?? 10_000);
    req.on("upgrade", (res, socket, head) => {
      clearTimeout(timer);
      if (res.headers["sec-websocket-accept"] !== acceptKey(key)) {
        socket.destroy();
        return reject(new Error("The Shatter host's VNC bridge answered wrongly."));
      }
      resolve(wsConnection(socket, "client", head));
    });
    req.on("response", (res) => {
      clearTimeout(timer);
      res.resume();
      const why = res.statusCode === 401 ? "the access password is missing or wrong" : res.statusCode === 403 ? "that target is not a VNC shortcut on the mesh VPN" : res.statusCode === 503 ? "too many VNC connections are open" : `HTTP ${res.statusCode}`;
      reject(new Error(`The Shatter host refused the VNC connection: ${why}.`));
    });
    req.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    req.end();
  });
}
