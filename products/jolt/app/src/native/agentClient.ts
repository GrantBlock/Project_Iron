// SPDX-License-Identifier: AGPL-3.0-only
// T2: the Netting Agent client's status side (SPEC "Netting Agent", J2; test/CONTRACT-TESTS.md part 4). Polls
// GET {agent}/v1/status every 2 s and listens to the Agent's SSE stream {agent}/v1/events for `core.status`:
//   connecting  before the first answer,
//   connected   the Agent answered with coreReachable true,
//   unreachable the Agent did not answer, or answered coreReachable false.
// `fetch` and the timers are passed in, never imported: the Electron main process passes Node's, the browser build the
// page's, the unit tests fakes. Nothing here imports Node or Electron.
import { AgentEventSchema, AgentStatusSchema, type AgentEvent, type NettingStatus } from "../contract";
import { clipChangeOf, type ClipChange } from "../clipboard/strip";

/** What the bridge and the page get: exactly these two fields. */
/** T8: the Agent's Jolt-internal events (a host's pick or save, a registration, an open). */
export type JoltEvent = Extract<AgentEvent, { type: `jolt.${string}` }>;

/** T7: core's pin and peer-clip events, relayed by the Agent. */
export type PinEvent = Extract<AgentEvent, { type: "pin.added" | "pin.removed" | "peer.clips.changed" }>;

export interface NettingState {
  state: NettingStatus;
  coreReachable: boolean;
}

/** The part of `fetch` the client uses. */
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null;
}>;

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface AgentClientDeps {
  fetch: FetchLike;
  /** The Agent's address, e.g. http://127.0.0.1:3800 (A, ISSUES 2); T9 makes it a Setting. */
  agentUrl: string;
  timers?: Timers;
  /** Status poll interval (2 s). */
  pollMs?: number;
  /** How long one status call may take before it counts as no answer (1.5 s). */
  timeoutMs?: number;
  /** First wait before reopening a dropped event stream (1 s); doubles on each failed try up to `maxReconnectMs`. */
  reconnectMs?: number;
  /** Longest wait between stream tries (8 s). The 2 s status poll keeps the 5 s promise meanwhile. */
  maxReconnectMs?: number;
}

export interface AgentClient {
  start(): void;
  stop(): void;
  /** T9: the Agent's address changed (`fetch` now reaches another Agent): drop the stream, report "connecting", and
   *  poll and open the stream again at once. Listeners are kept. */
  restart(): void;
  status(): NettingState;
  /** `cb` on every change of state or coreReachable. Returns the unsubscribe function. */
  onStatus(cb: (s: NettingState) => void): () => void;
  /** One status call now (also what the poll runs). */
  refresh(): Promise<NettingState>;
  /** T3: `cb` on every `item.changed` of the Agent's event stream (core `fs.changed`, relayed). Returns the unsubscribe. */
  onItemChanged(cb: (path: string | undefined) => void): () => void;
  /** T6: `cb` on every clip.captured (the clip already stripped to its stub when it is not clean) and clip.deleted. */
  onClipChanged(cb: (change: ClipChange) => void): () => void;
  /** T6: `cb` each time the event stream (re)opens, so a listener can read the clip list again. T7 (ISSUES 22): also when the
   *  Agent reports core reachable again on the stream (its own core subscription came back), since events may have been
   *  missed in either gap: every listener lists again. */
  onStreamOpen(cb: () => void): () => void;
  /** T7: `cb` on every pin.added, pin.removed and peer.clips.changed. */
  onPinEvent(cb: (e: PinEvent) => void): () => void;
  /** T8: `cb` on every jolt.* event (jolt.pick.requested/closed, jolt.registration.requested/closed, jolt.open.requested). */
  onJoltEvent(cb: (e: JoltEvent) => void): () => void;
}

export const POLL_MS = 2000;
export const TIMEOUT_MS = 1500;
export const RECONNECT_MS = 1000;
export const MAX_RECONNECT_MS = 8000;
/** The default Agent address (A, ISSUES 2: Agent port 3800, Draft). */
export const DEFAULT_AGENT_URL = "http://127.0.0.1:3800";

/** An Agent address: plain http on this machine only (the Agent is loopback only, SPEC "Security"); else undefined. */
export function agentAddress(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname) || url.username || url.password) return undefined;
  return `${url.protocol}//${url.host}`;
}

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
};

export function createAgentClient(deps: AgentClientDeps): AgentClient {
  const timers = deps.timers ?? defaultTimers;
  const pollMs = deps.pollMs ?? POLL_MS;
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS;
  const reconnectMs = deps.reconnectMs ?? RECONNECT_MS;
  const maxReconnectMs = deps.maxReconnectMs ?? MAX_RECONNECT_MS;
  let backoff = reconnectMs;
  const base = deps.agentUrl.replace(/\/+$/, "");

  let current: NettingState = { state: "connecting", coreReachable: false };
  const listeners = new Set<(s: NettingState) => void>();
  const itemListeners = new Set<(path: string | undefined) => void>();
  const clipListeners = new Set<(change: ClipChange) => void>();
  const openListeners = new Set<() => void>();
  const joltListeners = new Set<(e: JoltEvent) => void>();
  const pinListeners = new Set<(e: PinEvent) => void>();
  const emit = <A extends unknown[]>(set: Set<(...a: A) => void>, ...args: A) => {
    for (const l of [...set]) {
      try {
        l(...args);
      } catch {
        /* a listener's own error never stops the others */
      }
    }
  };
  let running = false;
  let pollTimer: unknown = null;
  let streamTimer: unknown = null;
  let stream: AbortController | null = null;
  let generation = 0;
  /** Status calls can overlap (poll and stream); only the latest one started may set the state. */
  let calls = 0;

  const set = (next: NettingState) => {
    if (next.state === current.state && next.coreReachable === current.coreReachable) return;
    current = next;
    for (const l of [...listeners]) {
      try {
        l({ ...current });
      } catch {
        /* a listener's own error never stops the others */
      }
    }
  };
  const fromReachable = (reachable: boolean): NettingState => (reachable ? { state: "connected", coreReachable: true } : { state: "unreachable", coreReachable: false });

  const refresh = async (): Promise<NettingState> => {
    const gen = generation;
    const call = ++calls;
    const ctl = new AbortController();
    const t = timers.setTimeout(() => ctl.abort(), timeoutMs);
    let next: NettingState;
    try {
      const res = await deps.fetch(`${base}/v1/status`, { headers: { accept: "application/json" }, signal: ctl.signal });
      const parsed = res.ok ? AgentStatusSchema.safeParse(await res.json()) : null;
      next = fromReachable(!!parsed?.success && parsed.data.coreReachable);
    } catch {
      next = fromReachable(false);
    } finally {
      timers.clearTimeout(t);
    }
    if (gen === generation && call === calls && running) set(next);
    return { ...current };
  };

  const poll = () => {
    if (!running) return;
    void refresh().finally(() => {
      if (running) pollTimer = timers.setTimeout(poll, pollMs);
    });
  };

  const openStream = async () => {
    if (!running) return;
    const gen = generation;
    const ctl = new AbortController();
    stream = ctl;
    try {
      const res = await deps.fetch(`${base}/v1/events`, { headers: { accept: "text/event-stream" }, signal: ctl.signal });
      if (!res.ok || !res.body) throw new Error(`events ${res.status}`);
      backoff = reconnectMs;
      if (gen === generation && running) emit(openListeners);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const line = frame.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          let data: unknown;
          try {
            data = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }
          // T6: clip events are stripped before any schema or listener sees them (src/clipboard/strip.ts).
          const change = clipChangeOf(data);
          if (change) {
            if (gen === generation && running) emit(clipListeners, change);
            continue;
          }
          const ev = AgentEventSchema.safeParse(data);
          if (ev.success && ev.data.type === "item.changed" && gen === generation && running) {
            const path = ev.data.path;
            for (const l of [...itemListeners]) {
              try {
                l(path);
              } catch {
                /* a listener's own error never stops the others */
              }
            }
          }
          if (ev.success && ev.data.type.startsWith("jolt.") && gen === generation && running) emit(joltListeners, ev.data as JoltEvent);
          if (ev.success && (ev.data.type === "pin.added" || ev.data.type === "pin.removed" || ev.data.type === "peer.clips.changed") && gen === generation && running) {
            emit(pinListeners, ev.data as PinEvent);
          }
          if (ev.success && ev.data.type === "core.status" && gen === generation && running) {
            set(fromReachable(ev.data.coreReachable));
            // ISSUES 22: the Agent's own core subscription is back; what core said meanwhile was never relayed.
            if (ev.data.coreReachable) emit(openListeners);
            // Confirm with a status call (the stream may run ahead of the probe).
            void refresh();
          }
        }
      }
    } catch {
      /* the Agent is gone or the stream was aborted */
    }
    if (stream === ctl) stream = null;
    if (running && gen === generation) {
      // The stream dropped: the Agent itself may be gone. Check now, and reopen the stream in a moment.
      void refresh();
      streamTimer = timers.setTimeout(() => void openStream(), backoff);
      backoff = Math.min(backoff * 2, maxReconnectMs);
    }
  };

  const api: AgentClient = {
    start() {
      if (running) return;
      running = true;
      generation++;
      backoff = reconnectMs;
      poll();
      void openStream();
    },
    stop() {
      running = false;
      generation++;
      if (pollTimer !== null) timers.clearTimeout(pollTimer);
      if (streamTimer !== null) timers.clearTimeout(streamTimer);
      pollTimer = streamTimer = null;
      stream?.abort();
      stream = null;
    },
    restart() {
      if (!running) return;
      api.stop();
      set({ state: "connecting", coreReachable: false });
      api.start();
    },
    status: () => ({ ...current }),
    onStatus(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    refresh,
    onItemChanged(cb) {
      itemListeners.add(cb);
      return () => void itemListeners.delete(cb);
    },
    onClipChanged(cb) {
      clipListeners.add(cb);
      return () => void clipListeners.delete(cb);
    },
    onStreamOpen(cb) {
      openListeners.add(cb);
      return () => void openListeners.delete(cb);
    },
    onJoltEvent(cb) {
      joltListeners.add(cb);
      return () => void joltListeners.delete(cb);
    },
    onPinEvent(cb) {
      pinListeners.add(cb);
      return () => void pinListeners.delete(cb);
    },
  };
  return api;
}
