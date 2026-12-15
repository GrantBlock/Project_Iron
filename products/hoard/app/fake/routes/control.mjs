// /__fake/* — test control, only in the fake (never part of the Netting contract). JSON POSTs; not logged.
//   GET  /__fake/state            the data slices          POST /__fake/state   merge a patch per slice
//   POST /__fake/reset            everything back to fresh (data, log, faults, effects, uploads, events, streams)
//   POST /__fake/fail { match?, status, times? }           next matching requests get `status` { code, message }
//   POST /__fake/drop { match?, when?, times? }            cut the socket: before | mid-body | after-apply
//   POST /__fake/respond { match, status?, body, times? }  canned answer (string -> text/html, else JSON)
//   POST /__fake/revoke                                    the default token now gets 401
//   POST /__fake/pairing-code { ttlS?, code? } -> { code, payload, expiresAt }   a single-use code (default 10 min)
//   POST /__fake/connection { state }                      online | relayed | no-tailnet | server-down | ca-untrusted
//   GET  /__fake/log | /__fake/auth | /__fake/effects | /__fake/uploads/{id}
//   POST /__fake/node { id, name?, os?, online?, path?, lastSeen?, apps? }   upsert a computer, broadcast node.status (H4)
//   POST /__fake/recent { files: [{ name, modifiedAt?, mime?, size? }] }   add files under /Shared (H4)
//   POST /__fake/frag/sessions { sessions }   POST /__fake/frag/answer { text?, chunkSize?, delayMs? }   (H6, frag.mjs)
//   POST /__fake/frag/note { sessionId, body, fromDevice?, attachments? } -> { id }   a note from a PC (H6)
//   POST /__fake/events { type, data } -> { id }           POST /__fake/events/drop    POST /__fake/events/config { overlap? }
//   POST /__fake/ports { id, label, project, nodeId?, status?, app?, showOnPhones? } -> MobilePort   (H7, as Shatter)
//   POST /__fake/ports/status { id, status }   POST /__fake/ports/remove { id }   GET /__fake/port-log
//   /__fake/voice, /__fake/voice/script | clip | state | turn   (H12, voice.mjs)
//   POST /__fake/distill { installed }   GET /__fake/distill-log   (H13, ../distill.mjs)
// `match` is "METHOD /api/v1/path", `*` = one segment; omitted = any /api/v1 request.
import { armFault } from "../faults.mjs";
import { portProxyUrl } from "../fixtures.mjs";
import { httpError } from "../http.mjs";
import { freshState, nextId, patchState } from "../state.mjs";
import { appendEvent, closeStreams } from "./events.mjs";
import { clearFragTimers, fragControlRoutes } from "./frag.mjs";
import { uploadView } from "./uploads.mjs";

const CONNECTION = new Set(["online", "relayed", "no-tailnet", "server-down", "ca-untrusted"]);
const DEFAULT_TTL_S = 600;
const WHEN = new Set(["before", "mid-body", "after-apply"]);
/** ISO-8601 date-time with Z or an offset (what NodeStatus.lastSeen accepts). */
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const PATHS = new Set(["direct", "relayed"]);
const MIME = { md: "text/markdown", txt: "text/plain", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", heic: "image/heic", pdf: "application/pdf", json: "application/json" };
const mimeOf = (name) => MIME[/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ""] ?? "application/octet-stream";
const timesOf = (b) => (b.times === undefined ? 1 : b.times);
const PORT_STATUS = new Set(["up", "down", "unknown"]);
const PORT_APPS = new Set(["test", "refuse"]);
const PORT_ID = /^[a-z0-9-]+$/;

/** H7: a port as Shatter registers it (POST /__fake/ports), with the fields of a MobilePort. */
function shatterPort(state, req, b) {
  if (typeof b.id !== "string" || !PORT_ID.test(b.id)) throw httpError(400, "bad_request", "id must be lower-case letters, digits or -");
  if (typeof b.label !== "string" || typeof b.project !== "string") throw httpError(400, "bad_request", "label and project are required");
  const status = b.status ?? "up";
  const app = b.app ?? "test";
  if (!PORT_STATUS.has(status)) throw httpError(400, "bad_request", "status must be up, down or unknown");
  if (!PORT_APPS.has(app)) throw httpError(400, "bad_request", "app must be test or refuse");
  const listen = req.socket.localPort;
  return {
    port: {
      id: b.id, label: b.label, project: b.project, nodeId: b.nodeId ?? "pc-1", port: 3000 + state.ports.length, scheme: "http", path: "/",
      showOnPhones: b.showOnPhones ?? true, createdBy: "shatter", status, lastChecked: new Date().toISOString(), proxyUrl: portProxyUrl(b.id, listen),
    },
    app,
  };
}

/** @type {import("../router.mjs").Route[]} */
export const controlRoutes = [
  { method: "GET", path: "/__fake/state", handle: ({ state, json }) => json(200, state) },
  {
    method: "POST",
    path: "/__fake/state",
    handle: async ({ state, json, body }) => json(200, patchState(state, await body())),
  },
  {
    method: "POST",
    path: "/__fake/reset",
    handle: ({ ctx, json }) => {
      closeStreams(ctx.state);
      clearFragTimers(ctx.state);
      for (const socket of ctx.state.rt.portSockets) socket.destroy();
      ctx.state = freshState();
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/fail",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (!Number.isInteger(b.status) || b.status < 400 || b.status > 599) throw httpError(400, "bad_request", "status must be 400..599");
      armFault(state, { type: "fail", match: b.match, status: b.status, times: timesOf(b) });
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/drop",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      const when = b.when ?? "before";
      if (!WHEN.has(when)) throw httpError(400, "bad_request", "when must be before, mid-body or after-apply");
      armFault(state, { type: "drop", match: b.match, when, times: timesOf(b) });
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/respond",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (typeof b.match !== "string") throw httpError(400, "bad_request", "match is required");
      armFault(state, { type: "respond", match: b.match, status: b.status ?? 200, body: b.body, times: timesOf(b) });
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/revoke",
    handle: ({ state, json }) => {
      state.rt.revoked = true;
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/pairing-code",
    handle: async ({ state, req, json, body }) => {
      const b = (await body()) ?? {};
      const ttlS = b.ttlS === undefined ? DEFAULT_TTL_S : Number(b.ttlS);
      if (!Number.isFinite(ttlS)) throw httpError(400, "bad_request", "ttlS must be a number");
      if (b.code !== undefined && (typeof b.code !== "string" || !/^[\w-]+$/.test(b.code))) {
        throw httpError(400, "bad_request", "code must be letters, digits, - or _");
      }
      const code = b.code ?? `PAIR-${(++state.rt.seq).toString(36).toUpperCase().padStart(4, "0")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const expiresAt = Date.now() + ttlS * 1000;
      state.rt.codes.set(code, { expiresAt, used: false });
      const origin = `http://${req.headers.host ?? "localhost"}`;
      json(200, { code, payload: `hoard-pair:v1:${origin}:${code}`, expiresAt: new Date(expiresAt).toISOString() });
    },
  },
  {
    method: "POST",
    path: "/__fake/connection",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (!CONNECTION.has(b.state)) throw httpError(400, "bad_request", `state must be one of ${[...CONNECTION].join(", ")}`);
      state.rt.connection = b.state;
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/ports",
    handle: async ({ state, req, json, body }) => {
      const { port, app } = shatterPort(state, req, (await body()) ?? {});
      state.ports = [...state.ports.filter((p) => p.id !== port.id), port];
      state.rt.portApps.set(port.id, app);
      if (port.showOnPhones) appendEvent(state, "port.added", port);
      json(200, port);
    },
  },
  {
    method: "POST",
    path: "/__fake/ports/status",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (!PORT_STATUS.has(b.status)) throw httpError(400, "bad_request", "status must be up, down or unknown");
      const port = state.ports.find((p) => p.id === b.id);
      if (!port) throw httpError(404, "not_found", "no such port");
      port.status = b.status;
      port.lastChecked = new Date().toISOString();
      // The contract's PortStatusChange also carries lastChecked.
      if (port.showOnPhones) appendEvent(state, "port.status", { id: port.id, status: port.status, lastChecked: port.lastChecked });
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/ports/remove",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      const port = state.ports.find((p) => p.id === b.id);
      if (!port) throw httpError(404, "not_found", "no such port");
      state.ports = state.ports.filter((p) => p.id !== port.id);
      state.rt.portGrants.delete(port.id);
      state.rt.portApps.delete(port.id);
      if (port.showOnPhones) appendEvent(state, "port.removed", { id: port.id });
      json(200, { ok: true });
    },
  },
  { method: "GET", path: "/__fake/port-log", handle: ({ state, json }) => json(200, { requests: state.rt.portLog }) },
  { method: "GET", path: "/__fake/log", handle: ({ state, json }) => json(200, { requests: state.rt.log }) },
  { method: "GET", path: "/__fake/auth", handle: ({ state, json }) => json(200, { failures: state.rt.authFailures }) },
  { method: "GET", path: "/__fake/effects", handle: ({ state, json }) => json(200, { changes: state.rt.effects }) },
  {
    method: "GET",
    path: "/__fake/uploads/:id",
    handle: ({ state, params, json }) => {
      const view = uploadView(state, params.id);
      if (!view) throw httpError(404, "not_found", "no such upload");
      json(200, view);
    },
  },
  {
    method: "POST",
    path: "/__fake/node",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (typeof b.id !== "string" || !b.id) throw httpError(400, "bad_request", "id is required");
      if (b.path !== undefined && !PATHS.has(b.path)) throw httpError(400, "bad_request", "path must be direct or relayed");
      for (const k of ["name", "os"]) if (b[k] !== undefined && (typeof b[k] !== "string" || !b[k])) throw httpError(400, "bad_request", `${k} must be a non-empty string`);
      if (b.online !== undefined && typeof b.online !== "boolean") throw httpError(400, "bad_request", "online must be true or false");
      if (b.lastSeen !== undefined && b.lastSeen !== null && !(typeof b.lastSeen === "string" && ISO.test(b.lastSeen) && !Number.isNaN(Date.parse(b.lastSeen)))) {
        throw httpError(400, "bad_request", "lastSeen must be an ISO date-time or null");
      }
      if (b.apps !== undefined && !(Array.isArray(b.apps) && b.apps.every((a) => typeof a?.app === "string" && typeof a.running === "boolean" && typeof a.version === "string"))) {
        throw httpError(400, "bad_request", "apps must be [{ app, running, version }]");
      }
      let node = state.nodes.find((n) => n.id === b.id);
      if (!node) {
        node = { id: b.id, name: b.id, os: "windows", online: false, lastSeen: null, path: "direct", apps: [] };
        state.nodes.push(node);
      }
      for (const k of ["name", "os", "path"]) if (typeof b[k] === "string") node[k] = b[k];
      if (typeof b.online === "boolean") node.online = b.online;
      if (b.lastSeen === null || typeof b.lastSeen === "string") node.lastSeen = b.lastSeen;
      if (Array.isArray(b.apps)) node.apps = b.apps.map((a) => ({ app: String(a.app), running: !!a.running, version: String(a.version) }));
      appendEvent(state, "node.status", { ...node, apps: node.apps.map((a) => ({ ...a })) });
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/recent",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (!Array.isArray(b.files)) throw httpError(400, "bad_request", "files must be a list");
      for (const f of b.files) {
        if (typeof f?.name !== "string" || !f.name || f.name.includes("/")) throw httpError(400, "bad_request", "each file needs a plain name");
        const newest = Math.max(0, ...state.files.map((x) => Date.parse(x.modifiedAt) || 0));
        const modifiedAt = typeof f.modifiedAt === "string" ? new Date(f.modifiedAt).toISOString() : new Date(Math.max(Date.now(), newest + 1000)).toISOString();
        state.files.push({
          id: nextId(state, "file"),
          path: `/Shared/${f.name}`,
          name: f.name,
          kind: "file",
          mime: typeof f.mime === "string" ? f.mime : mimeOf(f.name),
          size: Number.isInteger(f.size) && f.size >= 0 ? f.size : 0,
          modifiedAt,
          modifiedBy: "[pc-1]",
          etag: nextId(state, "etag-r"),
          content: "",
        });
      }
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/events",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (typeof b.type !== "string") throw httpError(400, "bad_request", "type is required");
      json(200, { id: appendEvent(state, b.type, b.data ?? null) });
    },
  },
  {
    method: "POST",
    path: "/__fake/events/drop",
    handle: ({ state, json }) => {
      closeStreams(state);
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/events/config",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (b.overlap !== undefined) state.rt.eventOverlap = Math.max(0, Number(b.overlap) | 0);
      json(200, { overlap: state.rt.eventOverlap });
    },
  },
  ...fragControlRoutes,
];
