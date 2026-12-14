// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the NT05 event-feed tests. Synthetic data only. See TEST-CONTRACT.md "NT05".
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCore } from "../../src/server";
import { fakeHeadscale, fakeClock, type Env, type Core } from "../identity/helpers";

export { addUser, pairDevice, fakeHeadscale } from "../identity/helpers";
export type { Env };

const cores: Core[] = [];
const readers: Array<() => void> = [];
export async function closeAll() {
  while (readers.length) readers.pop()!();
  while (cores.length) await cores.pop()!.close();
}

/** Like identity startEnv, but listening for real and with the NT05 options. */
export async function startEvEnv(o: { sseHeartbeatMs?: number; eventRetention?: { maxEvents?: number } } = {}): Promise<Env & { url: string }> {
  const dataDir = mkdtempSync(join(tmpdir(), "nt05-"));
  const hs = fakeHeadscale();
  const clock = fakeClock();
  const core = createCore({
    dataDir, host: "127.0.0.1", port: 0, testHook: true, bootstrapAdmin: true,
    adapters: { headscale: hs }, clock, ...o,
  } as any);
  cores.push(core);
  const { url } = await core.listen();
  const call: Env["call"] = async (method, path, opts = {}) => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const res = await core.app.inject({
      method: method as any, url: path.startsWith("/__") ? path : "/api/v1" + path, headers,
      payload: opts.body === undefined ? undefined : (opts.body as any), remoteAddress: opts.ip ?? "10.0.0.7",
    });
    let body: any; try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* */ }
    return { status: res.statusCode, body, text: res.body };
  };
  const r = await call("GET", "/__netting/bootstrap");
  return { core, dataDir, hs, clock, adminToken: r.body.token, adminUserId: r.body.userId, call, url };
}

export interface Frame { id?: string; event?: string; data?: any; comment?: string; raw: string }
export interface Stream {
  status: number; contentType: string | null; frames: Frame[];
  /** Resolves with the first not-yet-consumed frame matching `pred` (comments excluded unless asked), or rejects on timeout. */
  next(pred?: (f: Frame) => boolean, timeoutMs?: number): Promise<Frame>;
  /** Wait until the server closes the stream (or timeout -> false). */
  closed(timeoutMs?: number): Promise<boolean>;
  close(): void;
}

/** Open the SSE stream with a real fetch and parse frames incrementally. */
export async function openStream(url: string, token: string | null, topics: string, lastEventId?: string): Promise<Stream> {
  const ac = new AbortController();
  const headers: Record<string, string> = { accept: "text/event-stream" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (lastEventId !== undefined) headers["last-event-id"] = lastEventId;
  const res = await fetch(`${url}/api/v1/events?topics=${topics}`, { headers, signal: ac.signal });
  const s: Stream = {
    status: res.status, contentType: res.headers.get("content-type"), frames: [],
    next: async () => { throw new Error("no body"); }, closed: async () => true, close: () => ac.abort(),
  };
  readers.push(() => ac.abort());
  if (!res.body || res.status !== 200) { await res.body?.cancel().catch(() => {}); return s; }
  let consumed = 0, done = false;
  const waiters: Array<() => void> = [];
  const wake = () => waiters.splice(0).forEach((w) => w());
  (async () => {
    const dec = new TextDecoder(); let buf = "";
    const reader = res.body!.getReader();
    try {
      for (;;) {
        const { value, done: d } = await reader.read();
        if (d) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
          const raw = buf.slice(0, i); buf = buf.slice(i).replace(/^\r?\n\r?\n/, "");
          const f: Frame = { raw };
          for (const line of raw.split(/\r?\n/)) {
            if (line.startsWith(":")) f.comment = line.slice(1).trim();
            else if (line.startsWith("id:")) f.id = line.slice(3).trim();
            else if (line.startsWith("event:")) f.event = line.slice(6).trim();
            else if (line.startsWith("data:")) { const t = line.slice(5).trim(); try { f.data = JSON.parse(t); } catch { f.data = t; } }
          }
          s.frames.push(f); wake();
        }
      }
    } catch { /* aborted */ } finally { done = true; wake(); }
  })();
  const wait = (ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); waiters.push(() => { clearTimeout(t); r(); }); });
  s.next = async (pred = (f) => !f.comment || !!f.id, timeoutMs = 1000) => {
    const end = Date.now() + timeoutMs;
    for (;;) {
      while (consumed < s.frames.length) { const f = s.frames[consumed++]; if (pred(f)) return f; }
      if (done || Date.now() >= end) throw new Error(`no matching frame within ${timeoutMs} ms (got ${s.frames.length} frames)`);
      await wait(end - Date.now());
    }
  };
  s.closed = async (timeoutMs = 3000) => {
    const end = Date.now() + timeoutMs;
    while (!done && Date.now() < end) await wait(end - Date.now());
    return done;
  };
  return s;
}

/** Collect data frames (events, not comments) seen on the stream for `ms`. */
export async function drain(s: Stream, ms: number): Promise<Frame[]> {
  const out: Frame[] = [];
  const end = Date.now() + ms;
  for (;;) { try { out.push(await s.next((f) => !!f.id, Math.max(1, end - Date.now()))); } catch { return out; } }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
