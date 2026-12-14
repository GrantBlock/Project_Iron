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
//   POST /__fake/events { type, data } -> { id }           POST /__fake/events/drop    POST /__fake/events/config { overlap? }
// `match` is "METHOD /api/v1/path", `*` = one segment; omitted = any /api/v1 request.
import { armFault } from "../faults.mjs";
import { httpError } from "../http.mjs";
import { freshState, patchState } from "../state.mjs";
import { appendEvent, closeStreams } from "./events.mjs";
import { uploadView } from "./uploads.mjs";

const CONNECTION = new Set(["online", "relayed", "no-tailnet", "server-down", "ca-untrusted"]);
const DEFAULT_TTL_S = 600;
const WHEN = new Set(["before", "mid-body", "after-apply"]);
const timesOf = (b) => (b.times === undefined ? 1 : b.times);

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
];
