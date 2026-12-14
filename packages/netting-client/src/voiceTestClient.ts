// SPDX-License-Identifier: Apache-2.0
// V8 scripted voice client (A): drives a Talk-through session the way Hoard H12 does, for the V4–V7 tests and as a
// model for Hoard. HTTP goes through the injected Netting `client` only; audio, marks and captions go through the
// injected `transport` (a stand-in for the WebRTC audio track and data channel to the Netting host). No network or
// vendor library here: audio never goes anywhere but the transport.
import {
  Caption,
  VoiceSession,
  VoiceSessionCreated,
  type PttMark,
  type VoiceMode,
  type WebrtcAnswer,
} from "@netting/api";
import type { Client } from "./client";

/** The WebRTC stand-in: the real Hoard screen backs it with an RTCPeerConnection to the Netting host. */
export type VoiceTransport = {
  /** Take the host's SDP offer, return the local answer. */
  createAnswer(offer: { type: "offer"; sdp: string }): Promise<WebrtcAnswer>;
  /** Data channel: a push-to-talk mark. */
  sendMark(mark: PttMark): void;
  /** Audio track: one held clip. */
  sendAudio(clipId: string, bytes: Uint8Array): void;
  /** Data channel: every incoming message (validated as Caption by the client). Returns unsubscribe. */
  onCaption(fn: (c: unknown) => void): () => void;
  close(): void;
};

export type VoiceTestClientOptions = {
  client: Client;
  transport: VoiceTransport;
  /** Clock for mark times, in ms. Default Date.now. */
  now?: () => number;
};

export type VoiceTestClient = {
  start(o: { path: string; mode: VoiceMode }): Promise<{ sessionId: string }>;
  pushToTalk(clip: Uint8Array, durationMs: number): Promise<{ clipId: string }>;
  readonly captions: Caption[];
  onCaption(fn: (c: Caption) => void): () => void;
  switchMode(mode: VoiceMode): Promise<void>;
  end(): Promise<VoiceSession>;
  status(): Promise<VoiceSession>;
  readonly sessionId: string | null;
  readonly mode: VoiceMode | null;
};

export function createVoiceTestClient(o: VoiceTestClientOptions): VoiceTestClient {
  const { client, transport } = o;
  const now = o.now ?? Date.now;
  let sessionId: string | null = null;
  let mode: VoiceMode | null = null;
  let ended = false;
  let ending: Promise<VoiceSession> | null = null;
  let lastEnded: VoiceSession | null = null;
  let offTransport: (() => void) | null = null;
  let clipSeq = 0;
  const captions: Caption[] = [];
  const listeners = new Set<(c: Caption) => void>();

  const live = () => sessionId !== null && !ended;
  const requireLive = (what: string) => {
    if (!live()) throw new Error(`voiceTestClient: ${what} needs a live session.`);
  };
  const base = () => `/voice/sessions/${encodeURIComponent(sessionId!)}`;

  const receive = (raw: unknown) => {
    const p = Caption.safeParse(raw);
    if (!p.success) return;
    captions.push(p.data);
    for (const fn of [...listeners]) {
      try {
        fn(p.data);
      } catch {
        // A listener's failure must not stop captions.
      }
    }
  };

  return {
    async start({ path, mode: m }) {
      if (live() || ending) throw new Error("voiceTestClient: a session is already live.");
      const created = await client.request({
        method: "POST",
        path: "/voice/sessions",
        body: { kind: "talkthrough", path, mode: m },
        schema: VoiceSessionCreated,
      });
      const answer = await transport.createAnswer(created.webrtcOffer);
      sessionId = created.sessionId;
      mode = m;
      ended = false;
      lastEnded = null;
      offTransport = transport.onCaption(receive);
      await client.request({ method: "POST", path: `${base()}/answer`, body: answer, schema: VoiceSession });
      return { sessionId: created.sessionId };
    },

    async pushToTalk(clip, durationMs) {
      requireLive("pushToTalk");
      if (mode !== "push_to_talk") throw new Error("voiceTestClient: pushToTalk is for Push to talk mode only.");
      if (!(clip instanceof Uint8Array) || clip.byteLength === 0) throw new Error("voiceTestClient: empty clip.");
      if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error("voiceTestClient: durationMs must be positive.");
      const clipId = `clip-${++clipSeq}`;
      const startMs = Math.max(0, Math.round(now()));
      transport.sendMark({ type: "ptt.start", clipId, atMs: startMs });
      transport.sendAudio(clipId, clip);
      // Release: the stop mark is taken from the clock when the button is let go (after the hold).
      await Promise.resolve();
      transport.sendMark({ type: "ptt.stop", clipId, atMs: Math.max(startMs, Math.round(now())) });
      return { clipId };
    },

    get captions() {
      return captions;
    },

    onCaption(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },

    async switchMode(next) {
      requireLive("switchMode");
      if (next === mode) return;
      const s = await client.request({ method: "POST", path: `${base()}/mode`, body: { mode: next }, schema: VoiceSession });
      mode = s.mode;
    },

    async status() {
      if (sessionId === null) throw new Error("voiceTestClient: status needs a session.");
      return client.request({ method: "GET", path: base(), schema: VoiceSession });
    },

    async end() {
      if (sessionId === null) throw new Error("voiceTestClient: end needs a session.");
      if (ended && lastEnded) return lastEnded;
      if (ending) return ending;
      ending = (async () => {
        try {
          const s = await client.request({ method: "POST", path: `${base()}/end`, body: {}, schema: VoiceSession });
          ended = true;
          lastEnded = s;
          offTransport?.();
          offTransport = null;
          transport.close();
          return s;
        } finally {
          ending = null;
        }
      })();
      return ending;
    },

    get sessionId() {
      return sessionId;
    },
    get mode() {
      return mode;
    },
  };
}
