// Voice (H12): the fake V8 client of Netting core's talk-through agent (netting VOICE.md, Talk-through and Mode
// switch rows). No audio, no AI: the agent's turns come from a script (POST /__fake/voice/script) and each held clip
// (POST /__fake/voice/clip, sent by the tests' transport stub) plays the next scripted exchange. TEST-CONTRACT
// "H12 test contract". Everything lives in state.rt.voice, so /__fake/reset clears it.
//   Real: POST /voice/sessions -> { sessionId, webrtcOffer } (then voice.turn issue, options), POST .../answer,
//         POST .../mode { mode }, POST .../end, GET /voice/sessions/{id}
//   Control: POST /__fake/voice/script { issue, options, exchanges }, POST /__fake/voice/clip { sessionId },
//            POST /__fake/voice/state { sessionId?, state }, POST /__fake/voice/turn { sessionId?, role, text },
//            GET /__fake/voice
import { httpError } from "../http.mjs";
import { nextId } from "../state.mjs";
import { appendEvent } from "./events.mjs";

const MODES = new Set(["push_to_talk", "call"]);
const STATES = new Set(["listening", "speaking", "interrupted"]);
const ROLES = new Set(["issue", "options", "user", "agent"]);
const DEFAULT_SCRIPT = { issue: "Issue 1: (fake) the first open issue.", options: "Options: A) yes, B) no", exchanges: [] };
const CANNED = { user: "(fake) Next.", agent: "(fake) Noted. Next issue?" };

const voice = (state) => (state.rt.voice ??= { script: DEFAULT_SCRIPT, sessions: [], clips: [] });
const find = (state, id) => {
  const s = voice(state).sessions.find((x) => x.id === id);
  if (!s) throw httpError(404, "not_found", "no such voice session");
  return s;
};
/** The named session, or the latest one when none is named. */
const target = (state, id) => {
  if (id !== undefined && id !== null) {
    if (typeof id !== "string") throw httpError(400, "bad_request", "sessionId must be a string");
    return find(state, id);
  }
  const s = voice(state).sessions.at(-1);
  if (!s) throw httpError(404, "not_found", "no voice session yet");
  return s;
};

/** Append a text turn to the session and send it as `voice.turn`. */
function turn(state, s, role, text) {
  const t = { sessionId: s.id, id: nextId(state, "turn"), role, text };
  s.turns.push(t);
  appendEvent(state, "voice.turn", t);
  return t;
}

const view = (s) => ({
  id: s.id,
  kind: "talkthrough",
  mode: s.mode,
  issuesPath: s.path,
  state: s.endedAt ? "ended" : "live",
  startedAt: s.startedAt,
  ...(s.endedAt ? { endedAt: s.endedAt } : {}),
  currentIssueId: s.endedAt ? null : "issue-1",
  answered: [],
  deferred: [],
  turns: s.turns.map((t) => ({ ...t })),
});

/** @type {import("../router.mjs").Route[]} */
export const voiceRoutes = [
  {
    method: "POST",
    path: "/api/v1/voice/sessions",
    handle: async ({ state, body, json, effect }) => {
      const b = (await body()) ?? {};
      if (b.kind !== "talkthrough") throw httpError(400, "bad_request", "kind must be talkthrough");
      if (typeof b.path !== "string" || !b.path) throw httpError(400, "bad_request", "path is required");
      if (!MODES.has(b.mode)) throw httpError(400, "bad_request", "mode must be push_to_talk or call");
      const v = voice(state);
      const s = {
        id: nextId(state, "voice"),
        kind: "talkthrough",
        path: b.path,
        mode: b.mode,
        answered: 0,
        ended: 0,
        modeSwitches: [],
        startedAt: new Date().toISOString(),
        endedAt: null,
        turns: [],
        next: 0,
      };
      v.sessions.push(s);
      effect("voice.session", s.id);
      json(201, { sessionId: s.id, webrtcOffer: { type: "offer", sdp: `fake-offer-${s.id}` } });
      turn(state, s, "issue", v.script.issue);
      turn(state, s, "options", v.script.options);
    },
  },
  {
    method: "GET",
    path: "/api/v1/voice/sessions/:id",
    handle: ({ state, params, json }) => json(200, view(find(state, params.id))),
  },
  {
    method: "POST",
    path: "/api/v1/voice/sessions/:id/answer",
    handle: async ({ state, params, body, json }) => {
      const s = find(state, params.id);
      const b = (await body()) ?? {};
      if (b.answer?.type !== "answer" || typeof b.answer.sdp !== "string") throw httpError(400, "bad_request", "answer must be a WebRTC answer");
      s.answered += 1;
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/api/v1/voice/sessions/:id/mode",
    handle: async ({ state, params, body, json }) => {
      const s = find(state, params.id);
      const b = (await body()) ?? {};
      if (!MODES.has(b.mode)) throw httpError(400, "bad_request", "mode must be push_to_talk or call");
      if (s.endedAt) throw httpError(409, "ended", "the session has ended");
      s.mode = b.mode;
      s.modeSwitches.push(b.mode);
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/api/v1/voice/sessions/:id/end",
    handle: ({ state, params, json }) => {
      const s = find(state, params.id);
      s.ended += 1;
      s.endedAt ??= new Date().toISOString();
      json(200, { ok: true });
    },
  },
];

/** @type {import("../router.mjs").Route[]} */
export const voiceControlRoutes = [
  {
    method: "GET",
    path: "/__fake/voice",
    handle: ({ state, json }) => {
      const v = voice(state);
      json(200, {
        sessions: v.sessions.map((s) => ({ id: s.id, kind: s.kind, path: s.path, mode: s.mode, answered: s.answered, ended: s.ended, modeSwitches: [...s.modeSwitches] })),
        clips: v.clips.map((c) => ({ ...c })),
      });
    },
  },
  {
    method: "POST",
    path: "/__fake/voice/script",
    handle: async ({ state, body, json }) => {
      const b = (await body()) ?? {};
      if (typeof b.issue !== "string" || typeof b.options !== "string") throw httpError(400, "bad_request", "issue and options are required");
      const exchanges = b.exchanges ?? [];
      if (!Array.isArray(exchanges) || exchanges.some((x) => typeof x?.user !== "string" || typeof x?.agent !== "string")) {
        throw httpError(400, "bad_request", "exchanges must be a list of { user, agent }");
      }
      voice(state).script = { issue: b.issue, options: b.options, exchanges: exchanges.map((x) => ({ user: x.user, agent: x.agent })) };
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/voice/clip",
    handle: async ({ state, body, json }) => {
      const b = (await body()) ?? {};
      const s = target(state, b.sessionId);
      const v = voice(state);
      const x = v.script.exchanges[s.next] ?? CANNED;
      s.next += 1;
      v.clips.push({ sessionId: s.id, userText: x.user });
      turn(state, s, "user", x.user);
      turn(state, s, "agent", x.agent);
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/voice/state",
    handle: async ({ state, body, json }) => {
      const b = (await body()) ?? {};
      if (!STATES.has(b.state)) throw httpError(400, "bad_request", "state must be listening, speaking or interrupted");
      const s = target(state, b.sessionId);
      appendEvent(state, "voice.state", { sessionId: s.id, state: b.state });
      json(200, { ok: true });
    },
  },
  {
    method: "POST",
    path: "/__fake/voice/turn",
    handle: async ({ state, body, json }) => {
      const b = (await body()) ?? {};
      if (!ROLES.has(b.role) || typeof b.text !== "string") throw httpError(400, "bad_request", "role and text are required");
      const s = target(state, b.sessionId);
      const t = turn(state, s, b.role, b.text);
      json(200, { id: t.id });
    },
  },
];
