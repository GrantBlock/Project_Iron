// H12 Talk through (netting VOICE.md V8; TEST-CONTRACT "H12 test contract"): one talk-through at a time against
// Netting core's voice agent, from a Frag session or a .md preview.
// - Start: mic first (transport.getMic, before any POST), then the event stream, then
//   POST /voice/sessions { kind: "talkthrough", path, mode: "push_to_talk" } -> { sessionId, webrtcOffer },
//   transport.connect(offer) -> answer, POST /voice/sessions/{id}/answer, and GET /voice/sessions/{id} for any turns
//   the stream delivered before the id was known (merged by turn id).
// - Push to talk: hold -> transport.startClip, release -> transport.stopClip; the reply comes as text turns.
// - Call: hands-free; the state indicator follows `voice.state`.
// - Mode switch: POST /voice/sessions/{id}/mode { mode } once and transport.setMode; same session, same transcript.
// - End: transport.close(), POST /voice/sessions/{id}/end, back to the source screen.
// AI rule (PLAN fold-in): the entry points exist only while a host is reachable (`talkAvailable`).
import { useSyncExternalStore } from "react";
import { VoiceSession, VoiceSessionCreated, type CallState, type VoiceMode, type VoiceTurn } from "@hoard/netting-api";
import type { Client } from "@hoard/netting-client";
import { z } from "zod";
import { getClient } from "../client";
import { session } from "../pairing/session";
import { getTransport, type VoiceTransport } from "./transport";

export type TalkSource = { kind: "frag"; sessionId: string } | { kind: "preview"; path: string };
export type TalkPhase = "connecting" | "ready" | "recording" | CallState | "denied" | "failed" | "lost";
export type TalkData = {
  source: TalkSource;
  path: string;
  title: string;
  sessionId: string | null;
  mode: VoiceMode;
  state: TalkPhase;
  turns: VoiceTurn[];
  /** A short message when something did not work (start, mode switch). */
  notice: string | null;
};

const Ok = z.object({ ok: z.literal(true) });
const STREAM_WAIT_MS = 3000;

let data: TalkData | null = null;
const listeners = new Set<() => void>();
const set = (next: TalkData | null) => {
  data = next;
  for (const fn of [...listeners]) fn();
};
const patch = (p: Partial<TalkData>) => {
  if (data) set({ ...data, ...p });
};

export const talkStore = {
  get: () => data,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

/** What `window.__hoard.state().talk` shows. */
export const talkHookState = (d: TalkData | null = data) => (d ? { sessionId: d.sessionId, mode: d.mode, state: d.state } : null);

type Run = {
  client: Client;
  transport: VoiceTransport;
  off: () => void;
  pending: VoiceTurn[];
  /** Set once the run is over (End, Back, unmount, failure, host lost): nothing it awaited may act after this. */
  ended: boolean;
  /** The session to end on Netting, once known. */
  sessionId: string | null;
  endPosted: boolean;
  offWatch: () => void;
};
let run: Run | null = null;

/** Review r1: release everything a run holds, once: the event stream, the host watch, the mic and the peer
 *  connection (transport.close stops the tracks), and the Netting session (POST /end). Safe to call again. */
function release(r: Run) {
  const first = !r.ended;
  r.ended = true;
  if (first) {
    r.off();
    r.offWatch();
    try {
      r.transport.close();
    } catch {
      // nothing to release
    }
  }
  if (r.sessionId && !r.endPosted) {
    r.endPosted = true;
    void r.client.request({ method: "POST", path: `/voice/sessions/${encodeURIComponent(r.sessionId)}/end`, schema: Ok }).catch(() => undefined);
  }
}

/** The host went away (connection left online/relayed, the browser went offline, or the transport failed): the
 *  session ends, the mic is released, and the screen says so; End leaves. */
function lose(r: Run) {
  if (run !== r || r.ended) return;
  release(r);
  patch({ state: "lost", notice: "Lost the connection to Netting, so the talk-through ended and the microphone is off. End to go back." });
}

/** Append turns not seen yet (by id), in arrival order; other sessions' turns are ignored. */
function addTurns(incoming: VoiceTurn[]) {
  if (!data?.sessionId) return;
  const sid = data.sessionId;
  const seen = new Set(data.turns.map((t) => t.id));
  const fresh = incoming.filter((t) => t.sessionId === sid && !seen.has(t.id) && (seen.add(t.id), true));
  if (fresh.length) patch({ turns: [...data.turns, ...fresh] });
}

const callPhase = (s: TalkPhase): s is CallState => s === "listening" || s === "speaking" || s === "interrupted";

/** Open the Talk through screen and start a session in Push to talk. */
export async function startTalk(source: TalkSource, title: string) {
  if (run) endTalk();
  const path = source.kind === "frag" ? `frag:${source.sessionId}` : source.path;
  const client = getClient();
  const transport = getTransport();
  const r: Run = { client, transport, off: () => undefined, pending: [], ended: false, sessionId: null, endPosted: false, offWatch: () => undefined };
  run = r;
  set({ source, path, title, sessionId: null, mode: "push_to_talk", state: "connecting", turns: [], notice: null });
  const mine = () => run === r && !r.ended;
  r.offWatch = watchHost(() => lose(r));
  transport.onError?.(() => lose(r));

  try {
    await transport.getMic();
  } catch {
    if (mine()) {
      release(r);
      patch({ state: "denied" });
    }
    return;
  }
  // Review r1: a mic granted after End/Back/unmount is released at once (close() again; the transport also stops
  // a stream that arrives after close()).
  if (!mine()) {
    release(r);
    try {
      transport.close();
    } catch {
      // already closed
    }
    return;
  }

  // Listen before the session exists, so its opening turns are not missed; the GET below catches any that were.
  let opened: () => void = () => undefined;
  const open = new Promise<void>((resolve) => (opened = resolve));
  r.off = client.events.subscribeAll(
    (e) => {
      if (run !== r) return;
      if (e.type === "voice.turn") {
        // Held until the session is ready, so a visible turn means the hold button works.
        if (data?.sessionId && data.state !== "connecting") addTurns([e.data]);
        else r.pending.push(e.data);
      } else if (e.type === "voice.state") {
        if (data?.sessionId === e.data.sessionId && data.mode === "call") patch({ state: e.data.state });
      }
    },
    { onState: (s) => s === "open" && opened() },
  );
  await Promise.race([open, new Promise((res) => setTimeout(res, STREAM_WAIT_MS))]);
  if (!mine()) return;

  let sessionId: string;
  try {
    const created = await client.request({ method: "POST", path: "/voice/sessions", body: { kind: "talkthrough", path, mode: "push_to_talk" }, schema: VoiceSessionCreated, retries: 1 });
    sessionId = created.sessionId;
    r.sessionId = sessionId;
    if (!mine()) {
      // Ended while the session was being made: end it on Netting too.
      release(r);
      return;
    }
    patch({ sessionId });
    const { answer } = await transport.connect(created.webrtcOffer);
    if (!mine()) return;
    await client.request({ method: "POST", path: `/voice/sessions/${encodeURIComponent(sessionId)}/answer`, body: { answer }, schema: Ok });
    if (!mine()) return;
    if (data?.state === "connecting") patch({ state: data.mode === "call" ? "listening" : "ready" });
    addTurns(r.pending);
    r.pending = [];
  } catch {
    // Review r1: a failed connect or answer stops the mic and closes the transport (and ends the session on Netting).
    const was = mine();
    release(r);
    if (was) patch({ state: "failed", notice: "Netting couldn't start the talk-through. End and try again." });
    return;
  }
  try {
    const s = await client.request({ method: "GET", path: `/voice/sessions/${encodeURIComponent(sessionId)}`, schema: VoiceSession });
    if (mine()) addTurns(s.turns);
  } catch {
    // the stream is the main source; this read only fills gaps
  }
}

/** Push to talk: the hold button went down. */
export function holdStart() {
  if (!run || !data?.sessionId || data.mode !== "push_to_talk" || data.state !== "ready") return;
  patch({ state: "recording" });
  void Promise.resolve(run.transport.startClip(data.sessionId)).catch(() => undefined);
}

/** Push to talk: the hold button was released; the clip is sent and the reply arrives as text. */
export function holdEnd() {
  if (!run || !data?.sessionId || data.state !== "recording") return;
  patch({ state: "ready" });
  void Promise.resolve(run.transport.stopClip(data.sessionId)).catch(() => undefined);
}

/** Switch Push to talk <-> Call mid-session: the same session and transcript. */
export async function switchMode(mode: VoiceMode) {
  const r = run;
  if (!r || !data?.sessionId || data.mode === mode || data.state === "connecting") return;
  const sid = data.sessionId;
  if (data.state === "recording") holdEnd();
  const prev = { mode: data.mode, state: data.state };
  patch({ mode, state: mode === "call" ? "listening" : "ready", notice: null });
  r.transport.setMode(mode);
  try {
    await r.client.request({ method: "POST", path: `/voice/sessions/${encodeURIComponent(sid)}/mode`, body: { mode }, schema: Ok });
  } catch {
    if (run !== r || data?.sessionId !== sid) return;
    r.transport.setMode(prev.mode);
    patch({ mode: prev.mode, state: callPhase(prev.state) || prev.state === "ready" ? prev.state : "ready", notice: "Netting couldn't switch modes. Try again." });
  }
}

/** End the talk-through (also when it never started) and leave the screen. */
export function endTalk() {
  const r = run;
  run = null;
  set(null);
  if (r) release(r);
}

const browserOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;
const reachable = () => {
  const c = session.get().connection;
  return browserOnline() && (c === "online" || c === "relayed");
};
const subscribeReachable = (fn: () => void) => {
  const off = session.subscribe(fn);
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    off();
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
};

/** Calls `onLost` when the host stops being reachable (it must be reachable now; "unknown" never counts as lost). */
function watchHost(onLost: () => void) {
  const check = () => {
    const c = session.get().connection;
    if (!browserOnline() || (c !== "online" && c !== "relayed" && c !== "unknown")) onLost();
  };
  return subscribeReachable(check);
}

/** AI rule: Talk through shows only while a host answers (removed, not disabled, otherwise). */
export const useTalkAvailable = () => useSyncExternalStore(subscribeReachable, reachable);
export const useTalk = () => useSyncExternalStore(talkStore.subscribe, talkStore.get);
