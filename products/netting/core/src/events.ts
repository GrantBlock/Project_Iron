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

export interface FeedEvent {
  id: string; topic: Topic; type: string; at: string; userId: string;
  subject: { kind: string; id: string }; payload: unknown;
}
/** `topic` is checked against TOPICS at runtime (callers may pass a plain string). */
export type PublishInput = Omit<FeedEvent, "id" | "at" | "topic"> & { topic: string };

interface Sub {
  userId: string; deviceId: string; topics: Set<string>; lastSent: bigint;
  res: ServerResponse; timer: NodeJS.Timeout; closed: boolean;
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
    clearInterval(s.timer);
    subs.delete(s);
    s.release?.();
    s.res.end();
  }

  function send(s: Sub, e: FeedEvent) {
    const id = BigInt(e.id);
    if (s.closed || id <= s.lastSent) return; // never a duplicate
    s.lastSent = id;
    s.res.write(frame(e));
  }

  /** Store the event (synchronously) and push it to matching live streams. */
  function publish(input: PublishInput): FeedEvent {
    if (!(TOPICS as readonly string[]).includes(input.topic)) throw new Error(`unknown topic: ${input.topic}`);
    const db = deps.db();
    const at = new Date(deps.clock.now()).toISOString();
    const body = { topic: input.topic, type: input.type, at, userId: input.userId, subject: input.subject, payload: input.payload ?? null };
    // AUTOINCREMENT never reuses an id, even after retention deletes rows or a restart.
    const r = db.prepare("INSERT INTO events (topic, user_id, body) VALUES (?, ?, ?)").run(body.topic, body.userId, JSON.stringify(body));
    const id = String(r.lastInsertRowid);
    db.prepare("DELETE FROM events WHERE id <= ?").run(BigInt(id) - BigInt(maxEvents));
    const ev = { id, ...body } as FeedEvent;
    for (const s of subs) if (s.userId === ev.userId && s.topics.has(ev.topic)) send(s, ev);
    return ev;
  }

  function backlog(userId: string, topics: Set<string>, after: bigint): FeedEvent[] {
    const rows = deps.db().prepare("SELECT id, body FROM events WHERE id > ? AND user_id = ? ORDER BY id")
      .all(after, userId) as Array<{ id: number | bigint; body: string }>;
    const out: FeedEvent[] = [];
    for (const r of rows) {
      const b = JSON.parse(r.body);
      if (topics.has(b.topic)) out.push({ id: String(r.id), ...b });
    }
    return out;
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
      if (lei !== undefined) {
        const v = Array.isArray(lei) ? lei[0] : lei;
        if (!/^\d{1,19}$/.test(v.trim())) throw badRequest("Malformed Last-Event-ID");
        after = BigInt(v.trim());
      }
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      res.flushHeaders();
      const s: Sub = {
        userId: auth.user.id, deviceId: auth.device.id, topics, lastSent: 0n, res, closed: false,
        timer: setInterval(() => { if (!s.closed) res.write(": ping\n\n"); }, heartbeatMs),
      };
      // Back-fill and subscribe in one synchronous step: publish() cannot interleave, so no gap
      // and no duplicate. Without Last-Event-ID the stream starts live from the newest id.
      if (after !== undefined) {
        for (const e of backlog(s.userId, topics, after)) send(s, e);
        if (s.lastSent < after) s.lastSent = after;
      } else {
        const row = deps.db().prepare("SELECT seq FROM sqlite_sequence WHERE name = 'events'").get() as { seq: number | bigint } | undefined;
        s.lastSent = row ? BigInt(row.seq) : 0n;
      }
      subs.add(s);
      const watch = req.query.watch;
      if (typeof watch === "string" && watch.length > 0 && watch.length <= 200 && deps.onWatch) {
        s.release = deps.onWatch(watch, { userId: s.userId, deviceId: s.deviceId });
      }
      res.on("close", () => end(s));
    });
  }

  /** Close every open stream of a device (NT03 revoke). */
  function closeDevice(deviceId: string) {
    for (const s of [...subs]) if (s.deviceId === deviceId) end(s);
  }
  function closeAll() {
    for (const s of [...subs]) end(s);
  }

  return { publish, register, closeDevice, closeAll };
}

export type Events = ReturnType<typeof createEvents>;
