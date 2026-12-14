// SPDX-License-Identifier: Apache-2.0
// Server-sent events over fetch (EventSource cannot send Authorization, and the token never goes in a URL).
// GET /api/v1/events?topics=a,b; resumes with a Last-Event-ID header; drops ids it already delivered; reconnects
// with backoffDelay (attempt reset once a stream opened). 401 (fires `revoked`) and 403 close the stream for good;
// network errors, 5xx and 429 reconnect; any other 4xx closes it. Each subscription keeps its own last id.
import { FeedEvent } from "@netting/api";
import { backoffDelay, sleep } from "./backoff";
import type { Core } from "./client";

export type StreamState = "connecting" | "open" | "retrying" | "closed";
export type SubscribeOptions = { topics?: string[]; onState?(s: StreamState): void };
export type Events = { subscribe(onEvent: (e: FeedEvent) => void, opts?: SubscribeOptions): () => void };

type Frame = { id: string | null; event: string; data: string };

/** Incremental `text/event-stream` parser: feed text, get complete (blank-line terminated) frames. */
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
      if (buf[nl] === "\r" && nl + 1 === buf.length && !final) break; // a \r\n may be split across chunks
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + (buf[nl] === "\r" && buf[nl + 1] === "\n" ? 2 : 1));
      if (line === "") {
        if (hasData) out.push(cur);
        cur = { id: cur.id, event: "message", data: "" };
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
/** (A) Ids are decimal strings; a non-numeric id is only a duplicate when it equals the last one. */
const isNewer = (id: string, last: string | null) =>
  last === null ||
  (NUMERIC.test(id) && NUMERIC.test(last) ? (id.length === last.length ? id > last : id.length > last.length) : id !== last);

export function createEvents(core: Core): Events {
  function subscribe(onEvent: (e: FeedEvent) => void, opts: SubscribeOptions = {}) {
    let lastId: string | null = null;
    const ctl = new AbortController();
    let stopped = false;
    let state: StreamState | null = null;
    const setState = (s: StreamState) => {
      if (state === "closed" || state === s) return;
      state = s;
      try {
        opts.onState?.(s);
      } catch {
        // ignore listener errors
      }
    };
    const query = opts.topics?.length ? `?topics=${opts.topics.map(encodeURIComponent).join(",")}` : "";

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
          .fetch(core.apiUrl("/events" + query), { method: "GET", headers, signal: ctl.signal })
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
        } else if (res && !res.ok && res.status < 500 && res.status !== 429) {
          await res.body?.cancel().catch(() => undefined);
          setState("closed");
          return;
        } else {
          await res?.body?.cancel().catch(() => undefined);
        }
        setState("retrying");
        await sleep(backoffDelay(attempt++, core.random), ctl.signal);
      }
    };

    const deliver = (f: Frame) => {
      if (f.id === null || !isNewer(f.id, lastId)) return;
      let data: unknown;
      try {
        data = JSON.parse(f.data);
      } catch {
        return;
      }
      const ev = FeedEvent.safeParse(data);
      if (!ev.success) return; // malformed frame: skipped, not fatal
      lastId = f.id;
      if (!stopped) onEvent(ev.data);
    };

    const pump = async (body: ReadableStream<Uint8Array>) => {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      const parse = createSseParser();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (stopped) break;
          for (const f of done ? parse(decoder.decode(), true) : parse(decoder.decode(value, { stream: true }))) deliver(f);
          if (done) break;
        }
      } catch {
        // dropped stream: the loop reconnects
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

  return { subscribe };
}
