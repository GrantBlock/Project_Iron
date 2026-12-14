// Frag: sessions, a session's thread, notes (append-only) and messages (the reply streams as frag.delta/frag.done).
// The reply is canned: the fake never calls an AI (Run 1 rule). H6 (TEST-CONTRACT "H6 test contract"):
// - POST .../messages answers 201 at once; the answer follows on timers over SSE, `frag.delta` { sessionId, itemId,
//   delta } (one itemId throughout), then `frag.done` with the answer FragItem, which is also stored. The text, chunk
//   size and delay come from POST /__fake/frag/answer (state.rt.fragAnswer); timers live in state.rt.timers.
// - A phone note or message bumps the session's updatedAt and broadcasts `frag.session.updated` (A).
// - Test controls (`fragControlRoutes`, mounted under /__fake/frag/*): sessions (replace all), answer, note (from a PC).
import { clearTimeout, setTimeout } from "node:timers";
import { PHONE } from "../fixtures.mjs";
import { httpError } from "../http.mjs";
import { nextId } from "../state.mjs";
import { appendEvent } from "./events.mjs";
import { sendPage } from "./lists.mjs";

const now = () => new Date().toISOString();
const PC = "[pc-1]";
const KINDS = new Set(["message", "answer", "note", "capture"]);
export const DEFAULT_CHUNK = 12;

const findSession = (state, id) => {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) throw httpError(404, "not_found", "no such session");
  return s;
};
const attachmentsFor = (state, ids) => {
  if (ids === undefined) return [];
  if (!Array.isArray(ids)) throw httpError(400, "bad_request", "uploadIds must be a list");
  return ids.map((id) => {
    const up = state.uploads[id];
    if (!up || !up.complete) throw httpError(400, "unknown_upload", "an upload id is unknown or incomplete");
    return { id: up.id, name: up.name, mime: up.mime, size: up.size };
  });
};
const sessionView = (s) => ({ id: s.id, title: s.title, updatedAt: s.updatedAt, ...(s.summary !== undefined ? { summary: s.summary } : {}) });
/** A strictly later timestamp than `prev` (two writes in the same millisecond still order). */
const later = (prev) => new Date(Math.max(Date.now(), (Date.parse(prev ?? "") || 0) + 1)).toISOString();

/** Store an item in a session, bump the session and broadcast `frag.session.updated`. */
function store(state, session, item) {
  state.items.push(item);
  session.updatedAt = later(session.updatedAt) > item.createdAt ? later(session.updatedAt) : item.createdAt;
  appendEvent(state, "frag.session.updated", sessionView(session));
}

async function addItem(a, kind) {
  const { state, params, body } = a;
  const session = findSession(state, params.id);
  const b = (await body()) ?? {};
  if (typeof b.body !== "string") throw httpError(400, "bad_request", "body is required");
  const last = state.items.filter((i) => i.sessionId === session.id).map((i) => i.createdAt).sort().pop();
  const item = {
    id: nextId(state, "item"),
    sessionId: session.id,
    kind,
    body: b.body,
    attachments: attachmentsFor(state, b.uploadIds),
    fromDevice: PHONE,
    createdAt: later(last),
  };
  return { session, item };
}

/** Stream `text` as frag.delta events on timers, then frag.done with the stored answer. */
function streamAnswer(state, session, text) {
  const cfg = state.rt.fragAnswer ?? {};
  const size = Number.isInteger(cfg.chunkSize) && cfg.chunkSize > 0 ? cfg.chunkSize : DEFAULT_CHUNK;
  const delay = Number.isFinite(cfg.delayMs) && cfg.delayMs >= 0 ? cfg.delayMs : 0;
  const itemId = nextId(state, "item");
  const chunks = [];
  for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
  const timers = (state.rt.timers ??= new Set());
  const at = (ms, fn) => {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  };
  chunks.forEach((delta, i) => at(delay * i + 1, () => appendEvent(state, "frag.delta", { sessionId: session.id, itemId, delta })));
  at(delay * chunks.length + 2, () => {
    const last = state.items.filter((i) => i.sessionId === session.id).map((i) => i.createdAt).sort().pop();
    const answer = { id: itemId, sessionId: session.id, kind: "answer", body: text, attachments: [], fromDevice: PC, createdAt: later(last) };
    state.items.push(answer);
    session.updatedAt = later(session.updatedAt);
    appendEvent(state, "frag.done", answer);
    appendEvent(state, "frag.session.updated", sessionView(session));
  });
}

/** @type {import("../router.mjs").Route[]} */
export const fragRoutes = [
  {
    method: "GET",
    path: "/api/v1/frag/sessions",
    handle: (a) => sendPage(a, [...a.state.sessions].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)).map(sessionView)),
  },
  {
    method: "GET",
    path: "/api/v1/frag/sessions/:id",
    handle: ({ state, params, json }) => {
      const session = findSession(state, params.id);
      const items = state.items.filter((i) => i.sessionId === session.id).sort((x, y) => x.createdAt.localeCompare(y.createdAt));
      json(200, { session: sessionView(session), items });
    },
  },
  {
    method: "POST",
    path: "/api/v1/frag/sessions/:id/notes",
    handle: async (a) => {
      const { session, item } = await addItem(a, "note");
      a.effect("note", item.id, item.body);
      a.state.items.push(item);
      a.emit("frag.note.added", item);
      session.updatedAt = later(session.updatedAt) > item.createdAt ? later(session.updatedAt) : item.createdAt;
      a.emit("frag.session.updated", sessionView(session));
      a.json(201, item);
    },
  },
  {
    method: "POST",
    path: "/api/v1/frag/sessions/:id/messages",
    handle: async (a) => {
      const { session, item } = await addItem(a, "message");
      a.effect("message", item.id, item.body);
      store(a.state, session, item);
      const cfg = a.state.rt.fragAnswer ?? {};
      const text = typeof cfg.text === "string" && cfg.text ? cfg.text : `(fake Frag) Noted: ${item.body.slice(0, 60)}`;
      a.json(201, item);
      streamAnswer(a.state, session, text);
    },
  },
];

const ISO = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));

/** @type {import("../router.mjs").Route[]} */
export const fragControlRoutes = [
  {
    // H6 r1 (Coder): the server forgets its event log, so a resumed stream gets nothing it missed (a lost frag.done).
    method: "POST",
    path: "/__fake/events/forget",
    handle: ({ state, json }) => {
      state.rt.events.length = 0;
      json(200, { ok: true });
    },
  },
  {
    // H6 r1 (Coder): the stored bytes of a completed upload (to check what left the phone, e.g. no GPS).
    method: "GET",
    path: "/__fake/uploads/:id/bytes",
    handle: ({ state, params, res }) => {
      const bytes = state.rt.uploadBytes?.[params.id];
      if (!bytes) throw httpError(404, "not_found", "no completed upload with that id");
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": bytes.length });
      res.end(bytes);
    },
  },
  {
    method: "POST",
    path: "/__fake/frag/sessions",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (!Array.isArray(b.sessions)) throw httpError(400, "bad_request", "sessions must be a list");
      const sessions = [];
      const items = [];
      for (const s of b.sessions) {
        if (typeof s?.id !== "string" || !s.id || typeof s.title !== "string") throw httpError(400, "bad_request", "each session needs an id and a title");
        if (s.updatedAt !== undefined && !ISO(s.updatedAt)) throw httpError(400, "bad_request", "updatedAt must be an ISO date-time");
        sessions.push({ id: s.id, title: s.title, updatedAt: s.updatedAt ? new Date(s.updatedAt).toISOString() : now(), ...(typeof s.summary === "string" ? { summary: s.summary } : {}) });
        for (const it of s.items ?? []) {
          if (!KINDS.has(it?.kind) || typeof it.body !== "string") throw httpError(400, "bad_request", "each item needs a kind and a body");
          items.push({
            id: typeof it.id === "string" && it.id ? it.id : nextId(state, "item"),
            sessionId: s.id,
            kind: it.kind,
            body: it.body,
            attachments: Array.isArray(it.attachments) ? it.attachments.map((x) => ({ id: String(x.id), name: String(x.name), mime: String(x.mime), size: Number(x.size) || 0 })) : [],
            fromDevice: typeof it.fromDevice === "string" && it.fromDevice ? it.fromDevice : PC,
            createdAt: ISO(it.createdAt) ? new Date(it.createdAt).toISOString() : now(),
          });
        }
      }
      state.sessions = sessions;
      state.items = items;
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/frag/answer",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (b.text !== undefined && typeof b.text !== "string") throw httpError(400, "bad_request", "text must be a string");
      if (b.chunkSize !== undefined && !(Number.isInteger(b.chunkSize) && b.chunkSize > 0)) throw httpError(400, "bad_request", "chunkSize must be a positive integer");
      if (b.delayMs !== undefined && !(Number.isFinite(b.delayMs) && b.delayMs >= 0)) throw httpError(400, "bad_request", "delayMs must be 0 or more");
      state.rt.fragAnswer = { text: b.text, chunkSize: b.chunkSize, delayMs: b.delayMs };
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/frag/note",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (typeof b.sessionId !== "string" || typeof b.body !== "string") throw httpError(400, "bad_request", "sessionId and body are required");
      const session = findSession(state, b.sessionId);
      const last = state.items.filter((i) => i.sessionId === session.id).map((i) => i.createdAt).sort().pop();
      const item = {
        id: nextId(state, "item"),
        sessionId: session.id,
        kind: "note",
        body: b.body,
        attachments: Array.isArray(b.attachments) ? b.attachments.map((x) => ({ id: String(x.id), name: String(x.name), mime: String(x.mime), size: Number(x.size) || 0 })) : [],
        fromDevice: typeof b.fromDevice === "string" && b.fromDevice ? b.fromDevice : PC,
        createdAt: later(last),
      };
      state.items.push(item);
      session.updatedAt = later(session.updatedAt) > item.createdAt ? later(session.updatedAt) : item.createdAt;
      appendEvent(state, "frag.note.added", item);
      appendEvent(state, "frag.session.updated", sessionView(session));
      json(200, { id: item.id });
    },
  },
];

/** Stop the answer streamer's timers (POST /__fake/reset). */
export function clearFragTimers(state) {
  for (const t of state.rt.timers ?? []) clearTimeout(t);
  state.rt.timers?.clear();
}
