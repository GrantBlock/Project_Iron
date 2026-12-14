// SPDX-License-Identifier: AGPL-3.0-only
// Shared store (SPEC 2.5, 3.1-3.2 Files, 4; TEST-CONTRACT NT06; HANDOFF NA6, NA15).
// Bytes live under <dataDir>/shared/<userId>/.netting/ (objects per item and version, upload parts);
// metadata in SQLite. Every write is temp file + rename. Every query is scoped by the caller's user id,
// so another user's item is 404, admin included (A).
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync, copyFileSync, createReadStream, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync,
  unlinkSync, writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { HttpError, type Clock, type Scope } from "../identity";
import type { PublishInput } from "../events";
import type { DiskAdapter } from "../adapters/disk";
import { migrateFiles } from "./db";
import { ancestors, checkPath, mimeOf, nameOf, parentOf } from "./paths";
import {
  SourceApp, UPLOAD_PART_SIZE,
  type Item, type ItemVersion, type TrashEntry, type Upload,
} from "../../../../../packages/netting-api/src/index";

export const PART_SIZE = UPLOAD_PART_SIZE;
export const MAX_VERSIONS = 10;
export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;
export const DEFAULT_QUOTA_BYTES = 50 * 1024 ** 3; // (A) 50 GiB per user
const MAINTENANCE_MS = 60 * 60_000; // (A) hourly Trash purge
export const UPLOAD_TTL_MS = 24 * 60 * 60_000; // (A) open uploads expire after 24 h
export const MAX_OPEN_UPLOADS = 20; // (A) per user
/** (A) Types a browser may show inline; everything else is a download. */
export const INLINE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/plain"]);
const EMPTY_SHA = createHash("sha256").update("").digest("hex");
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

export class FilesError extends HttpError {
  constructor(status: number, code: string, message: string,
    public extra: Record<string, unknown> = {}, public headers: Record<string, string> = {}) {
    super(status, code, message);
  }
}
const notFound = (what = "Item") => new FilesError(404, "not_found", `${what} not found`);
const badRequest = (message = "Invalid request", code = "bad_request") => new FilesError(400, code, message);
const badPath = () => badRequest("Path must be relative, '/'-separated, without '..', empty segments, backslashes, drive letters or NUL", "bad_path");
const conflict = (message = "Something already exists at that path") => new FilesError(409, "conflict", message);

interface ItemRow {
  id: string; user_id: string; path: string; parent: string; name: string; kind: "file" | "folder"; mime: string;
  size: number; sha256: string; source_device: string; source_app: string; created_at: string; modified_at: string;
  version: number; format: "jolt" | "plain"; trash_id: string | null;
}
interface VersionRow { item_id: string; version: number; sha256: string; size: number; saved_at: string; saved_by: string; reason: "update" | "merge" }
interface TrashRow { id: string; user_id: string; item_id: string; path: string; trashed_at: string; trashed_by: string; reason: "delete" | "overwrite"; expires_ms: number }
interface UploadRow { id: string; user_id: string; target_path: string; size: number; sha256: string; state: "open" | "complete" | "failed"; parts: string; item_id: string | null }

const toItem = (r: ItemRow): Item => ({
  id: r.id, userId: r.user_id, scope: "shared", name: r.name, kind: r.kind, mime: r.mime, size: r.size, sha256: r.sha256,
  path: r.path, sourceDevice: r.source_device, sourceApp: r.source_app as Item["sourceApp"], createdAt: r.created_at,
  modifiedAt: r.modified_at, version: r.version, format: r.format, trashed: r.trash_id !== null, tags: [],
});
const toVersion = (r: VersionRow): ItemVersion => ({
  itemId: r.item_id, version: r.version, sha256: r.sha256, size: r.size, savedAt: r.saved_at, savedBy: r.saved_by, reason: r.reason,
});
const toTrash = (r: TrashRow): TrashEntry => ({
  id: r.id, itemId: r.item_id, path: r.path, trashedAt: r.trashed_at, trashedBy: r.trashed_by, reason: r.reason,
  expiresAt: new Date(r.expires_ms).toISOString(),
});
const partCount = (size: number) => Math.max(1, Math.ceil(size / PART_SIZE));
const toUpload = (r: UploadRow): Upload => ({
  id: r.id, userId: r.user_id, targetPath: r.target_path, size: r.size, sha256: r.sha256, partSize: PART_SIZE,
  partsDone: (JSON.parse(r.parts) as number[]).length, state: r.state,
});

const SHA = z.string().regex(/^[0-9a-f]{64}$/);
const createBody = z.object({
  path: z.string(), kind: z.enum(["file", "folder"]), body: z.string().optional(),
  sourceApp: z.enum(SourceApp.options as [string, ...string[]]).optional(), uploadId: z.string().optional(),
});
const pathBody = z.object({ path: z.string() });
const exportBody = z.object({ target: z.string().min(1), purpose: z.string().min(1) });
const uploadBody = z.object({ targetPath: z.string(), size: z.number().int().min(0), sha256: SHA });
const completeBody = z.object({ sha256: SHA });
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw badRequest("Invalid request body");
  return r.data;
}

export interface FilesDeps {
  db: () => DatabaseSync;
  clock: Clock;
  dataDir: string;
  disk: DiskAdapter;
  quotaBytes?: number;
  publish: (e: PublishInput) => unknown;
}

interface Caller { userId: string; deviceId: string }

export function createFiles(deps: FilesDeps) {
  const limit = deps.quotaBytes ?? DEFAULT_QUOTA_BYTES;
  const iso = (ms = deps.clock.now()) => new Date(ms).toISOString();
  const sharedDir = join(deps.dataDir, "shared");
  let timer: NodeJS.Timeout | undefined;
  let rootMade = false;

  // --- bytes on disk ---------------------------------------------------------------------------
  function userRoot(userId: string) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(userId)) throw new Error("unsafe user id");
    return join(sharedDir, userId);
  }
  const objDir = (u: string, itemId: string) => join(userRoot(u), ".netting", "objects", itemId);
  const blobPath = (u: string, itemId: string, v: number) => join(objDir(u, itemId), `v${v}`);
  const upDir = (u: string, id: string) => join(userRoot(u), ".netting", "uploads", id);
  /** fsync the file (and best effort its folder) so a power loss never leaves a short blob under the final name. */
  function syncFile(file: string) {
    const fd = openSync(file, "r+");
    try { fsyncSync(fd); } finally { closeSync(fd); }
  }
  function syncDir(dir: string) {
    try { const fd = openSync(dir, "r"); try { fsyncSync(fd); } finally { closeSync(fd); } } catch { /* not supported everywhere */ }
  }
  function atomicWrite(file: string, data: Buffer) {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${randomUUID()}`;
    const fd = openSync(tmp, "w");
    try { let off = 0; while (off < data.length) off += writeSync(fd, data, off); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, file);
    syncDir(dirname(file));
  }
  function atomicPlace(file: string, src: { copy?: string; move?: string }) {
    mkdirSync(dirname(file), { recursive: true });
    if (src.move) { syncFile(src.move); renameSync(src.move, file); syncDir(dirname(file)); return; }
    const tmp = `${file}.tmp-${randomUUID()}`;
    copyFileSync(src.copy!, tmp);
    syncFile(tmp);
    renameSync(tmp, file);
    syncDir(dirname(file));
  }

  // --- metadata ---------------------------------------------------------------------------------
  const db = () => deps.db();
  const live = (u: string, id: string) =>
    db().prepare("SELECT * FROM items WHERE id = ? AND user_id = ? AND trash_id IS NULL").get(id, u) as ItemRow | undefined;
  const liveAt = (u: string, path: string) =>
    db().prepare("SELECT * FROM items WHERE user_id = ? AND path = ? AND trash_id IS NULL").get(u, path) as ItemRow | undefined;
  function getLive(u: string, id: string) { const r = live(u, id); if (!r) throw notFound(); return r; }
  const used = (u: string) =>
    Number((db().prepare("SELECT COALESCE(SUM(size), 0) AS n FROM items WHERE user_id = ? AND kind = 'file'").get(u) as { n: number }).n);
  /** Declared size of the user's open uploads, reserved against quota (r2 B2). */
  const reserved = (u: string, exceptUpload?: string) =>
    Number((db().prepare("SELECT COALESCE(SUM(size), 0) AS n FROM uploads WHERE user_id = ? AND state = 'open' AND id != ?")
      .get(u, exceptUpload ?? "") as { n: number }).n);
  function checkQuota(u: string, delta: number, exceptUpload?: string) {
    if (delta > 0 && used(u) + reserved(u, exceptUpload) + delta > limit) throw new FilesError(413, "quota_exceeded", "This write would pass your Shared quota");
  }
  /** 409 when the target is taken or one of its parents is a file. Writes nothing. */
  function checkFree(u: string, path: string) {
    if (liveAt(u, path)) throw conflict();
    for (const a of ancestors(path)) if (liveAt(u, a)?.kind === "file") throw conflict("A parent of that path is a file");
  }
  function ensureParents(c: Caller, path: string, sourceApp: string) {
    for (const a of ancestors(path)) if (!liveAt(c.userId, a)) insertRow(c, a, "folder", sourceApp, null);
  }
  function idem(u: string, op: string, key: string | undefined) {
    if (!key) return undefined;
    const r = db().prepare("SELECT result_id FROM idempotency WHERE user_id = ? AND op = ? AND key = ?").get(u, op, key) as { result_id: string } | undefined;
    return r?.result_id;
  }
  function saveIdem(u: string, op: string, key: string | undefined, id: string) {
    if (key) db().prepare("INSERT OR IGNORE INTO idempotency (user_id, op, key, result_id) VALUES (?, ?, ?, ?)").run(u, op, key, id);
  }
  const keyOf = (req: FastifyRequest) => {
    const k = req.headers["idempotency-key"];
    return typeof k === "string" && k.length > 0 && k.length <= 200 ? k : undefined;
  };

  /** New item at version 1. `data` null = folder. */
  function insertRow(c: Caller, path: string, kind: "file" | "folder", sourceApp: string,
    data: Buffer | { copy?: string; move?: string; size: number; sha256: string } | null): ItemRow {
    const id = randomUUID();
    const now = iso();
    let size = 0, hash = EMPTY_SHA;
    if (kind === "file") {
      const file = blobPath(c.userId, id, 1);
      if (Buffer.isBuffer(data)) { atomicWrite(file, data); size = data.length; hash = sha256(data); }
      else if (data) { atomicPlace(file, data); size = data.size; hash = data.sha256; }
      else { atomicWrite(file, Buffer.alloc(0)); }
    }
    const name = nameOf(path);
    db().prepare(`INSERT INTO items (id, user_id, path, parent, name, kind, mime, size, sha256, source_device, source_app,
      created_at, modified_at, version, format, trash_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL)`).run(
      id, c.userId, path, parentOf(path), name, kind, mimeOf(name, kind), size, hash, c.deviceId, sourceApp, now, now,
      kind === "file" && name.toLowerCase().endsWith(".jolt") ? "jolt" : "plain");
    if (kind === "file") {
      db().prepare("INSERT INTO item_versions (item_id, version, sha256, size, saved_at, saved_by, reason) VALUES (?, 1, ?, ?, ?, ?, 'update')")
        .run(id, hash, size, now, c.deviceId);
    }
    return live(c.userId, id)!;
  }

  /** Next version of a file from bytes or another blob; keeps the newest MAX_VERSIONS. */
  function newVersion(c: Caller, row: ItemRow, data: Buffer | { copy: string; size: number; sha256: string }): ItemRow {
    const v = row.version + 1;
    const file = blobPath(row.user_id, row.id, v);
    let size: number, hash: string;
    if (Buffer.isBuffer(data)) { atomicWrite(file, data); size = data.length; hash = sha256(data); }
    else { atomicPlace(file, data); size = data.size; hash = data.sha256; }
    const now = iso();
    db().prepare("UPDATE items SET size = ?, sha256 = ?, version = ?, modified_at = ? WHERE id = ?").run(size, hash, v, now, row.id);
    db().prepare("INSERT INTO item_versions (item_id, version, sha256, size, saved_at, saved_by, reason) VALUES (?, ?, ?, ?, ?, ?, 'update')")
      .run(row.id, v, hash, size, now, c.deviceId);
    const old = db().prepare("SELECT version FROM item_versions WHERE item_id = ? ORDER BY version DESC LIMIT -1 OFFSET ?")
      .all(row.id, MAX_VERSIONS) as Array<{ version: number }>;
    for (const o of old) {
      db().prepare("DELETE FROM item_versions WHERE item_id = ? AND version = ?").run(row.id, o.version);
      rmSync(blobPath(row.user_id, row.id, o.version), { force: true });
    }
    return live(c.userId, row.id)!;
  }

  const descendants = (u: string, path: string) =>
    db().prepare("SELECT * FROM items WHERE user_id = ? AND trash_id IS NULL AND substr(path, 1, ?) = ?")
      .all(u, path.length + 1, path + "/") as unknown as ItemRow[];

  function trashItem(c: Caller, row: ItemRow, reason: "delete" | "overwrite"): TrashRow {
    const id = randomUUID();
    const now = deps.clock.now();
    db().prepare("INSERT INTO trash (id, user_id, item_id, path, trashed_at, trashed_by, reason, expires_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, c.userId, row.id, row.path, iso(now), c.deviceId, reason, now + TRASH_DAYS * DAY_MS);
    const ids = [row.id, ...descendants(c.userId, row.path).map((d) => d.id)];
    for (const i of ids) db().prepare("UPDATE items SET trash_id = ? WHERE id = ?").run(id, i);
    emit(c.userId, "file.deleted", row.id, { version: row.version, path: row.path });
    return db().prepare("SELECT * FROM trash WHERE id = ?").get(id) as unknown as TrashRow;
  }

  function purge(t: TrashRow) {
    const rows = db().prepare("SELECT id FROM items WHERE trash_id = ?").all(t.id) as Array<{ id: string }>;
    for (const r of rows) {
      rmSync(objDir(t.user_id, r.id), { recursive: true, force: true });
      db().prepare("DELETE FROM item_versions WHERE item_id = ?").run(r.id);
      db().prepare("DELETE FROM items WHERE id = ?").run(r.id);
    }
    db().prepare("DELETE FROM trash WHERE id = ?").run(t.id);
  }

  function emit(userId: string, type: string, itemId: string, payload: Record<string, unknown>) {
    deps.publish({ topic: "files", type, userId, subject: { kind: "item", id: itemId }, payload });
  }

  function page<T>(rows: T[], req: FastifyRequest) {
    const q = req.query as { cursor?: string; limit?: string };
    const lim = Math.min(Math.max(Number.parseInt(q.limit ?? "100", 10) || 100, 1), 1000);
    const off = q.cursor && /^\d+$/.test(q.cursor) ? Number(q.cursor) : 0;
    const items = rows.slice(off, off + lim);
    return { items, nextCursor: off + lim < rows.length ? String(off + lim) : null };
  }

  function need(req: FastifyRequest, scope: Scope): Caller {
    const a = req.auth;
    if (!a) throw new HttpError(401, "unauthorized", "Missing, unknown or revoked credentials");
    if (!a.scopes.includes(scope)) throw new HttpError(403, "forbidden", "This device lacks the scope or role for this call");
    // (A) the shared root is made on first use, so a core that never stores files keeps a flat dataDir.
    if (!rootMade) { mkdirSync(sharedDir, { recursive: true }); rootMade = true; }
    return { userId: a.user.id, deviceId: a.device.id };
  }
  function rawBody(body: unknown): Buffer {
    if (Buffer.isBuffer(body)) return body;
    if (typeof body === "string") return Buffer.from(body, "utf8");
    if (body === undefined || body === null) return Buffer.alloc(0);
    throw badRequest("Send the file as raw bytes (application/octet-stream)");
  }
  function parseIfMatch(h: string | string[] | undefined): number {
    if (h === undefined) throw new FilesError(428, "missing_if_match", "PUT needs If-Match: <version>");
    const v = (Array.isArray(h) ? h[0] : h).trim().replace(/^W\//, "").replace(/^"(.*)"$/, "$1");
    if (!/^\d{1,15}$/.test(v)) throw badRequest("If-Match must be the item's version", "bad_if_match");
    return Number(v);
  }

  function dropUpload(u: UploadRow) {
    rmSync(upDir(u.user_id, u.id), { recursive: true, force: true });
    db().prepare("DELETE FROM uploads WHERE id = ?").run(u.id);
  }
  async function maintenance() {
    const now = deps.clock.now();
    const rows = db().prepare("SELECT * FROM trash WHERE expires_ms <= ?").all(now) as unknown as TrashRow[];
    for (const t of rows) purge(t);
    // r2 B2: open uploads older than the TTL go, parts and reservation with them.
    const ups = db().prepare("SELECT * FROM uploads WHERE state = 'open'").all() as unknown as Array<UploadRow & { created_at: string }>;
    for (const u of ups) if (Date.parse(u.created_at) + UPLOAD_TTL_MS <= now) dropUpload(u);
  }

  function routes(app: FastifyInstance) {
    app.addHook("onSend", async (_req, reply, payload) => { reply.header("x-content-type-options", "nosniff"); return payload; });
    app.addContentTypeParser("*", { parseAs: "buffer", bodyLimit: PART_SIZE * 4 }, (_req, body, done) => done(null, body));
    app.setErrorHandler(async (err: unknown, _req, reply: FastifyReply) => {
      if (err instanceof FilesError) {
        for (const [k, v] of Object.entries(err.headers)) reply.header(k, v);
        return reply.code(err.status).send({ code: err.code, message: err.message, ...err.extra });
      }
      if (err instanceof HttpError) return reply.code(err.status).send({ code: err.code, message: err.message });
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 413) return reply.code(413).send({ code: "payload_too_large", message: "Body too large" });
      if (status && status >= 400 && status < 500) return reply.code(status).send({ code: "bad_request", message: "Invalid request" });
      return reply.code(500).send({ code: "internal", message: "Internal error" });
    });

    // Files ---------------------------------------------------------------------------------------
    app.post<{ Querystring: { conflict?: string } }>("/api/v1/files", async (req, reply) => {
      const c = need(req, "files:write");
      const b = parse(createBody, req.body);
      const path = checkPath(b.path);
      if (!path) throw badPath();
      const key = keyOf(req);
      const prior = idem(c.userId, "create", key);
      if (prior) { const r = live(c.userId, prior); if (r) return reply.code(200).send(toItem(r)); }
      const sourceApp = b.sourceApp ?? "other-app"; // (A) when the client names none
      const existing = liveAt(c.userId, path);
      const overwrite = existing !== undefined && req.query.conflict === "overwrite" && existing.kind === "file" && b.kind === "file";
      if (existing && !overwrite) throw conflict();
      for (const a of ancestors(path)) if (liveAt(c.userId, a)?.kind === "file") throw conflict("A parent of that path is a file");
      const data = b.kind === "file" ? Buffer.from(b.body ?? "", "utf8") : null;
      checkQuota(c.userId, data?.length ?? 0);
      if (overwrite) trashItem(c, existing!, "overwrite");
      ensureParents(c, path, sourceApp);
      const row = insertRow(c, path, b.kind, sourceApp, data);
      saveIdem(c.userId, "create", key, row.id);
      emit(c.userId, "file.changed", row.id, { version: row.version, path: row.path });
      return reply.code(201).header("etag", `"${row.version}"`).send(toItem(row));
    });

    app.get<{ Querystring: { path?: string; q?: string } }>("/api/v1/files", async (req) => {
      const c = need(req, "files:read");
      const path = checkPath(req.query.path ?? "", true);
      if (path === undefined) throw badPath();
      const q = (req.query.q ?? "").trim().toLowerCase();
      let rows: ItemRow[];
      if (q) {
        rows = (db().prepare("SELECT * FROM items WHERE user_id = ? AND trash_id IS NULL AND instr(lower(name), ?) > 0 ORDER BY path")
          .all(c.userId, q) as unknown as ItemRow[]).filter((r) => path === "" || r.path.startsWith(path + "/"));
      } else {
        rows = db().prepare("SELECT * FROM items WHERE user_id = ? AND parent = ? AND trash_id IS NULL ORDER BY path")
          .all(c.userId, path) as unknown as ItemRow[];
      }
      return page(rows.map(toItem), req);
    });

    app.get<{ Querystring: { path?: string } }>("/api/v1/files/by-path", async (req) => {
      const c = need(req, "files:read");
      const path = checkPath(req.query.path);
      if (!path) throw badPath();
      const r = liveAt(c.userId, path);
      if (!r) throw notFound();
      return toItem(r);
    });

    app.get<{ Params: { id: string } }>("/api/v1/files/:id/meta", async (req) => toItem(getLive(need(req, "files:read").userId, req.params.id)));

    app.get<{ Params: { id: string } }>("/api/v1/files/:id", async (req, reply) => {
      const c = need(req, "files:read");
      const r = getLive(c.userId, req.params.id);
      if (r.kind === "folder") throw badRequest("A folder has no bytes; list it with GET /files?path=");
      const file = blobPath(c.userId, r.id, r.version);
      let size: number;
      try { size = statSync(file).size; } catch { throw notFound("File bytes"); }
      // r2 B1: never let the browser run stored content on the core origin.
      const inline = INLINE_TYPES.has(r.mime);
      reply.header("etag", `"${r.version}"`).header("accept-ranges", "bytes")
        .header("content-security-policy", "sandbox; default-src 'none'")
        .type(inline ? r.mime : "application/octet-stream");
      if (!inline) reply.header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(r.name)}`);
      const range = req.headers.range;
      const m = typeof range === "string" ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
      if (m && (m[1] !== "" || m[2] !== "")) {
        let start: number, end: number;
        if (m[1] === "") { const n = Number(m[2]); start = Math.max(0, size - n); end = size - 1; if (n === 0) start = size; }
        else { start = Number(m[1]); end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1); if (m[2] !== "" && Number(m[2]) < start) start = size; }
        if (start >= size || end < start) {
          throw new FilesError(416, "range_not_satisfiable", "Range not satisfiable", {}, { "content-range": `bytes */${size}` });
        }
        return reply.code(206).header("content-range", `bytes ${start}-${end}/${size}`).header("content-length", end - start + 1)
          .send(createReadStream(file, { start, end }));
      }
      return reply.header("content-length", size).send(size === 0 ? Buffer.alloc(0) : createReadStream(file));
    });

    app.put<{ Params: { id: string } }>("/api/v1/files/:id", async (req, reply) => {
      const c = need(req, "files:write");
      const r = getLive(c.userId, req.params.id);
      if (r.kind === "folder") throw badRequest("A folder cannot be written");
      const want = parseIfMatch(req.headers["if-match"]);
      // Synchronous from here to the write: no other request can interleave (one winner per version).
      if (want !== r.version) {
        throw new FilesError(412, "stale", "The file changed since you read it", { currentVersion: r.version }, { etag: `"${r.version}"` });
      }
      const data = rawBody(req.body);
      checkQuota(c.userId, data.length - r.size);
      const row = newVersion(c, r, data);
      emit(c.userId, "file.changed", row.id, { version: row.version, path: row.path });
      return reply.header("etag", `"${row.version}"`).send(toItem(row));
    });

    app.delete<{ Params: { id: string } }>("/api/v1/files/:id", async (req) => {
      const c = need(req, "files:write");
      return toTrash(trashItem(c, getLive(c.userId, req.params.id), "delete"));
    });

    app.post<{ Params: { id: string } }>("/api/v1/files/:id/move", async (req) => {
      const c = need(req, "files:write");
      const r = getLive(c.userId, req.params.id);
      const to = checkPath(parse(pathBody, req.body).path);
      if (!to) throw badPath();
      if (to === r.path) return toItem(r);
      if (r.kind === "folder" && to.startsWith(r.path + "/")) throw badRequest("A folder cannot move into itself");
      checkFree(c.userId, to);
      const kids = r.kind === "folder" ? descendants(c.userId, r.path) : [];
      ensureParents(c, to, r.source_app);
      const now = iso();
      const upd = db().prepare("UPDATE items SET path = ?, parent = ?, name = ?, modified_at = ? WHERE id = ?");
      upd.run(to, parentOf(to), nameOf(to), now, r.id);
      for (const k of kids) {
        const p = to + k.path.slice(r.path.length);
        upd.run(p, parentOf(p), k.name, k.modified_at, k.id);
      }
      const row = live(c.userId, r.id)!;
      emit(c.userId, "file.changed", row.id, { version: row.version, path: row.path });
      return toItem(row);
    });

    app.post<{ Params: { id: string } }>("/api/v1/files/:id/copy", async (req, reply) => {
      const c = need(req, "files:write");
      const r = getLive(c.userId, req.params.id);
      const to = checkPath(parse(pathBody, req.body).path);
      if (!to) throw badPath();
      const key = keyOf(req), op = `copy:${r.id}`;
      const prior = idem(c.userId, op, key);
      if (prior) { const p = live(c.userId, prior); if (p) return reply.code(200).send(toItem(p)); }
      if (r.kind === "folder") throw badRequest("Copying folders is not supported yet (A)");
      checkFree(c.userId, to);
      checkQuota(c.userId, r.size);
      ensureParents(c, to, r.source_app);
      const row = insertRow(c, to, "file", r.source_app, { copy: blobPath(c.userId, r.id, r.version), size: r.size, sha256: r.sha256 });
      saveIdem(c.userId, op, key, row.id);
      emit(c.userId, "file.changed", row.id, { version: row.version, path: row.path });
      return reply.code(201).send(toItem(row));
    });

    app.post<{ Params: { id: string } }>("/api/v1/files/:id/export", async (req, reply) => {
      const c = need(req, "files:read");
      getLive(c.userId, req.params.id);
      parse(exportBody, req.body);
      // Renderers stay stubs until J-F3 (SPEC 2.5).
      return reply.code(501).send({ code: "not_implemented", message: "Export renderers are not built yet", status: "stub" });
    });

    // Versions ------------------------------------------------------------------------------------
    app.get<{ Params: { id: string } }>("/api/v1/files/:id/versions", async (req) => {
      const c = need(req, "files:write");
      const r = getLive(c.userId, req.params.id);
      const rows = db().prepare("SELECT * FROM item_versions WHERE item_id = ? ORDER BY version DESC").all(r.id) as unknown as VersionRow[];
      return page(rows.map(toVersion), req);
    });

    app.post<{ Params: { id: string; v: string } }>("/api/v1/files/:id/versions/:v/restore", async (req) => {
      const c = need(req, "files:write");
      const r = getLive(c.userId, req.params.id);
      if (!/^\d{1,15}$/.test(req.params.v)) throw notFound("Version");
      const v = db().prepare("SELECT * FROM item_versions WHERE item_id = ? AND version = ?").get(r.id, Number(req.params.v)) as VersionRow | undefined;
      if (!v) throw notFound("Version");
      checkQuota(c.userId, v.size - r.size);
      const row = newVersion(c, r, { copy: blobPath(c.userId, r.id, v.version), size: v.size, sha256: v.sha256 });
      emit(c.userId, "file.changed", row.id, { version: row.version, path: row.path });
      return toItem(row);
    });

    // Trash ---------------------------------------------------------------------------------------
    const trashOf = (u: string, id: string) => {
      const t = db().prepare("SELECT * FROM trash WHERE id = ? AND user_id = ?").get(id, u) as TrashRow | undefined;
      if (!t) throw notFound("Trash entry");
      return t;
    };
    app.get("/api/v1/trash", async (req) => {
      const c = need(req, "files:write");
      const rows = db().prepare("SELECT * FROM trash WHERE user_id = ? ORDER BY trashed_at, id").all(c.userId) as unknown as TrashRow[];
      return page(rows.map(toTrash), req);
    });
    app.post<{ Params: { id: string } }>("/api/v1/trash/:id/restore", async (req) => {
      const c = need(req, "files:write");
      const t = trashOf(c.userId, req.params.id);
      if (t.expires_ms <= deps.clock.now()) { purge(t); throw notFound("Trash entry"); } // r1 N2
      const rows = db().prepare("SELECT * FROM items WHERE trash_id = ?").all(t.id) as unknown as ItemRow[];
      for (const r of rows) if (liveAt(c.userId, r.path)) throw conflict("The path is taken; move that item first");
      for (const a of ancestors(t.path)) if (liveAt(c.userId, a)?.kind === "file") throw conflict("A parent of that path is a file");
      const root = rows.find((r) => r.id === t.item_id);
      if (!root) throw notFound("Trash entry");
      ensureParents(c, t.path, root.source_app);
      db().prepare("UPDATE items SET trash_id = NULL WHERE trash_id = ?").run(t.id);
      db().prepare("DELETE FROM trash WHERE id = ?").run(t.id);
      const row = live(c.userId, t.item_id)!;
      emit(c.userId, "file.restored", row.id, { version: row.version, path: row.path });
      return toItem(row);
    });
    app.delete<{ Params: { id: string } }>("/api/v1/trash/:id", async (req, reply) => {
      const c = need(req, "files:write");
      purge(trashOf(c.userId, req.params.id));
      return reply.code(204).send();
    });

    // Uploads -------------------------------------------------------------------------------------
    const uploadOf = (u: string, id: string) => {
      const r = db().prepare("SELECT * FROM uploads WHERE id = ? AND user_id = ?").get(id, u) as UploadRow | undefined;
      if (!r) throw notFound("Upload");
      return r;
    };
    app.post("/api/v1/uploads", async (req, reply) => {
      const c = need(req, "files:write");
      const b = parse(uploadBody, req.body);
      const path = checkPath(b.targetPath);
      if (!path) throw badPath();
      const key = keyOf(req);
      const prior = idem(c.userId, "upload", key);
      if (prior) {
        const p = db().prepare("SELECT * FROM uploads WHERE id = ? AND user_id = ?").get(prior, c.userId) as UploadRow | undefined;
        if (p) return reply.code(200).send(toUpload(p));
      }
      const open = Number((db().prepare("SELECT COUNT(*) AS n FROM uploads WHERE user_id = ? AND state = 'open'").get(c.userId) as { n: number }).n);
      if (open >= MAX_OPEN_UPLOADS) throw new FilesError(429, "too_many_uploads", `At most ${MAX_OPEN_UPLOADS} open uploads; complete or wait for old ones to expire`);
      checkQuota(c.userId, b.size);
      const id = randomUUID();
      db().prepare("INSERT INTO uploads (id, user_id, target_path, size, sha256, state, parts, item_id, created_at) VALUES (?, ?, ?, ?, ?, 'open', '[]', NULL, ?)")
        .run(id, c.userId, path, b.size, b.sha256, iso());
      saveIdem(c.userId, "upload", key, id);
      return reply.code(201).send(toUpload(uploadOf(c.userId, id)));
    });

    app.put<{ Params: { id: string; n: string } }>("/api/v1/uploads/:id/parts/:n", async (req) => {
      const c = need(req, "files:write");
      const u = uploadOf(c.userId, req.params.id);
      if (u.state !== "open") throw conflict("The upload is already complete");
      const count = partCount(u.size);
      const n = /^\d{1,6}$/.test(req.params.n) ? Number(req.params.n) : 0;
      if (n < 1 || n > count) throw badRequest(`Part numbers run from 1 to ${count}`, "bad_part");
      const data = rawBody(req.body);
      const expected = n < count ? PART_SIZE : u.size - (count - 1) * PART_SIZE;
      if (data.length !== expected) throw badRequest(`Part ${n} must be ${expected} bytes`, "bad_part_size");
      atomicWrite(join(upDir(c.userId, u.id), String(n)), data);
      const parts = new Set(JSON.parse(u.parts) as number[]);
      parts.add(n);
      db().prepare("UPDATE uploads SET parts = ? WHERE id = ?").run(JSON.stringify([...parts].sort((a, b) => a - b)), u.id);
      return toUpload(uploadOf(c.userId, u.id));
    });

    app.post<{ Params: { id: string } }>("/api/v1/uploads/:id/complete", async (req, reply) => {
      const c = need(req, "files:write");
      const u = uploadOf(c.userId, req.params.id);
      const b = parse(completeBody, req.body);
      if (u.state === "complete" && u.item_id) {
        const r = live(c.userId, u.item_id);
        if (r) return reply.code(200).send(toItem(r));
        throw conflict("The upload is already complete");
      }
      const count = partCount(u.size);
      const have = new Set(JSON.parse(u.parts) as number[]);
      const missing: number[] = [];
      for (let i = 1; i <= count; i++) if (!have.has(i)) missing.push(i);
      if (missing.length) throw new FilesError(409, "missing_parts", "Some parts have not been received", { missing });
      checkFree(c.userId, u.target_path);
      checkQuota(c.userId, u.size, u.id);
      const dir = upDir(c.userId, u.id);
      const tmp = join(dir, `assembled-${randomUUID()}`);
      const h = createHash("sha256");
      const fd = openSync(tmp, "w");
      try {
        for (let i = 1; i <= count; i++) { const part = readFileSync(join(dir, String(i))); h.update(part); writeSync(fd, part); }
      } finally { closeSync(fd); }
      const actual = h.digest("hex");
      if (actual !== b.sha256 || actual !== u.sha256) {
        unlinkSync(tmp);
        throw new FilesError(400, "sha_mismatch", "The received bytes do not match the SHA-256", { sha256: actual });
      }
      ensureParents(c, u.target_path, "other-app");
      const row = insertRow(c, u.target_path, "file", "other-app", { move: tmp, size: u.size, sha256: actual });
      db().prepare("UPDATE uploads SET state = 'complete', item_id = ? WHERE id = ?").run(row.id, u.id);
      rmSync(dir, { recursive: true, force: true });
      emit(c.userId, "file.changed", row.id, { version: row.version, path: row.path });
      return reply.code(201).send(toItem(row));
    });

    // Quota and services --------------------------------------------------------------------------
    app.get("/api/v1/quota", async (req) => {
      const c = need(req, "files:read");
      return { used: used(c.userId), limit };
    });

    app.get("/api/v1/admin/services", async (req) => {
      need(req, "admin");
      if (req.auth!.user.role !== "admin") throw new HttpError(403, "forbidden", "Admins only");
      const d = await deps.disk.status();
      return {
        services: [
          { id: "core", name: "Netting core", status: "green" },
          { id: "disk", name: "Data disk", status: d.mirror === "ok" ? "green" : "red", mirror: d.mirror, used: d.used, total: d.total },
        ],
      };
    });
  }

  return {
    /** Registers the routes in their own scope (raw-body parser and error shapes stay local). */
    register(app: FastifyInstance) { app.register(async (scope) => routes(scope)); },
    /** After the DB is open: tables, the shared root and the Trash timer. */
    start() {
      migrateFiles(deps.db());
      timer = setInterval(() => { maintenance().catch(() => { /* retried next tick */ }); }, MAINTENANCE_MS);
      timer.unref();
    },
    stop() { if (timer) clearInterval(timer); timer = undefined; },
    maintenance: { run: maintenance },
    /** V5: the current bytes of the user's live file (404 unknown/trashed/another user's, 400 folder). Read-only. */
    readCurrent(userId: string, id: string): Buffer {
      const r = getLive(userId, id);
      if (r.kind === "folder") throw badRequest("A folder has no bytes");
      try { return readFileSync(blobPath(userId, r.id, r.version)); } catch { throw notFound("File bytes"); }
    },
    /** V2: the caller's live item at `path` (already checked with checkPath): folder, file bytes, or undefined. */
    readByPath(userId: string, path: string): { kind: "folder" } | { kind: "file"; bytes: Buffer } | undefined {
      const r = liveAt(userId, path);
      if (!r) return undefined;
      if (r.kind === "folder") return { kind: "folder" };
      return { kind: "file", bytes: readFileSync(blobPath(userId, r.id, r.version)) };
    },
    /** V6: the caller's live file at `path` with its version (undefined when missing or a folder). Read-only. */
    readVersionByPath(userId: string, path: string): { bytes: Buffer; version: number } | undefined {
      const r = liveAt(userId, path);
      if (!r || r.kind !== "file") return undefined;
      return { bytes: readFileSync(blobPath(userId, r.id, r.version)), version: r.version };
    },
    /** V6: the next version of the caller's file at `path`, only if its version is `ifMatch` (else rejects with status 412). */
    writeIfMatch(c: Caller, path: string, data: Buffer, ifMatch: number): { id: string; version: number } {
      const r = liveAt(c.userId, path);
      if (!r || r.kind !== "file") throw notFound("File");
      if (r.version !== ifMatch) throw Object.assign(new Error("The file changed since it was read"), { status: 412 });
      checkQuota(c.userId, data.length - r.size);
      const row = newVersion(c, r, data);
      emit(c.userId, "file.changed", row.id, { version: row.version, path: row.path });
      return { id: row.id, version: row.version };
    },
    /** V2: writes `data` at `path` for the caller: a new file, or the next version of an existing one; emits file.changed. */
    writeByPath(c: Caller, path: string, data: Buffer, sourceApp: string): { id: string; version: number; path: string } {
      const existing = liveAt(c.userId, path);
      if (existing && existing.kind !== "file") throw conflict();
      checkQuota(c.userId, data.length - (existing?.size ?? 0));
      let row: ItemRow;
      if (existing) row = newVersion(c, existing, data);
      else {
        for (const a of ancestors(path)) if (liveAt(c.userId, a)?.kind === "file") throw conflict("A parent of that path is a file");
        ensureParents(c, path, sourceApp);
        row = insertRow(c, path, "file", sourceApp, data);
      }
      emit(c.userId, "file.changed", row.id, { version: row.version, path: row.path });
      return { id: row.id, version: row.version, path: row.path };
    },
  };
}
