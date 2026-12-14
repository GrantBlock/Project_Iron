import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// H12 review r1 (Coder regression tests): the mic is never left on. A getUserMedia that resolves after End stops its
// tracks at once; a failed connect/answer stops them and closes the transport; a host drop mid-session ends the
// session and releases the mic, with a message.

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const sess = { connection: "online" as string };
  const requests: { method: string; path: string }[] = [];
  const fail = new Set<string>();
  return { listeners, sess, requests, fail };
});

vi.mock("../pairing/session", () => ({
  session: {
    get: () => h.sess,
    subscribe(fn: () => void) {
      h.listeners.add(fn);
      return () => h.listeners.delete(fn);
    },
  },
}));

vi.mock("../client", () => ({
  getClient: () => ({
    events: {
      subscribeAll: (_fn: unknown, opts?: { onState?: (s: string) => void }) => {
        queueMicrotask(() => opts?.onState?.("open"));
        return () => undefined;
      },
    },
    request: async (o: { method: string; path: string }) => {
      h.requests.push({ method: o.method, path: o.path });
      if (h.fail.has(`${o.method} ${o.path}`)) throw new Error("refused");
      if (o.path === "/voice/sessions") return { sessionId: "v-1", webrtcOffer: { type: "offer", sdp: "x" } };
      if (o.method === "GET") return { turns: [] };
      return { ok: true };
    },
  }),
}));

import { createWebRtcTransport, type VoiceTransport } from "./transport";
import { endTalk, startTalk, talkStore } from "./store";

const setConnection = (c: string) => {
  h.sess.connection = c;
  for (const fn of [...h.listeners]) fn();
};
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

/** A fake MediaStream whose tracks count stop() calls. */
function fakeStream() {
  const track = { enabled: true, stopped: 0, stop() { this.stopped += 1; } };
  return { track, stream: { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream };
}

/** getUserMedia that resolves only when told to. */
function delayedGum() {
  const { track, stream } = fakeStream();
  let grant: () => void = () => undefined;
  const gum = vi.fn(() => new Promise<MediaStream>((res) => (grant = () => res(stream))));
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: gum } });
  return { track, gum, grant: () => grant() };
}

/** A stub transport around the real one's mic handling, with connect controllable. */
function stub(o: { connect?: () => Promise<{ answer: { type: "answer"; sdp: string } }> } = {}) {
  const real = createWebRtcTransport();
  const calls: string[] = [];
  let onError: (() => void) | null = null;
  const t: VoiceTransport = {
    getMic: () => (calls.push("getMic"), real.getMic()),
    connect: o.connect ?? (async () => (calls.push("connect"), { answer: { type: "answer", sdp: "a" } })),
    startClip: () => undefined,
    stopClip: () => undefined,
    setMode: () => undefined,
    close: () => (calls.push("close"), real.close()),
    onError: (fn) => (onError = fn),
  };
  window.__hoardVoiceTransport = t;
  return { calls, fireError: () => onError?.() };
}

beforeEach(() => {
  h.requests.length = 0;
  h.fail.clear();
  h.sess.connection = "online";
});
afterEach(() => {
  endTalk();
  delete window.__hoardVoiceTransport;
});

describe("H12 r1: the real transport's mic", () => {
  it("a getUserMedia that resolves after close() stops its tracks at once and rejects", async () => {
    const g = delayedGum();
    const t = createWebRtcTransport();
    const p = t.getMic();
    t.close();
    g.grant();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
    expect(g.track.stopped).toBe(1);
  });

  it("close() after a granted mic stops the tracks", async () => {
    const g = delayedGum();
    const t = createWebRtcTransport();
    const p = t.getMic();
    g.grant();
    await p;
    expect(g.track.stopped).toBe(0);
    t.close();
    expect(g.track.stopped).toBe(1);
  });
});

describe("H12 r1: the talk store releases the mic", () => {
  it("End before the mic is granted: tracks stopped when it arrives, nothing posted", async () => {
    const g = delayedGum();
    const s = stub();
    void startTalk({ kind: "frag", sessionId: "sess-1" }, "t");
    await flush();
    endTalk();
    g.grant();
    await flush();
    expect(g.track.stopped).toBe(1);
    expect(s.calls).toContain("close");
    expect(h.requests).toEqual([]);
    expect(talkStore.get()).toBeNull();
  });

  it("a failed connect stops the tracks, closes the transport and ends the session on Netting", async () => {
    const g = delayedGum();
    const s = stub({ connect: () => Promise.reject(new Error("ice failed")) });
    void startTalk({ kind: "frag", sessionId: "sess-1" }, "t");
    g.grant();
    await flush();
    await flush();
    expect(talkStore.get()?.state).toBe("failed");
    expect(g.track.stopped).toBe(1);
    expect(s.calls).toContain("close");
    expect(h.requests.map((r) => `${r.method} ${r.path}`)).toContain("POST /voice/sessions/v-1/end");
  });

  it("a failed answer POST stops the tracks and closes the transport", async () => {
    const g = delayedGum();
    h.fail.add("POST /voice/sessions/v-1/answer");
    const s = stub();
    void startTalk({ kind: "frag", sessionId: "sess-1" }, "t");
    g.grant();
    await flush();
    await flush();
    expect(talkStore.get()?.state).toBe("failed");
    expect(g.track.stopped).toBe(1);
    expect(s.calls.filter((c) => c === "close").length).toBeGreaterThanOrEqual(1);
  });

  it("the host drops mid-session: session ended, mic released, a message shown", async () => {
    const g = delayedGum();
    stub();
    void startTalk({ kind: "frag", sessionId: "sess-1" }, "t");
    g.grant();
    await flush();
    await flush();
    expect(talkStore.get()?.state).toBe("ready");
    setConnection("server-down");
    expect(talkStore.get()?.state).toBe("lost");
    expect(talkStore.get()?.notice).toMatch(/connection/i);
    expect(g.track.stopped).toBe(1);
    expect(h.requests.map((r) => `${r.method} ${r.path}`)).toContain("POST /voice/sessions/v-1/end");
    const ends = h.requests.filter((r) => r.path.endsWith("/end")).length;
    endTalk(); // End after the loss leaves without a second /end
    expect(h.requests.filter((r) => r.path.endsWith("/end")).length).toBe(ends);
  });

  it("a transport error mid-session ends it the same way", async () => {
    const g = delayedGum();
    const s = stub();
    void startTalk({ kind: "frag", sessionId: "sess-1" }, "t");
    g.grant();
    await flush();
    await flush();
    s.fireError();
    expect(talkStore.get()?.state).toBe("lost");
    expect(g.track.stopped).toBe(1);
  });
});
