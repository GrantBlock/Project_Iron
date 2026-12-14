// Frag: sessions, a session's thread, notes (append-only) and messages (the reply streams as frag.delta/frag.done).
// The reply is canned: the fake never calls an AI (Run 1 rule).
import { PHONE } from "../fixtures.mjs";
import { httpError } from "../http.mjs";
import { nextId } from "../state.mjs";
import { sendPage } from "./lists.mjs";

const now = () => new Date().toISOString();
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

async function addItem(a, kind) {
  const { state, params, body } = a;
  const session = findSession(state, params.id);
  const b = (await body()) ?? {};
  if (typeof b.body !== "string") throw httpError(400, "bad_request", "body is required");
  const item = {
    id: nextId(state, "item"),
    sessionId: session.id,
    kind,
    body: b.body,
    attachments: attachmentsFor(state, b.uploadIds),
    fromDevice: PHONE,
    createdAt: now(),
  };
  state.items.push(item);
  session.updatedAt = item.createdAt;
  return { session, item };
}

/** @type {import("../router.mjs").Route[]} */
export const fragRoutes = [
  {
    method: "GET",
    path: "/api/v1/frag/sessions",
    handle: (a) => sendPage(a, [...a.state.sessions].sort((x, y) => y.updatedAt.localeCompare(x.updatedAt))),
  },
  {
    method: "GET",
    path: "/api/v1/frag/sessions/:id",
    handle: ({ state, params, json }) => {
      const session = findSession(state, params.id);
      json(200, { session, items: state.items.filter((i) => i.sessionId === session.id) });
    },
  },
  {
    method: "POST",
    path: "/api/v1/frag/sessions/:id/notes",
    handle: async (a) => {
      const { item } = await addItem(a, "note");
      a.effect("note", item.id, item.body);
      a.emit("frag.note.added", item);
      a.json(201, item);
    },
  },
  {
    method: "POST",
    path: "/api/v1/frag/sessions/:id/messages",
    handle: async (a) => {
      const { session, item } = await addItem(a, "message");
      a.effect("message", item.id, item.body);
      const answerId = nextId(a.state, "item");
      const reply = `(fake Frag) Noted: ${item.body.slice(0, 60)}`;
      for (const delta of reply.match(/.{1,12}/gs) ?? []) a.emit("frag.delta", { sessionId: session.id, itemId: answerId, delta });
      const answer = { id: answerId, sessionId: session.id, kind: "answer", body: reply, attachments: [], fromDevice: "[pc-1]", createdAt: now() };
      a.state.items.push(answer);
      a.emit("frag.done", answer);
      a.json(201, item);
    },
  },
];
