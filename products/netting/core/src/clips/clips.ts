// SPDX-License-Identifier: AGPL-3.0-only
// Clips (SPEC 2.4, 3.2 Clips, 4 Clip/PinnedClip; TEST-CONTRACT NT07): pins (clean only) stored on core,
// the relayed clips.list (metadata only) and Pull (content once, never persisted), and text pins.
// (A) Pinned content lives in SQLite (`pins.body`); a pulled clip's content is never written anywhere.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { HttpError, type Clock } from "../identity";
import type { PublishInput } from "../events";
import type { RelayResult } from "../devices/registry";
import { filterClip, type ClipType } from "./filter";

const CLIP_TYPES = ["text", "markdown", "image", "file", "snip"] as const;
const TEXT_TYPES: ReadonlySet<string> = new Set(["text", "markdown"]);
/** (A) Text pin size limit (not in the contract). */
const MAX_TEXT_BYTES = 1024 * 1024;

export function migrateClips(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pins (
      id TEXT PRIMARY KEY, clip_id TEXT NOT NULL, user_id TEXT NOT NULL, type TEXT NOT NULL,
      source_device TEXT NOT NULL, source_app TEXT NOT NULL, captured_at TEXT NOT NULL,
      pinned_by TEXT NOT NULL, pinned_at TEXT NOT NULL, label TEXT, body BLOB NOT NULL);
    CREATE INDEX IF NOT EXISTS pins_user ON pins (user_id, pinned_at);
  `);
}

interface PinRow {
  id: string; clip_id: string; user_id: string; type: string; source_device: string; source_app: string;
  captured_at: string; pinned_by: string; pinned_at: string; label: string | null; body: Uint8Array;
}

const unauthorized = () => new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
const forbidden = () => new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
const badRequest = (m: string) => new HttpError(400, "bad_request", m);
const notClean = () => new HttpError(403, "not_clean", "The clip is not clean (masked or blocked); its content is not available");
const pinNotFound = () => new HttpError(404, "not_found", "Pin not found");
const nodeNotFound = () => new HttpError(404, "not_found", "Node not found");
const clipNotFound = () => new HttpError(404, "not_found", "Clip not found on that node");
const agentError = (r: RelayResult) => new HttpError(502, "agent_error", (!r.ok && r.error?.message) || "The Agent could not do that");

const pinBody = z.object({ clipId: z.string().min(1).max(200), deviceId: z.string().min(1).max(200), label: z.string().max(200).optional() });
const textBody = z.object({ text: z.string().min(1) });
const listQuery = z.object({
  since: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  type: z.enum(CLIP_TYPES).optional(),
});

export interface ClipsDeps {
  db: () => DatabaseSync;
  clock: Clock;
  publish(e: PublishInput): unknown;
  relay(deviceId: string, name: string, args: unknown): Promise<RelayResult>;
}

type AgentClip = Record<string, unknown> & { filter?: { status?: unknown; reason?: unknown; rule?: unknown } };

export function createClips(deps: ClipsDeps) {
  const iso = () => new Date(deps.clock.now()).toISOString();

  function need(req: FastifyRequest) {
    const a = req.auth;
    if (!a) throw unauthorized();
    if (!a.scopes.includes("clips")) throw forbidden();
    return a;
  }
  type Auth = ReturnType<typeof need>;

  /** (A) own devices only (TEST-CONTRACT NT07): another user's or an unknown device is 404. */
  function ownDevice(a: Auth, id: string) {
    const d = deps.db().prepare("SELECT id FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL").get(id, a.user.id);
    if (!d) throw nodeNotFound();
  }

  const isClean = (c: AgentClip) => typeof c.filter === "object" && c.filter !== null && c.filter.status === "clean";
  const filterOf = (c: AgentClip) => {
    const f = c.filter;
    if (!f || typeof f !== "object" || !["clean", "masked", "blocked"].includes(f.status as string)) return undefined;
    return {
      status: f.status as string,
      ...(typeof f.reason === "string" ? { reason: f.reason } : {}),
      ...(typeof f.rule === "string" ? { rule: f.rule } : {}),
    };
  };
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

  /** Clip metadata only, from a whitelist: content, contentBase64 and blobRef never pass; no preview unless clean. */
  function metadata(c: AgentClip, deviceId: string) {
    const filter = filterOf(c);
    const clean = filter?.status === "clean";
    const out: Record<string, unknown> = {
      id: str(c.id), deviceId, sourceApp: str(c.sourceApp), capturedAt: str(c.capturedAt), type: str(c.type),
      preview: clean ? (str(c.preview) ?? "") : "", size: num(c.size), sha256: str(c.sha256),
    };
    if (filter) out.filter = filter;
    for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
    return out;
  }

  /** One clips.pull; maps agent not-found to 404 and any other refusal to 502. Never stores anything. */
  async function pullFrom(deviceId: string, clipId: string): Promise<AgentClip> {
    const r = await deps.relay(deviceId, "clips.pull", { clipId });
    if (!r.ok) throw r.error?.code === "not-found" ? clipNotFound() : agentError(r);
    if (typeof r.data !== "object" || r.data === null || Array.isArray(r.data)) throw agentError(r);
    return r.data as AgentClip;
  }

  /** Content of a clean clip as bytes, re-checked by core's filter for text (A, defence in depth). */
  function cleanBytes(c: AgentClip): { type: string; bytes: Buffer } {
    if (!isClean(c)) throw notClean();
    const type = str(c.type) ?? "text";
    if (TEXT_TYPES.has(type)) {
      const text = str(c.content);
      if (text === undefined) throw new HttpError(502, "agent_error", "The Agent sent no content for that clip");
      if (filterClip({ type: type as ClipType, text, sourceApp: str(c.sourceApp) ?? "other" }).status !== "clean") throw notClean();
      return { type, bytes: Buffer.from(text, "utf8") };
    }
    const b64 = str(c.contentBase64);
    if (b64 === undefined) throw new HttpError(502, "agent_error", "The Agent sent no content for that clip");
    return { type, bytes: Buffer.from(b64, "base64") };
  }

  function pinJson(p: PinRow) {
    const out: Record<string, unknown> = {
      id: p.id, clipId: p.clip_id, userId: p.user_id, type: p.type, sourceDevice: p.source_device,
      sourceApp: p.source_app, capturedAt: p.captured_at, pinnedBy: p.pinned_by, pinnedAt: p.pinned_at,
    };
    if (p.label !== null) out.label = p.label;
    if (TEXT_TYPES.has(p.type)) out.content = Buffer.from(p.body).toString("utf8");
    else out.blobRef = `pin:${p.id}`;
    return out;
  }

  function store(row: Omit<PinRow, "id" | "pinned_at">): PinRow {
    const p: PinRow = { ...row, id: randomUUID(), pinned_at: iso() };
    deps.db().prepare(`INSERT INTO pins (id, clip_id, user_id, type, source_device, source_app, captured_at, pinned_by, pinned_at, label, body)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(p.id, p.clip_id, p.user_id, p.type, p.source_device, p.source_app,
      p.captured_at, p.pinned_by, p.pinned_at, p.label, p.body);
    publish("clip.pinned", p);
    return p;
  }

  function publish(type: "clip.pinned" | "clip.unpinned", p: PinRow) {
    deps.publish({ topic: "clips", type, userId: p.user_id, subject: { kind: "clip", id: p.id }, payload: { id: p.id, clipId: p.clip_id } });
  }

  const getPin = (a: Auth, id: string) => {
    const p = deps.db().prepare("SELECT * FROM pins WHERE id = ? AND user_id = ?").get(id, a.user.id) as PinRow | undefined;
    if (!p) throw pinNotFound();
    return p;
  };

  function register(app: FastifyInstance) {
    app.post("/api/v1/pins", async (req, reply: FastifyReply) => {
      const a = need(req);
      const b = pinBody.safeParse(req.body);
      if (!b.success) throw badRequest("clipId and deviceId are required");
      ownDevice(a, b.data.deviceId);
      const c = await pullFrom(b.data.deviceId, b.data.clipId);
      const { type, bytes } = cleanBytes(c);
      const p = store({
        clip_id: b.data.clipId, user_id: a.user.id, type, source_device: b.data.deviceId,
        source_app: str(c.sourceApp) ?? "other", captured_at: str(c.capturedAt) ?? iso(),
        pinned_by: a.device.id, label: b.data.label ?? null, body: bytes,
      });
      return reply.code(201).send(pinJson(p));
    });

    app.post("/api/v1/pins/text", async (req, reply: FastifyReply) => {
      const a = need(req);
      const b = textBody.safeParse(req.body);
      if (!b.success) throw badRequest("text is required");
      const text = b.data.text;
      if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) throw badRequest("text is too large");
      if (filterClip({ type: "text", text, sourceApp: "other" }).status !== "clean") throw notClean();
      const now = iso();
      const p = store({
        clip_id: randomUUID(), user_id: a.user.id, type: "text", source_device: a.device.id, source_app: "other",
        captured_at: now, pinned_by: a.device.id, label: null, body: Buffer.from(text, "utf8"),
      });
      return reply.code(201).send(pinJson(p));
    });

    app.get("/api/v1/pins", async (req) => {
      const a = need(req);
      const rows = deps.db().prepare("SELECT * FROM pins WHERE user_id = ? ORDER BY pinned_at DESC, id").all(a.user.id) as unknown as PinRow[];
      return { items: rows.map(pinJson), nextCursor: null };
    });

    app.get<{ Params: { id: string } }>("/api/v1/pins/:id/blob", async (req, reply: FastifyReply) => {
      const p = getPin(need(req), req.params.id);
      const mime = TEXT_TYPES.has(p.type) ? "text/plain; charset=utf-8" : "application/octet-stream";
      // NR6-1: a download, never rendered inline.
      return reply.type(mime).header("x-content-type-options", "nosniff").header("content-disposition", "attachment").send(Buffer.from(p.body));
    });

    app.delete<{ Params: { id: string } }>("/api/v1/pins/:id", async (req, reply: FastifyReply) => {
      const p = getPin(need(req), req.params.id);
      deps.db().prepare("DELETE FROM pins WHERE id = ?").run(p.id);
      publish("clip.unpinned", p);
      return reply.code(204).send();
    });

    app.get<{ Params: { id: string }; Querystring: Record<string, unknown> }>("/api/v1/nodes/:id/clips", async (req) => {
      const a = need(req);
      const q = listQuery.safeParse(req.query ?? {});
      if (!q.success) throw badRequest("Invalid since, limit or type");
      ownDevice(a, req.params.id);
      const args: Record<string, unknown> = {};
      if (q.data.since !== undefined) args.since = q.data.since;
      if (q.data.limit !== undefined) args.limit = q.data.limit;
      if (q.data.type !== undefined) args.type = q.data.type;
      const r = await deps.relay(req.params.id, "clips.list", args);
      const data = r.ok ? (r.data as { items?: unknown; nextCursor?: unknown } | null) : null;
      if (!data || typeof data !== "object" || !Array.isArray(data.items)) throw agentError(r);
      const items = data.items.filter((x): x is AgentClip => typeof x === "object" && x !== null).map((x) => metadata(x, req.params.id));
      return { items, nextCursor: typeof data.nextCursor === "string" ? data.nextCursor : null };
    });

    app.post<{ Params: { id: string; clipId: string } }>("/api/v1/nodes/:id/clips/:clipId/pull", async (req) => {
      const a = need(req);
      ownDevice(a, req.params.id);
      const c = await pullFrom(req.params.id, req.params.clipId);
      const { type, bytes } = cleanBytes(c);
      const out = metadata(c, req.params.id);
      if (TEXT_TYPES.has(type)) out.content = bytes.toString("utf8");
      else out.contentBase64 = bytes.toString("base64");
      return out;
    });
  }

  return { register };
}
