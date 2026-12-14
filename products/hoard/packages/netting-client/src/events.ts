// Server-sent events over fetch (native EventSource cannot send Authorization, and the token must not go in a URL).
// Resumes with Last-Event-ID (a header), drops ids it already delivered, and reconnects with the same backoff as
// requests (attempt resets after an open). 401/403 close the stream for good (401 also fires `revoked`).
import { SseEvent } from "@hoard/netting-api";
import { backoffDelay } from "./backoff";
import type { Core } from "./core";
import { RETRY_STATUS } from "./errors";

export type StreamState = "connecting" | "open" | "retrying" | "closed";
export type SubscribeOptions = { onState?(s: StreamState): void };
export type Events = {
  subscribe(onEvent: (e: SseEvent) => void, opts?: SubscribeOptions): () => void;
  /** The last delivered event id (null before the first). */
  readonly lastEventId: string | null;
};

type Frame = { id: string | null; event: string; data: string };

/** Incremental `text/event-stream` parser: feed text, get complete frames (blank-line terminated). */
export function createSseParser() {
  let buf = "";
  let cur: Frame = { id: null, event: "message", data: "" };
  let hasData = false;
  return (chunk: string): Frame[] => {
    buf += chunk;
    const out: Frame[] = [];
    let nl: number;
    while ((nl = buf.search(/\r\n|\r|\n/)) >= 0) {
      const line = buf.slice(0, nl);
      const sep = buf[nl] === "\r" && buf[nl + 1] === "\n" ? 2 : 1;
      if (buf[nl] === "\r" && nl + 1 === buf.length) break; // wait: maybe a \r\n split across chunks
      buf = buf.slice(nl + sep);
      if (line === "") {
        if (hasData || cur.id !== null) out.push(cur);
        cur = { id: null, event: "message", data: "" };
        hasData = false;
        continue;
      }
      if (line.startsWith(":")) continue; // comment / keep-alive
      const colon = line.indexOf(":");
      const field = colon < 0 ? line : line.slice(0, colon);
      let value = colon < 0 ? "" : line.slice(colon + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "id") cur.id = value;
      else if (field === "event") cur.event = value;
      else if (field === "data") {
        cur.data = hasData ? `${cur.data}\n${value}` : value;
        hasData = true;
      }
    }
    return out;
  };
}

export function createEvents(core: Core): Events {
  let lastId: string | null = null;
  const newer = (id: string) => lastId === null || Number(id) > Number(lastId);

  function subscribe(onEvent: (e: SseEvent) => void, opts: SubscribeOptions = {}) {
    const ctl = new AbortController();
    let stopped = false;
    let state: StreamState | null = null;
    const setState = (s: StreamState) => {
      if (state === "closed") return;
      state = s;
      try {
        opts.onState?.(s);
      } catch {
        // ignore listener errors
      }
    };

    const run = async () => {
      let attempt = 0;
      while (!stopped) {
        try {
          core.guard();
        } catch {
          setState("closed");
          return;
        }
        setState("connecting");
        const headers: Record<string, string> = { accept: "text/event-stream", ...core.authHeaders() };
        if (lastId !== null) headers["last-event-id"] = lastId;
        const res: Response | null = await core
          .fetch(core.apiUrl("/events"), { method: "GET", headers, signal: ctl.signal })
          .catch(() => null);
        if (stopped) {
          await res?.body?.cancel().catch(() => undefined);
          return;
        }
        if (res && (res.status === 401 || res.status === 403)) {
          await res.body?.cancel().catch(() => undefined);
          core.authFailed(res.status);
          setState("closed");
          return;
        }
        if (res && res.ok && res.body) {
          setState("open");
          attempt = 0;
          await pump(res.body);
          if (stopped) return;
        } else if (res && !res.ok && !RETRY_STATUS.has(res.status) && res.status < 500) {
          // Another 4xx: the server will not change its mind; stop.
          await res.body?.cancel().catch(() => undefined);
          setState("closed");
          return;
        } else {
          await res?.body?.cancel().catch(() => undefined);
        }
        setState("retrying");
        await core.clock.sleep(backoffDelay(attempt++, core.random));
      }
    };

    const pump = async (body: ReadableStream<Uint8Array>) => {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      const parse = createSseParser();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done || stopped) break;
          for (const f of parse(decoder.decode(value, { stream: true }))) {
            if (f.id === null || !newer(f.id)) continue;
            let data: unknown;
            try {
              data = JSON.parse(f.data);
            } catch {
              continue;
            }
            const ev = SseEvent.safeParse({ id: f.id, type: f.event, data });
            if (!ev.success) continue; // unknown or malformed event: skipped, not fatal
            lastId = f.id;
            if (!stopped) onEvent(ev.data);
          }
        }
      } catch {
        // dropped stream: the caller reconnects
      } finally {
        reader.cancel().catch(() => undefined);
      }
    };

    void run();
    return () => {
      if (stopped) return;
      stopped = true;
      ctl.abort();
      setState("closed");
    };
  }

  return {
    subscribe,
    get lastEventId() {
      return lastId;
    },
  };
}
