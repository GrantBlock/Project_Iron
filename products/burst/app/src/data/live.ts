// SPDX-License-Identifier: AGPL-3.0-only
// Live status client (B08 part 1): `WS /api/live?token=`, exponential backoff 0.5 s -> 10 s, back-fill with
// `GET /api/runs?since=` on every reconnect (and on the first open when the caller gives `since`). A back-fill that fails
// is retried with the same backoff; `since` stays at the last point a back-fill covered until one succeeds. UI wiring (grid, `state().live`) is part 2.
import { RunSchema, type Run } from "../model/index.ts";

export type LiveStatus = "connected" | "reconnecting";

/** Minimal WebSocket constructor shape (browser, Electron page, or Node 22 global). */
type WsCtor = new (url: string) => WebSocket;

export interface LiveOptions {
  /** Netting base URL, e.g. `http://127.0.0.1:4100`. */
  baseUrl: string;
  token: string;
  /** Called with each changed run (live message or back-fill). */
  onRun(run: Run): void;
  /** Called when the status changes. */
  onStatus?(status: LiveStatus): void;
  /** First retry delay, ms (default 500). */
  minDelayMs?: number;
  /** Retry delay cap, ms (default 10000). */
  maxDelayMs?: number;
  /** Server time of the caller's initial `GET /api/runs`; when given, the first open back-fills from it too. */
  since?: string;
  WebSocketImpl?: WsCtor;
  fetchImpl?: typeof fetch;
}

export interface LiveClient {
  status(): LiveStatus;
  /** The `since` of the next back-fill: the last server time (a `hello` clock or a run's `at`) known to be covered.
   * It does not move past a back-fill that has not succeeded yet. */
  lastSeen(): string | null;
  /** Current retry delay, ms (for tests). */
  nextDelayMs(): number;
  close(): void;
}

/** The delay after `attempt` failed tries: min * 2^attempt, capped at max. */
export function backoffMs(attempt: number, min = 500, max = 10_000): number {
  return Math.min(max, min * 2 ** Math.max(0, attempt));
}

const later = (a: string | null, b: unknown): string | null =>
  typeof b === "string" && !Number.isNaN(Date.parse(b)) && (a === null || Date.parse(b) > Date.parse(a)) ? b : a;

export function connectLive(opts: LiveOptions): LiveClient {
  const Ws = opts.WebSocketImpl ?? globalThis.WebSocket;
  const doFetch = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const min = opts.minDelayMs ?? 500;
  const max = opts.maxDelayMs ?? 10_000;
  const base = opts.baseUrl.replace(/\/+$/, "");
  const wsUrl = `${base.replace(/^http/, "ws")}/api/live?token=${encodeURIComponent(opts.token)}`;

  let status: LiveStatus = "reconnecting";
  let lastSeen: string | null = later(null, opts.since);
  let attempt = 0;
  let everOpened = false;
  let closed = false;
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Back-fill state for the current socket: `gen` invalidates work from an earlier socket.
  let gen = 0;
  let pending = false;
  let bfAttempt = 0;
  let bfTimer: ReturnType<typeof setTimeout> | null = null;
  let sockNow: string | null = null; // this socket's `hello.now`
  let sockAt: string | null = null; // latest `at` on this socket while a back-fill was pending

  const setStatus = (s: LiveStatus) => {
    if (s === status) return;
    status = s;
    opts.onStatus?.(s);
  };

  const emit = (raw: unknown) => {
    const p = RunSchema.safeParse(raw);
    if (p.success) opts.onRun(p.data);
  };

  const clearBf = () => {
    if (bfTimer) clearTimeout(bfTimer);
    bfTimer = null;
  };

  /** Resolves true when the runs changed since `since` were fetched and passed to `onRun`. */
  const fetchSince = async (since: string | null): Promise<boolean> => {
    const q = since ? `?since=${encodeURIComponent(since)}` : "";
    try {
      const res = await doFetch(`${base}/api/runs${q}`, { headers: { Authorization: `Bearer ${opts.token}` } });
      if (!res.ok || closed) return false;
      const runs = (await res.json()) as unknown;
      if (!Array.isArray(runs)) return false;
      for (const r of runs) emit(r);
      return true;
    } catch {
      return false;
    }
  };

  /** Back-fills from `lastSeen` for socket `g`; retries with backoff while that socket is the current one. */
  const backfill = async (g: number) => {
    const ok = await fetchSince(lastSeen);
    if (closed || g !== gen) return; // a newer socket back-fills again from the unchanged `lastSeen`
    if (ok) {
      pending = false;
      bfAttempt = 0;
      lastSeen = later(later(lastSeen, sockNow), sockAt);
      return;
    }
    const d = backoffMs(bfAttempt, min, max);
    bfAttempt += 1;
    bfTimer = setTimeout(() => {
      bfTimer = null;
      void backfill(g);
    }, d);
  };

  const schedule = () => {
    if (closed || timer) return;
    const d = backoffMs(attempt, min, max);
    attempt += 1;
    timer = setTimeout(() => {
      timer = null;
      open();
    }, d);
  };

  function open(): void {
    if (closed) return;
    let sock: WebSocket;
    try {
      sock = new Ws(wsUrl);
    } catch {
      schedule();
      return;
    }
    ws = sock;
    sock.addEventListener("open", () => {
      if (closed) return sock.close();
      attempt = 0;
      setStatus("connected");
      gen += 1;
      clearBf();
      sockNow = null;
      sockAt = null;
      bfAttempt = 0;
      // Back-fill after a drop, and on the first open when the caller gave the time of its initial load. `lastSeen` is
      // read when the fetch starts, so the result is a superset of what was missed (duplicates are harmless).
      pending = everOpened || opts.since !== undefined || pending;
      everOpened = true;
      if (pending) void backfill(gen);
    });
    sock.addEventListener("message", (e: MessageEvent) => {
      let m: { topic?: unknown; run?: unknown; now?: unknown; at?: unknown };
      try {
        m = JSON.parse(String(e.data)) as typeof m;
      } catch {
        return;
      }
      if (ws !== sock) return;
      // While a back-fill is pending, live times are held back: `lastSeen` must not pass the gap it has not covered yet.
      if (m.topic === "hello") {
        sockNow = later(sockNow, m.now);
        if (!pending) lastSeen = later(lastSeen, m.now);
      }
      if (m.topic === "runs") {
        if (pending) sockAt = later(sockAt, m.at);
        else lastSeen = later(lastSeen, m.at);
        emit(m.run);
      }
    });
    // A refused handshake can fire "error" without "close" (Node's WebSocket): either one ends this socket, once.
    let ended = false;
    const down = () => {
      if (ended) return;
      ended = true;
      if (ws === sock) ws = null;
      gen += 1; // stops this socket's back-fill retries; `pending` carries over to the next socket
      clearBf();
      if (closed) return;
      setStatus("reconnecting");
      schedule();
    };
    sock.addEventListener("close", down);
    sock.addEventListener("error", () => {
      down();
      try {
        sock.close();
      } catch {
        /* not open */
      }
    });
  }

  open();
  return {
    status: () => status,
    lastSeen: () => lastSeen,
    nextDelayMs: () => backoffMs(attempt, min, max),
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      clearBf();
      ws?.close();
      ws = null;
    },
  };
}
