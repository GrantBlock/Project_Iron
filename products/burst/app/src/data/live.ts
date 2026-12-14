// SPDX-License-Identifier: AGPL-3.0-only
// Live status client (B08 part 1): `WS /api/live?token=`, exponential backoff 0.5 s -> 10 s, back-fill with
// `GET /api/runs?since=` on every reconnect. UI wiring (grid, `state().live`) is part 2.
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
  WebSocketImpl?: WsCtor;
  fetchImpl?: typeof fetch;
}

export interface LiveClient {
  status(): LiveStatus;
  /** Last server time seen (the `hello` clock or a run's `at`); the `since` of the next back-fill. */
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
  let lastSeen: string | null = null;
  let attempt = 0;
  let everOpened = false;
  let closed = false;
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const setStatus = (s: LiveStatus) => {
    if (s === status) return;
    status = s;
    opts.onStatus?.(s);
  };

  const emit = (raw: unknown) => {
    const p = RunSchema.safeParse(raw);
    if (p.success) opts.onRun(p.data);
  };

  const backfill = async (since: string | null) => {
    const q = since ? `?since=${encodeURIComponent(since)}` : "";
    try {
      const res = await doFetch(`${base}/api/runs${q}`, { headers: { Authorization: `Bearer ${opts.token}` } });
      if (!res.ok || closed) return;
      const runs = (await res.json()) as unknown;
      if (Array.isArray(runs)) for (const r of runs) emit(r);
    } catch {
      /* the next reconnect back-fills again */
    }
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
    const since = lastSeen;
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
      // Back-fill only after a drop: the first load is the caller's GET /api/runs.
      if (everOpened) void backfill(since);
      everOpened = true;
    });
    sock.addEventListener("message", (e: MessageEvent) => {
      let m: { topic?: unknown; run?: unknown; now?: unknown; at?: unknown };
      try {
        m = JSON.parse(String(e.data)) as typeof m;
      } catch {
        return;
      }
      if (m.topic === "hello") lastSeen = later(lastSeen, m.now);
      if (m.topic === "runs") {
        lastSeen = later(lastSeen, m.at);
        emit(m.run);
      }
    });
    // A refused handshake can fire "error" without "close" (Node's WebSocket): either one ends this socket, once.
    let ended = false;
    const down = () => {
      if (ended) return;
      ended = true;
      if (ws === sock) ws = null;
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
      ws?.close();
      ws = null;
    },
  };
}
