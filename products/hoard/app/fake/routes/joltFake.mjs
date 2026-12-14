// H5 test controls for Jolt (TEST-CONTRACT "H5 test contract", Fake additions). All state lives in `freshState()`.
//   POST /__fake/files { path, mime, text? | base64? } -> { id }    create or replace a file (parent folders made)
//   GET  /__fake/files -> { files: [...] }  ·  GET /__fake/files/:id -> { ...file, base64 }
//   POST /__fake/archive { path, mime, entries: [{ name, mime, text? | base64? }] } -> { id }   .jolt / .zip
//   POST /__fake/clips { replace?, clips: [{ text, pinned?, masked?, sourcePC, sourceApp, createdAt? }] }
//   POST /__fake/file-edit { path | id, text } -> { id, etag }   a PC saves a file: same id, new etag, file.changed (H8)
import { createHash } from "node:crypto";
import { httpError } from "../http.mjs";
import { nextId } from "../state.mjs";
import { appendEvent } from "./events.mjs";

const now = () => new Date().toISOString();
const ROOT = "/Shared";
const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);
const parentOf = (path) => path.slice(0, path.lastIndexOf("/")) || "/";

/** A full path under /Shared, no trailing slash, no empty or dot parts. */
function cleanPath(path) {
  if (typeof path !== "string") throw httpError(400, "bad_request", "path is required");
  const p = path.replace(/\/+$/, "");
  const parts = p.split("/").slice(1);
  if (!p.startsWith(ROOT + "/") || parts.some((x) => !x || x === "." || x === "..")) {
    throw httpError(400, "bad_request", "path must be a file path under /Shared");
  }
  return p;
}

/** Make every missing folder from /Shared down to `folder` (used by POST /jolt/files too). */
export function ensureFolders(state, folder, by = "[pc-1]") {
  const parts = folder.split("/").filter(Boolean);
  for (let i = 1; i <= parts.length; i++) {
    const path = "/" + parts.slice(0, i).join("/");
    const hit = state.files.find((f) => f.path === path);
    if (hit) {
      if (hit.kind !== "folder") throw httpError(409, "not_a_folder", "a file is in the way");
      continue;
    }
    state.files.push({ id: nextId(state, "folder"), path, name: nameOf(path), kind: "folder", mime: "inode/directory", size: 0, modifiedAt: now(), modifiedBy: by, etag: nextId(state, "etag-f") });
  }
}

const bytesOf = (b) => {
  if (typeof b.base64 === "string") return Buffer.from(b.base64, "base64");
  if (typeof b.text === "string") return Buffer.from(b.text, "utf8");
  return Buffer.alloc(0);
};

/** Remove a path and everything under it (a replaced archive loses its old entries). */
const removeTree = (state, path) => {
  state.files = state.files.filter((f) => f.path !== path && !f.path.startsWith(path + "/"));
};

export function putFile(state, path, mime, bytes) {
  removeTree(state, path);
  ensureFolders(state, parentOf(path));
  const f = { id: nextId(state, "file"), path, name: nameOf(path), kind: "file", mime: String(mime || "application/octet-stream"), size: bytes.length, modifiedAt: now(), modifiedBy: "[pc-1]", etag: nextId(state, "etag-r"), bytes };
  state.files.push(f);
  return f;
}

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const view = (f) => {
  const bytes = f.kind === "file" ? (f.bytes ?? Buffer.from(f.content ?? "", "utf8")) : null;
  return { id: f.id, path: f.path, name: f.name, kind: f.kind, mime: f.mime, size: bytes ? bytes.length : 0, sha256: bytes ? sha(bytes) : null, etag: f.etag, modifiedBy: f.modifiedBy, bytes };
};

/** @type {import("../router.mjs").Route[]} */
export const joltFakeRoutes = [
  {
    method: "POST",
    path: "/__fake/files",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      const f = putFile(state, cleanPath(b.path), b.mime, bytesOf(b));
      appendEvent(state, "file.changed", { id: f.id, path: f.path, etag: f.etag });
      json(200, { id: f.id });
    },
  },
  {
    method: "GET",
    path: "/__fake/files",
    handle: ({ state, json }) => json(200, { files: state.files.map((f) => ({ ...view(f), bytes: undefined })) }),
  },
  {
    method: "GET",
    path: "/__fake/files/:id",
    handle: ({ state, params, json }) => {
      const f = state.files.find((x) => x.id === params.id);
      if (!f) throw httpError(404, "not_found", "no such file");
      const v = view(f);
      json(200, { ...v, bytes: undefined, base64: v.bytes ? v.bytes.toString("base64") : "" });
    },
  },
  {
    method: "POST",
    path: "/__fake/file-edit",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (typeof b.text !== "string") throw httpError(400, "bad_request", "text is required");
      const f = state.files.find((x) => x.kind === "file" && (typeof b.id === "string" ? x.id === b.id : x.path === b.path));
      if (!f) throw httpError(404, "not_found", "no such file");
      f.content = b.text;
      delete f.bytes;
      f.size = Buffer.byteLength(b.text);
      f.etag = nextId(state, "etag-r");
      f.modifiedAt = now();
      f.modifiedBy = "[pc-1]";
      appendEvent(state, "file.changed", { id: f.id, path: f.path, etag: f.etag });
      json(200, { id: f.id, etag: f.etag });
    },
  },
  {
    method: "POST",
    path: "/__fake/archive",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      const path = cleanPath(b.path);
      if (!/\.(jolt|zip)$/i.test(path)) throw httpError(400, "bad_request", "an archive name ends .jolt or .zip");
      if (!Array.isArray(b.entries)) throw httpError(400, "bad_request", "entries is required");
      // The archive's own bytes are not a real zip in the fake; its entries are listed as files below it.
      const a = putFile(state, path, b.mime, Buffer.from("PK fake archive\n"));
      for (const e of b.entries) {
        if (typeof e?.name !== "string" || !e.name || /[/\\\0]/.test(e.name) || e.name === "." || e.name === "..") {
          throw httpError(400, "bad_request", "entry names are plain names");
        }
        state.files.push({ id: nextId(state, "entry"), path: `${path}/${e.name}`, name: e.name, kind: "file", mime: String(e.mime || "application/octet-stream"), size: bytesOf(e).length, modifiedAt: now(), modifiedBy: "[pc-1]", etag: nextId(state, "etag-r"), bytes: bytesOf(e) });
      }
      appendEvent(state, "file.changed", { id: a.id, path: a.path, etag: a.etag });
      json(200, { id: a.id });
    },
  },
  {
    method: "POST",
    path: "/__fake/clips",
    handle: async ({ state, json, body }) => {
      const b = (await body()) ?? {};
      if (!Array.isArray(b.clips)) throw httpError(400, "bad_request", "clips is required");
      if (b.replace) state.clips = [];
      for (const c of b.clips) {
        if (typeof c?.text !== "string" || typeof c.sourcePC !== "string" || typeof c.sourceApp !== "string") {
          throw httpError(400, "bad_request", "each clip needs text, sourcePC and sourceApp");
        }
        // A masked clip keeps its text in `preview` on purpose (a hostile or buggy server): the client must never show it.
        // `body` is the full text (GET /jolt/clips/{id}); `preview` is the list's copy (the H5 contract keeps it whole,
        // unless `preview` is given, to model a server that cuts long clips short).
        const preview = typeof c.preview === "string" ? c.preview : c.text;
        state.clips.push({ id: nextId(state, "clip"), type: "text", origin: c.sourceApp, sourcePC: c.sourcePC, createdAt: c.createdAt ?? now(), pinned: !!c.pinned, masked: !!c.masked, preview, body: c.text });
      }
      json(200, { ok: true, count: state.clips.length });
    },
  },
];
