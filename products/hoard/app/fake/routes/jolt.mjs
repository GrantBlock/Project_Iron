// Jolt: browse/search Shared, download (Range), thumbnails, save text (If-Match, 412), create files, clips.
import { PHONE } from "../fixtures.mjs";
import { httpError } from "../http.mjs";
import { nextId } from "../state.mjs";
import { ensureFolders } from "./joltFake.mjs";
import { publicFile, sendPage } from "./lists.mjs";

/** Largest `recent` the fake accepts (matches SharedQuery in netting-api). */
const RECENT_MAX = 50;
const now = () => new Date().toISOString();
/** A clip as the list sends it: the fake-only full `body` stays behind (GET /jolt/clips/{id} sends it). */
const publicClip = (c) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== "body"));
const parentOf = (path) => path.slice(0, path.lastIndexOf("/")) || "/";
const findFile = (state, id) => {
  const f = state.files.find((x) => x.id === id);
  if (!f) throw httpError(404, "not_found", "no such file");
  return f;
};
const THUMB = (label) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" fill="#29292c"/>` +
  `<text x="48" y="54" font-size="12" text-anchor="middle" fill="#9d9da3">${label}</text></svg>`;

/** @type {import("../router.mjs").Route[]} */
export const joltRoutes = [
  {
    method: "GET",
    path: "/api/v1/jolt/shared",
    handle: (a) => {
      // H4: ?recent=N -> the N newest files of the whole tree (folders excluded), newest first by modifiedAt.
      const recent = a.url.searchParams.get("recent");
      if (recent !== null) {
        const n = Number(recent);
        if (!Number.isInteger(n) || n < 1 || n > RECENT_MAX) throw httpError(400, "bad_request", `recent must be 1..${RECENT_MAX}`);
        const files = a.state.files.filter((f) => f.kind === "file").sort((x, y) => y.modifiedAt.localeCompare(x.modifiedAt));
        sendPage(a, files.slice(0, n).map(publicFile));
        return;
      }
      const path = (a.url.searchParams.get("path") || "/Shared").replace(/\/+$/, "") || "/";
      const q = (a.url.searchParams.get("q") ?? "").trim().toLowerCase();
      const list = q
        ? a.state.files.filter((f) => f.path.startsWith(path + "/") && f.name.toLowerCase().includes(q))
        : a.state.files.filter((f) => f.path !== path && parentOf(f.path) === path);
      const sorted = [...list].sort((x, y) => (x.kind === y.kind ? x.name.localeCompare(y.name) : x.kind === "folder" ? -1 : 1));
      sendPage(a, sorted.map(publicFile));
    },
  },
  {
    method: "GET",
    path: "/api/v1/jolt/files/:id",
    handle: ({ req, res, state, params }) => {
      const f = findFile(state, params.id);
      if (f.kind !== "file") throw httpError(400, "not_a_file", "that is a folder");
      const body = f.bytes ?? Buffer.from(f.content ?? "", "utf8");
      const base = {
        "content-type": f.mime,
        etag: `"${f.etag}"`,
        "accept-ranges": "bytes",
        "cache-control": "no-store",
        // H5 review r1: a file is never sniffed or run as a page if its URL is opened directly.
        "x-content-type-options": "nosniff",
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "content-security-policy": "sandbox",
      };
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
      if (m && (m[1] || m[2])) {
        const start = m[1] ? Number(m[1]) : Math.max(0, body.length - Number(m[2]));
        const end = m[1] && m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1;
        if (start > end || start >= body.length) {
          res.writeHead(416, { "content-range": `bytes */${body.length}` }).end();
          return;
        }
        res.writeHead(206, { ...base, "content-range": `bytes ${start}-${end}/${body.length}`, "content-length": end - start + 1 });
        res.end(req.method === "HEAD" ? undefined : body.subarray(start, end + 1));
        return;
      }
      res.writeHead(200, { ...base, "content-length": body.length });
      res.end(req.method === "HEAD" ? undefined : body);
    },
  },
  {
    method: "GET",
    path: "/api/v1/jolt/files/:id/thumb",
    handle: ({ res, state, params }) => {
      const f = findFile(state, params.id);
      if (!f.mime.startsWith("image/")) throw httpError(404, "no_thumbnail", "no thumbnail for this file");
      const svg = THUMB(f.name.slice(0, 10));
      res.writeHead(200, { "content-type": "image/svg+xml", "content-length": Buffer.byteLength(svg), "cache-control": "no-store" });
      res.end(svg);
    },
  },
  {
    method: "PUT",
    path: "/api/v1/jolt/files/:id",
    handle: async ({ req, state, params, json, raw, effect, emit }) => {
      const f = findFile(state, params.id);
      if (f.kind !== "file") throw httpError(400, "not_a_file", "that is a folder");
      const ifMatch = req.headers["if-match"];
      const text = (await raw(8 * 1024 * 1024)).toString("utf8");
      if (!ifMatch) throw httpError(428, "precondition_required", "If-Match is required");
      if (String(ifMatch).replace(/^W\//, "").replace(/"/g, "") !== f.etag) {
        throw httpError(412, "precondition_failed", "the file changed since that version");
      }
      f.content = text;
      delete f.bytes;
      f.size = Buffer.byteLength(text);
      f.etag = nextId(state, "etag-r");
      f.modifiedAt = now();
      f.modifiedBy = PHONE;
      effect("md-save", f.id, text);
      emit("file.changed", { id: f.id, path: f.path, etag: f.etag });
      json(200, { id: f.id, etag: f.etag });
    },
  },
  {
    method: "POST",
    path: "/api/v1/jolt/files",
    handle: async ({ state, json, body, effect, emit }) => {
      const b = (await body()) ?? {};
      if (typeof b.folder !== "string" || typeof b.name !== "string" || !b.name || b.name.includes("/")) {
        throw httpError(400, "bad_request", "folder and a plain name are required");
      }
      const folder = b.folder.replace(/\/+$/, "");
      // H5: missing folders under /Shared are created (the default photo folder /Shared/Hoard/Photos/YYYY-MM is new).
      const parts = folder.split("/").slice(1);
      if (!(folder === "/Shared" || folder.startsWith("/Shared/")) || parts.some((x) => !x || x === "." || x === "..")) {
        throw httpError(404, "not_found", "no such folder");
      }
      let bytes = null;
      let mime = /\.md$/i.test(b.name) ? "text/markdown" : "text/plain";
      if (b.uploadId !== undefined) {
        const up = state.uploads[b.uploadId];
        if (!up) throw httpError(404, "not_found", "no such upload");
        if (!up.complete) throw httpError(409, "upload_incomplete", "the upload is not complete");
        bytes = state.rt.uploadBytes?.[up.id] ?? Buffer.alloc(0);
        mime = up.mime;
      }
      ensureFolders(state, folder, PHONE);
      // Never overwrite: a taken name becomes "name (2).ext".
      let name = b.name;
      for (let i = 2; state.files.some((f) => f.path === `${folder}/${name}`); i++) {
        name = b.name.replace(/(\.[^.]*)?$/, (ext) => ` (${i})${ext}`);
      }
      const entry = {
        id: nextId(state, "file"),
        path: `${folder}/${name}`,
        name,
        kind: "file",
        mime,
        size: bytes ? bytes.length : Buffer.byteLength(b.body ?? ""),
        modifiedAt: now(),
        modifiedBy: PHONE,
        etag: nextId(state, "etag-r"),
        ...(bytes ? { bytes } : { content: typeof b.body === "string" ? b.body : "" }),
      };
      state.files.push(entry);
      effect("file", entry.id);
      emit("file.changed", { id: entry.id, path: entry.path, etag: entry.etag });
      json(201, publicFile(entry));
    },
  },
  {
    method: "GET",
    path: "/api/v1/jolt/clips",
    handle: (a) => {
      const scope = a.url.searchParams.get("scope");
      if (scope && scope !== "shared") throw httpError(400, "bad_request", "scope must be shared");
      sendPage(a, [...a.state.clips].sort((x, y) => y.createdAt.localeCompare(x.createdAt)).map(publicClip));
    },
  },
  {
    method: "GET",
    path: "/api/v1/jolt/clips/:id",
    handle: ({ state, params, json }) => {
      const c = state.clips.find((x) => x.id === params.id);
      if (!c) throw httpError(404, "not_found", "no such clip");
      if (c.masked) throw httpError(403, "masked", "a masked clip's text is never sent");
      json(200, { id: c.id, body: c.body ?? c.preview });
    },
  },
  {
    method: "POST",
    path: "/api/v1/jolt/clips",
    handle: async ({ state, json, body, effect, emit, device }) => {
      const b = (await body()) ?? {};
      if (b.type !== "text" || typeof b.body !== "string") throw httpError(400, "bad_request", "type text and a body are required");
      // H9: tagged with the calling device's name (the name chosen at pairing), like Netting would.
      const from = state.devices.find((d) => d.id === device)?.name ?? PHONE;
      const clip = {
        id: nextId(state, "clip"),
        type: "text",
        origin: from,
        sourcePC: from,
        createdAt: now(),
        pinned: false,
        masked: false,
        preview: b.body.slice(0, 200),
        body: b.body,
      };
      state.clips.push(clip);
      effect("clip", clip.id, b.body);
      const pub = publicClip(clip);
      emit("clip.added", pub);
      json(201, pub);
    },
  },
];
