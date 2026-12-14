// The /api/v1 pipeline of the fake: log -> armed faults -> auth -> idempotency -> route.
// - Log: every /api/v1 request (method, path + query, lower-case headers as received, status or null if dropped).
// - Connection state (/__fake/connection): no-tailnet drops every socket, server-down answers 503, ca-untrusted drops
//   an unauthenticated GET /health (stands in for a TLS failure).
// - Faults (/__fake/fail, drop, respond) come before auth. A 401 or 403 (forced or not) counts as an auth failure.
// - Auth: `Authorization: Bearer <token>`; GET /health and POST /devices/pair need none.
// - Idempotency: every POST needs Idempotency-Key (400 otherwise); a PUT may carry one. The first response for
//   (method, path, key) is stored if it is a 2xx (a 4xx is never pinned to a key: the client may fix the cause and
//   retry with the same key, review r1); PATCH too (H3). A repeat gets it again with `Idempotent-Replay: true` and changes nothing.
//   The check comes before If-Match, so a replayed PUT with a now-stale etag still gets its stored 200.
import { failCode, takeFault } from "./faults.mjs";
import { sendError, sendJson } from "./http.mjs";
import { appendEvent } from "./routes/events.mjs";

const OPEN = new Set(["GET /api/v1/health", "HEAD /api/v1/health", "POST /api/v1/devices/pair"]);

/** The device id for a request's bearer token, or null. */
export function deviceFor(state, req) {
  const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "");
  if (!m || state.rt.revoked) return null;
  const id = state.tokens[m[1]];
  return id && state.devices.some((d) => d.id === id) ? id : null;
}

/** @param {{ state: any }} ctx @param {(req, res, url, extra) => Promise<boolean>} route */
export async function handleApi(ctx, route, req, res, url) {
  const state = ctx.state;
  const rt = state.rt;
  const method = req.method ?? "GET";
  const entry = { n: rt.log.length + 1, method, url: url.pathname + url.search, headers: { ...req.headers }, status: null };
  rt.log.push(entry);
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (status, ...rest) => {
    entry.status = status;
    if (status === 401 || status === 403) rt.authFailures += 1;
    return writeHead(status, ...rest);
  };

  // H3 connection states (POST /__fake/connection), before faults and auth.
  const conn = rt.connection;
  if (conn === "no-tailnet" || (conn === "ca-untrusted" && url.pathname === "/api/v1/health" && !req.headers.authorization)) {
    req.socket.destroy();
    return;
  }
  if (conn === "server-down") {
    sendError(res, 503, "server_down", "Netting is not answering (forced by the fake)");
    return;
  }

  const fault = takeFault(state, method, url.pathname);
  if (fault?.type === "respond") {
    const status = Number(fault.status ?? 200);
    if (typeof fault.body === "string") {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", "content-length": Buffer.byteLength(fault.body) });
      res.end(fault.body);
    } else sendJson(res, status, fault.body);
    return;
  }
  if (fault?.type === "fail") {
    const status = Number(fault.status);
    sendError(res, status, failCode(status), `forced ${status} by the fake`);
    return;
  }
  const when = fault?.type === "drop" ? (fault.when ?? "before") : null;
  if (when === "before") {
    req.socket.destroy();
    return;
  }

  const device = OPEN.has(`${method} ${url.pathname}`) ? null : deviceFor(state, req);
  if (!OPEN.has(`${method} ${url.pathname}`) && !device) {
    sendError(res, 401, "unauthorized", "missing, unknown or revoked device token");
    return;
  }

  const key = req.headers["idempotency-key"] ? String(req.headers["idempotency-key"]) : null;
  if (method === "POST" && !key) {
    sendError(res, 400, "idempotency_key_required", "every POST needs an Idempotency-Key header");
    return;
  }
  const idemKey = key && (method === "POST" || method === "PUT" || method === "PATCH") ? `${method} ${url.pathname} ${key}` : null;
  const drop = () => res.destroy();

  if (idemKey && rt.idem.has(idemKey)) {
    const stored = rt.idem.get(idemKey);
    req.resume(); // the body is not needed
    if (when === "after-apply") return drop();
    sendJson(res, stored.status, stored.body, { ...stored.headers, "idempotent-replay": "true" });
    return;
  }

  const json = (status, body, headers = {}) => {
    if (idemKey && status >= 200 && status < 300) rt.idem.set(idemKey, { status, body, headers });
    if (when === "after-apply") return drop();
    sendJson(res, status, body, headers);
  };
  const extra = {
    json,
    key,
    device,
    dropMid: when === "mid-body",
    effect: (kind, id, body) => rt.effects.push({ kind, id, idempotencyKey: key, ...(body !== undefined ? { body } : {}) }),
    emit: (type, data) => appendEvent(state, type, data),
  };
  if (!(await route(req, res, url, extra))) json(404, { code: "not_found", message: `${method} ${url.pathname}` });
}
