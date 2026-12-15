// SPDX-License-Identifier: AGPL-3.0-only
// Event feed (SPEC 3.1 Push, 3.2 Events, 4 FeedEvent; TEST-CONTRACT NT05): one SSE stream per
// client with topics, a SQLite backlog (count-based retention (A)) and Last-Event-ID resume.
import type { FastifyInstance, FastifyReply } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import type { ServerResponse } from "node:http";
import { HttpError, type Clock } from "./identity";

export const TOPICS = ["devices", "files", "clips", "sessions", "ports", "runs", "speech", "remote", "core"] as const;
export type Topic = (typeof TOPICS)[number];
export const DEFAULT_HEARTBEAT_MS = 15_000;
export const MAX_HEARTBEAT_MS = 25_000;
export const DEFAULT_MAX_EVENTS = 1000;
/** SQLite INTEGER is int64: Last-Event-ID must be in 0..2^63-1 (NT05 r2, B1). */
export const MAX_EVENT_ID = 9223372036854775807n;
/** Drop a stream whose unsent buffer exceeds this (slow client, N3) (A). */
export const MAX_BUFFERED_BYTES = 1 << 20;

export interface FeedEvent {
  id: string; topic: Topic; type: string; at: string; userId: string;
  subject: { kind: string; id: string }; payload: unknown;
}
/** `topic` is checked against TOPICS at runtime (callers may pass a plain string). */
export type PublishInput = Omit<FeedEvent, "id" | "at" | "topic"> & { topic: string;
  /** NT08 r2 (A): push to open streams only; the id is reserved but nothing stays in the backlog. */
  live?: boolean };

interface Sub {
  userId: string; deviceId: string; topics: Set<string>; lastSent: bigint;
  res: ServerResponse; timer?: NodeJS.Timeout; closed: boolean;
  /** NT04: releases this stream's `?watch=<nodeId>` registration. */
  release?: () => void;
}

export interface EventsDeps {
  db: () => DatabaseSync;
  clock: Clock;
  heartbeatMs?: number;
  maxEvents?: number;
  /** NT04 (A): a stream with `?watch=<nodeId>` registers as a watcher; returns its release. */
  onWatch?: (nodeId: string, who: { userId: string; deviceId: string }) => (() => void) | undefined;
}

const badRequest = (message: string) => new HttpError(400, "bad_request", message);
const frame = (e: FeedEvent) => `id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`;

export function createEvents(deps: EventsDeps) {
  const heartbeatMs = Math.min(Math.max(deps.heartbeatMs ?? DEFAULT_HEARTBEAT_MS, 10), MAX_HEARTBEAT_MS);
  const maxEvents = Math.max(1, deps.maxEvents ?? DEFAULT_MAX_EVENTS);
  const subs = new Set<Sub>();

  function end(s: Sub) {
    if (s.closed) return;
    s.closed = true;
    if (s.timer) clearInterval(s.timer);
    subs.delete(s);
    s.release?.();
    try { s.res.end(); } catch { /* socket already gone */ }
  }

  function write(s: Sub, chunk: string) {
    if (s.closed) return;
    s.res.write(chunk);
    if (s.res.writableLength > MAX_BUFFERED_BYTES) end(s);
  }

  function maxId(): bigint {
    const row = deps.db().prepare("SELECT seq FROM sqlite_sequence WHERE name = 'events'").get() as { seq: number | bigint } | undefined;
    return row ? BigInt(row.seq) : 0n;
  }

  function send(s: Sub, e: FeedEvent) {
    const id = BigInt(e.id);
    if (s.closed || id <= s.lastSent) return; // never a duplicate
    s.lastSent = id;
    write(s, frame(e));
  }

  /** Store the event (synchronously) and push it to matching live streams. */
  function publish(input: PublishInput): FeedEvent {
    if (!(TOPICS as readonly string[]).includes(input.topic)) throw new Error(`unknown topic: ${input.topic}`);
    const db = deps.db();
    const at = new Date(deps.clock.now()).toISOString();
    const body = { topic: input.topic, type: input.type, at, userId: input.userId, subject: input.subject, payload: input.payload ?? null };
    // AUTOINCREMENT never reuses an id, even after retention deletes rows or a restart.
    let id: string;
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = db.prepare("INSERT INTO events (topic, user_id, body) VALUES (?, ?, ?)").run(body.topic, body.userId, JSON.stringify(body));
      id = String(r.lastInsertRowid);
      if (input.live === true) db.prepare("DELETE FROM events WHERE id = ?").run(r.lastInsertRowid);
      db.prepare("DELETE FROM events WHERE id <= ?").run(BigInt(id) - BigInt(maxEvents));
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    const ev = { id, ...body } as FeedEvent;
    for (const s of subs) if (s.userId === ev.userId && s.topics.has(ev.topic)) send(s, ev);
    return ev;
  }

  function backlog(userId: string, topics: Set<string>, after: bigint): FeedEvent[] {
    const list = [...topics];
    const rows = deps.db()
      .prepare(`SELECT id, body FROM events WHERE id > ? AND user_id = ? AND topic IN (${list.map(() => "?").join(", ")}) ORDER BY id`)
      .all(after, userId, ...list) as Array<{ id: number | bigint; body: string }>;
    return rows.map((r) => ({ id: String(r.id), ...JSON.parse(r.body) }));
  }

  function parseTopics(raw: unknown): Set<string> {
    if (typeof raw !== "string" || raw.trim() === "") throw badRequest("topics is required");
    const list = raw.split(",").map((t) => t.trim());
    for (const t of list) if (!(TOPICS as readonly string[]).includes(t)) throw badRequest("Unknown topic");
    return new Set(list);
  }

  function register(app: FastifyInstance) {
    app.get<{ Querystring: { topics?: string; watch?: string } }>("/api/v1/events", async (req, reply: FastifyReply) => {
      const auth = req.auth;
      if (!auth) throw new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
      const topics = parseTopics(req.query.topics);
      const lei = req.headers["last-event-id"];
      let after: bigint | undefined;
      const raw = (Array.isArray(lei) ? lei[0] : lei)?.trim();
      // An empty header is ignored (N2). Everything is validated before hijack (B1).
      if (raw) {
        if (!/^\d{1,19}$/.test(raw)) throw badRequest("Malformed Last-Event-ID");
        after = BigInt(raw);
        if (after > MAX_EVENT_ID) throw badRequest("Last-Event-ID out of range");
      }
      reply.hijack();
      const res = reply.raw;
      const s: Sub = { userId: auth.user.id, deviceId: auth.device.id, topics, lastSent: 0n, res, closed: false };
      // Listeners first, so any failure below still ends the stream and clears the timer.
      res.on("close", () => end(s));
      res.on("error", () => end(s));
      try {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        });
        res.flushHeaders();
        // Back-fill and subscribe in one synchronous step: publish() cannot interleave, so no gap
        // and no duplicate. Without Last-Event-ID, or one above the newest id (N1, A), the
        // stream starts live from the newest id.
        const newest = maxId();
        if (after !== undefined && after < newest) {
          for (const e of backlog(s.userId, topics, after)) send(s, e);
          if (s.lastSent < after) s.lastSent = after;
        } else {
          s.lastSent = newest;
        }
        if (s.closed) return;
        subs.add(s);
        const watch = req.query.watch;
        if (typeof watch === "string" && watch.length > 0 && watch.length <= 200 && deps.onWatch) {
          s.release = deps.onWatch(watch, { userId: s.userId, deviceId: s.deviceId });
        }
        s.timer = setInterval(() => write(s, ": ping\n\n"), heartbeatMs);
      } catch (err) {
        req.log.error({ err }, "event stream setup failed");
        end(s);
      }
    });
  }

  /** Close every open stream of a device (NT03 revoke). */
  function closeDevice(deviceId: string) {
    for (const s of [...subs]) if (s.deviceId === deviceId) end(s);
  }
  function closeAll() {
    for (const s of [...subs]) end(s);
  }

  /** Number of currently open SSE streams (NT05 r2). */
  const openStreams = () => subs.size;

  return { publish, register, closeDevice, closeAll, openStreams };
}

export type Events = ReturnType<typeof createEvents>;
