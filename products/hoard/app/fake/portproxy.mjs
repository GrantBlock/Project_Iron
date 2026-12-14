// H7: the fake's port proxy. Any request whose Host is `<port-id>.ports.localhost[:port]` comes here, before the
// /hoard/ static files and the API (it stands in for Netting's `https://<port-id>.ports.[netting-host]/` proxy).
// - Unknown id -> 404; no open grant (POST /api/v1/ports/{id}/open) -> 401 { code: "no_port_cookie" }; port down -> 502.
// - App "test": GET / (HTML), GET /app.js (opens ws://<host>/ws), and a WebSocket echo on /ws (`echo:<text>`).
// - App "refuse": GET / with X-Frame-Options DENY and CSP frame-ancestors 'none'.
// - The Hoard origin (http://localhost:<port> of this server) may read the framing headers (CORS, credentials):
//   Hoard probes them to tell a refusing app (ISSUES 20, A). No other origin gets CORS.
// - Every request and upgrade is logged for GET /__fake/port-log (headers lower-case, as received).
// The WebSocket is a minimal RFC 6455 server on Node's `upgrade` event: text frames, ping/pong and close, no
// extensions, no fragmented messages (the test app sends short text only).
import { createHash } from "node:crypto";

const HOST_RE = /^([a-z0-9-]+)\.ports\.localhost(?::\d+)?$/i;
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** The port id of a `<id>.ports.localhost[:port]` Host header, or null. */
export function portIdOfHost(host) {
  const m = HOST_RE.exec(String(host ?? ""));
  return m ? m[1].toLowerCase() : null;
}

const hoardOrigin = (req) => `http://localhost:${req.socket.localPort}`;

function logEntry(state, req, ws) {
  const url = new URL(req.url ?? "/", "http://fake.invalid");
  const entry = { n: state.rt.portLog.length + 1, method: req.method ?? "GET", url: url.pathname + url.search, host: String(req.headers.host ?? ""), status: null, ws, headers: { ...req.headers } };
  state.rt.portLog.push(entry);
  return entry;
}

/** Why the proxy refuses this port, or null when it may serve it. */
function refusal(state, id) {
  const port = state.ports.find((p) => p.id === id);
  if (!port) return { status: 404, type: "application/json", body: JSON.stringify({ code: "not_found", message: "no such port" }) };
  const until = state.rt.portGrants.get(id);
  if (!until || until < Date.now()) {
    return { status: 401, type: "application/json", body: JSON.stringify({ code: "no_port_cookie", message: "open the port first (POST /api/v1/ports/{id}/open)" }) };
  }
  if (port.status === "down") return { status: 502, type: "text/plain; charset=utf-8", body: "port down" };
  return null;
}

const testPage = (id) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test app ${id}</title>
<style>body{font-family:sans-serif;margin:16px;background:#fafaf8;color:#222226}input,button{font:inherit;min-height:44px}</style></head>
<body>
<h1 id="app-title">Test app ${id}</h1>
<p>WebSocket: <span id="ws-status">connecting</span></p>
<p><input id="ws-input" aria-label="Message"> <button id="ws-send" type="button">Send</button></p>
<p>Echo: <output id="ws-echo"></output></p>
<script src="/app.js"></script>
</body>
</html>
`;

const APP_JS = `(() => {
  const status = document.getElementById("ws-status");
  const ws = new WebSocket("ws://" + location.host + "/ws");
  ws.onopen = () => { status.textContent = "open"; };
  ws.onclose = () => { status.textContent = "closed"; };
  ws.onmessage = (e) => { document.getElementById("ws-echo").textContent = String(e.data); };
  document.getElementById("ws-send").addEventListener("click", () => ws.send(document.getElementById("ws-input").value));
})();
`;

const refusePage = (id) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Strict app ${id}</title></head>
<body><h1 id="app-title">Strict app ${id}</h1><p>This app refuses to be framed.</p></body></html>
`;

/** @param {{ state: any }} ctx @param {import("node:http").IncomingMessage} req @param {import("node:http").ServerResponse} res */
export function handlePort(ctx, req, res, id) {
  const state = ctx.state;
  const entry = logEntry(state, req, false);
  const url = new URL(req.url ?? "/", "http://fake.invalid");
  const head = req.method === "HEAD";
  const send = (status, type, body, extra = {}) => {
    entry.status = status;
    const headers = { "content-type": type, "content-length": Buffer.byteLength(body), "cache-control": "no-store", ...extra };
    if (req.headers.origin === hoardOrigin(req)) {
      Object.assign(headers, {
        "access-control-allow-origin": req.headers.origin,
        "access-control-allow-credentials": "true",
        "access-control-expose-headers": "x-frame-options, content-security-policy",
        vary: "origin",
      });
    }
    res.writeHead(status, headers);
    res.end(head ? undefined : body);
  };
  req.resume();
  const no = refusal(state, id);
  if (no) return send(no.status, no.type, no.body);
  if (req.method !== "GET" && !head) return send(405, "text/plain; charset=utf-8", "method not allowed");
  const app = state.rt.portApps.get(id) ?? "test";
  if (app === "refuse") {
    if (url.pathname !== "/") return send(404, "text/plain; charset=utf-8", "not found");
    return send(200, "text/html; charset=utf-8", refusePage(id), { "x-frame-options": "DENY", "content-security-policy": "frame-ancestors 'none'" });
  }
  if (url.pathname === "/") return send(200, "text/html; charset=utf-8", testPage(id));
  if (url.pathname === "/app.js") return send(200, "text/javascript; charset=utf-8", APP_JS);
  return send(404, "text/plain; charset=utf-8", "not found");
}

// ---- WebSocket (RFC 6455, minimal) ----

/** One server frame (never masked). */
function wsFrame(opcode, payload) {
  const len = payload.length;
  const head = len < 126 ? Buffer.from([0x80 | opcode, len]) : len < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  if (len >= 126 && len < 65536) {
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else if (len >= 65536) {
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, payload]);
}

/** Parse complete client frames from `buf`; returns { frames, rest }. Client frames are always masked. */
function parseFrames(buf) {
  const frames = [];
  let off = 0;
  for (;;) {
    if (buf.length - off < 2) break;
    const b0 = buf[off];
    const b1 = buf[off + 1];
    let len = b1 & 0x7f;
    let p = off + 2;
    if (len === 126) {
      if (buf.length - p < 2) break;
      len = buf.readUInt16BE(p);
      p += 2;
    } else if (len === 127) {
      if (buf.length - p < 8) break;
      len = Number(buf.readBigUInt64BE(p));
      p += 8;
    }
    const masked = (b1 & 0x80) !== 0;
    const maskLen = masked ? 4 : 0;
    if (buf.length - p < maskLen + len) break;
    const mask = masked ? buf.subarray(p, p + 4) : null;
    p += maskLen;
    const payload = Buffer.from(buf.subarray(p, p + len));
    if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    frames.push({ opcode: b0 & 0x0f, payload, masked });
    off = p + len;
  }
  return { frames, rest: buf.subarray(off) };
}

/** Node `upgrade` handler: the WebSocket echo of a port's test app on /ws. Anything else is refused. */
export function handlePortUpgrade(ctx, req, socket, head) {
  const id = portIdOfHost(req.headers.host);
  if (!id) {
    socket.destroy();
    return;
  }
  const state = ctx.state;
  const entry = logEntry(state, req, true);
  const reject = (status, text) => {
    entry.status = status;
    socket.end(`HTTP/1.1 ${status} ${text}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
  };
  const url = new URL(req.url ?? "/", "http://fake.invalid");
  const no = refusal(state, id);
  if (no) return reject(no.status, no.status === 502 ? "Bad Gateway" : no.status === 401 ? "Unauthorized" : "Not Found");
  const key = req.headers["sec-websocket-key"];
  if (url.pathname !== "/ws" || (state.rt.portApps.get(id) ?? "test") !== "test" || String(req.headers.upgrade).toLowerCase() !== "websocket" || !key) {
    return reject(400, "Bad Request");
  }
  const accept = createHash("sha1").update(`${key}${WS_GUID}`).digest("base64");
  entry.status = 101;
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
  const onData = (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    const { frames, rest } = parseFrames(buf);
    buf = Buffer.from(rest);
    for (const f of frames) {
      if (!f.masked) return socket.destroy(); // RFC 6455 5.1: a client frame must be masked
      if (f.opcode === 0x1) socket.write(wsFrame(0x1, Buffer.from(`echo:${f.payload.toString("utf8")}`)));
      else if (f.opcode === 0x9) socket.write(wsFrame(0xa, f.payload));
      else if (f.opcode === 0x8) {
        socket.end(wsFrame(0x8, f.payload.subarray(0, 2)));
        return;
      }
    }
  };
  socket.on("data", onData);
  socket.on("error", () => socket.destroy());
  if (buf.length) onData(Buffer.alloc(0));
  state.rt.portSockets.add(socket);
  socket.on("close", () => state.rt.portSockets.delete(socket));
}
