// Server-sent events over fetch (native EventSource cannot send Authorization, and the token must not go in a URL).
// Resumes with Last-Event-ID (a header), drops ids it already delivered, and reconnects with the same backoff as
// requests (attempt resets after an open). 401/403 close the stream for good (401 also fires `revoked`); network
// errors, 5xx, 408, 425 and 429 reconnect (429/503 honour Retry-After); any other 4xx closes it. Each subscription
// keeps its own last id, so two screens listening at once both get every event. The `retry:` field is ignored: the
// client owns the backoff.
import { AnyEvent, SseEvent, SseEventTypes } from "@hoard/netting-api";
import { backoffDelay } from "./backoff";
import type { Core } from "./core";
import { RETRY_STATUS, retryAfterMs } from "./errors";

export type StreamState = "connecting" | "open" | "retrying" | "closed";
export type SubscribeOptions = { onState?(s: StreamState): void };
export type Events = {
  subscribe(onEvent: (e: SseEvent) => void, opts?: SubscribeOptions): () => void;
  /** Like subscribe, also delivering the Draft voice events (`voice.turn`, `voice.state`; H12). */
  subscribeAll(onEvent: (e: AnyEvent) => void, opts?: SubscribeOptions): () => void;
  /** The last delivered event id (null before the first). */
  readonly lastEventId: string | null;
};

type Frame = { id: string | null; event: string; data: string };

/** Incremental `text/event-stream` parser: feed text, get complete frames (blank-line terminated). Call with
 *  `final = true` at the end of the stream so a trailing lone CR still ends its line. A leading BOM is dropped. */
export function createSseParser() {
  let buf = "";
  let first = true;
  let cur: Frame = { id: null, event: "message", data: "" };
  let hasData = false;
  return (chunk: string, final = false): Frame[] => {
    buf += chunk;
    if (first && buf.length > 0) {
      if (buf.charCodeAt(0) === 0xfeff) buf = buf.slice(1);
      first = false;
    }
    const out: Frame[] = [];
    let nl: number;
    while ((nl = buf.search(/\r\n|\r|\n/)) >= 0) {
      const line = buf.slice(0, nl);
      const sep = buf[nl] === "\r" && buf[nl + 1] === "\n" ? 2 : 1;
      if (buf[nl] === "\r" && nl + 1 === buf.length && !final) break; // wait: maybe a \r\n split across chunks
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

const NUMERIC = /^\d+$/;
/** Ids are decimal strings (contract); a non-numeric id is never treated as a duplicate. */
const isNewer = (id: string, last: string | null) =>
  last === null || !NUMERIC.test(id) || !NUMERIC.test(last) || (id.length === last.length ? id > last : id.length > last.length);

export function createEvents(core: Core): Events {
  let latest: string | null = null;

  const spec = new Set<string>(SseEventTypes);
  const subscribe = (onEvent: (e: SseEvent) => void, opts: SubscribeOptions = {}) =>
    subscribeAll((e) => {
      if (spec.has(e.type)) onEvent(e as SseEvent);
    }, opts);

  function subscribeAll(onEvent: (e: AnyEvent) => void, opts: SubscribeOptions = {}) {
    let lastId: string | null = null;
    const newer = (id: string) => isNewer(id, lastId);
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
        let wait: number | null = null;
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
          if (res) wait = retryAfterMs(res);
          await res?.body?.cancel().catch(() => undefined);
        }
        setState("retrying");
        const delay = backoffDelay(attempt++, core.random);
        await core.clock.sleep(wait === null ? delay : Math.max(delay, wait));
      }
    };

    const pump = async (body: ReadableStream<Uint8Array>) => {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      const parse = createSseParser();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (stopped) break;
          for (const f of done ? parse(decoder.decode(), true) : parse(decoder.decode(value, { stream: true }))) {
            if (f.id === null || !newer(f.id)) continue;
            let data: unknown;
            try {
              data = JSON.parse(f.data);
            } catch {
              continue;
            }
            const ev = AnyEvent.safeParse({ id: f.id, type: f.event, data });
            if (!ev.success) continue; // unknown or malformed event: skipped, not fatal
            lastId = f.id;
            latest = f.id;
            if (!stopped) onEvent(ev.data);
          }
          if (done) break;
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
    subscribeAll,
    get lastEventId() {
      return latest;
    },
  };
}
