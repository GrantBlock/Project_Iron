// H12 voice transport: the mic and the WebRTC link to Netting core's voice agent (netting VOICE.md, Transport and
// Push to talk rows). The app only talks to it through this interface; tests set `window.__hoardVoiceTransport` (a
// stub, TEST-CONTRACT "H12") before the app starts, so no test ever opens the mic or a peer connection.
// Text turns and the Call state do not come from here: they arrive as `voice.turn` / `voice.state` on /events.
import type { SessionDescription, VoiceMode } from "@hoard/netting-api";

export type VoiceTransport = {
  /** Ask for the microphone; rejects with a DOMException named NotAllowedError when denied. Called before any POST. */
  getMic(): Promise<void>;
  /** Answer Netting's offer; the app posts `answer` to /voice/sessions/{id}/answer. */
  connect(offer: SessionDescription): Promise<{ answer: SessionDescription }>;
  /** Push to talk: the held clip's start and stop marks. */
  startClip(sessionId: string): void | Promise<void>;
  stopClip(sessionId: string): void | Promise<void>;
  setMode(mode: VoiceMode): void;
  /** Release the mic and the peer connection. Idempotent; a getMic still pending afterwards stops its tracks. */
  close(): void;
  /** Optional: called when the link to Netting fails mid-session (the app ends the session). */
  onError?(fn: () => void): void;
};

declare global {
  interface Window {
    __hoardVoiceTransport?: VoiceTransport;
  }
}

const ICE_WAIT_MS = 3000;

/** The real transport: getUserMedia + RTCPeerConnection answering Netting's offer (Pipecat small WebRTC, A). The
 *  mic track is sent only while a clip is held (Push to talk) or always (Call); marks go on Netting's data channel.
 *  Never exercised in tests. */
export function createWebRtcTransport(): VoiceTransport {
  let stream: MediaStream | null = null;
  let pc: RTCPeerConnection | null = null;
  let channel: RTCDataChannel | null = null;
  let audio: HTMLAudioElement | null = null;
  let mode: VoiceMode = "push_to_talk";
  let closed = false;
  let onError: (() => void) | null = null;
  const stopAll = (s: MediaStream | null) => {
    for (const t of s?.getTracks() ?? []) t.stop();
  };
  const track = () => stream?.getAudioTracks()[0] ?? null;
  const live = (on: boolean) => {
    const t = track();
    if (t) t.enabled = on;
  };
  const send = (msg: unknown) => {
    if (channel?.readyState === "open") channel.send(JSON.stringify(msg));
  };

  return {
    async getMic() {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("No microphone API", "NotAllowedError");
      const got = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (closed) {
        // Review r1: End/Back/unmount came first; the mic must not stay on.
        stopAll(got);
        throw new DOMException("Closed before the microphone was granted", "AbortError");
      }
      stream = got;
      live(false);
    },
    async connect(offer) {
      if (closed) throw new DOMException("Closed", "AbortError");
      pc = new RTCPeerConnection();
      const conn = pc;
      conn.onconnectionstatechange = () => {
        if (!closed && (conn.connectionState === "failed" || conn.connectionState === "disconnected")) onError?.();
      };
      for (const t of stream?.getTracks() ?? []) conn.addTrack(t, stream!);
      conn.ondatachannel = (e) => {
        channel = e.channel;
      };
      conn.ontrack = (e) => {
        audio ??= new Audio();
        audio.autoplay = true;
        audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
        audio.muted = mode !== "call"; // Push to talk answers as text only (VOICE.md)
      };
      await conn.setRemoteDescription(offer);
      await conn.setLocalDescription(await conn.createAnswer());
      // Non-trickle: wait (bounded) for ICE gathering so the answer carries the candidates.
      await new Promise<void>((resolve) => {
        if (conn.iceGatheringState === "complete") return resolve();
        const t = window.setTimeout(resolve, ICE_WAIT_MS);
        conn.addEventListener("icegatheringstatechange", () => {
          if (conn.iceGatheringState === "complete") {
            window.clearTimeout(t);
            resolve();
          }
        });
      });
      if (closed) throw new DOMException("Closed", "AbortError");
      const local = conn.localDescription;
      return { answer: { type: "answer", sdp: local?.sdp ?? "" } };
    },
    startClip(sessionId) {
      live(true);
      send({ type: "clip.start", sessionId });
    },
    stopClip(sessionId) {
      send({ type: "clip.stop", sessionId });
      live(false);
    },
    setMode(next) {
      mode = next;
      live(next === "call");
      if (audio) audio.muted = next !== "call";
    },
    onError(fn) {
      onError = fn;
    },
    close() {
      closed = true;
      stopAll(stream);
      channel?.close();
      pc?.close();
      if (audio) audio.srcObject = null;
      stream = null;
      pc = null;
      channel = null;
      audio = null;
    },
  };
}

/** The injected transport (tests), else the real one. Read when a session starts. */
export const getTransport = (): VoiceTransport => window.__hoardVoiceTransport ?? createWebRtcTransport();
