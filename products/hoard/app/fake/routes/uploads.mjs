// Uploads: POST /uploads -> PUT /uploads/{id}/parts/{n} (5 MB parts, n from 1, raw bytes) -> POST /uploads/{id}/complete
// with the client's SHA-256; the server hashes the assembled bytes and answers 422 incomplete / checksum_mismatch.
import { createHash } from "node:crypto";
import { PART_SIZE } from "../fixtures.mjs";
import { httpError } from "../http.mjs";
import { nextId } from "../state.mjs";

const findUpload = (state, id) => {
  const up = state.uploads[id];
  if (!up) throw httpError(404, "not_found", "no such upload");
  return up;
};
const partsOf = (state, id) => (state.rt.uploadParts ??= {})[id] ?? ((state.rt.uploadParts[id] = new Map()));
const expectedSize = (up, n) => (n < up.partCount ? up.partSize : up.size - up.partSize * (up.partCount - 1));

/** The fake-only view behind GET /__fake/uploads/{id}. */
export const uploadView = (state, id) => {
  const up = state.uploads[id];
  if (!up) return null;
  return { id: up.id, name: up.name, mime: up.mime, path: `/Frag/uploads/${up.id}/${up.name}`, size: up.size, parts: [...partsOf(state, id).keys()].sort((a, b) => a - b), complete: up.complete, sha256: up.sha256 };
};

/** @type {import("../router.mjs").Route[]} */
export const uploadRoutes = [
  {
    method: "POST",
    path: "/api/v1/uploads",
    handle: async ({ state, json, body, effect }) => {
      const b = (await body()) ?? {};
      if (typeof b.name !== "string" || !b.name || typeof b.mime !== "string" || !Number.isInteger(b.size) || b.size < 1) {
        throw httpError(400, "bad_request", "name, mime and a size of at least 1 byte are required");
      }
      const up = { id: nextId(state, "up"), name: b.name, mime: b.mime, size: b.size, partSize: PART_SIZE, partCount: Math.ceil(b.size / PART_SIZE), complete: false, sha256: null };
      state.uploads[up.id] = up;
      effect("upload", up.id);
      json(201, { id: up.id, partSize: up.partSize, partCount: up.partCount });
    },
  },
  {
    method: "PUT",
    path: "/api/v1/uploads/:id/parts/:n",
    handle: async ({ state, params, json, raw }) => {
      const up = findUpload(state, params.id);
      const n = Number(params.n);
      if (!Number.isInteger(n) || n < 1 || n > up.partCount) throw httpError(400, "bad_part", "part number out of range");
      const bytes = await raw(PART_SIZE + 1024);
      if (up.complete) throw httpError(409, "upload_complete", "the upload is already complete");
      if (bytes.length !== expectedSize(up, n)) throw httpError(400, "bad_part_size", `part ${n} must be ${expectedSize(up, n)} bytes`);
      partsOf(state, up.id).set(n, bytes);
      json(200, { n, size: bytes.length });
    },
  },
  {
    method: "POST",
    path: "/api/v1/uploads/:id/complete",
    handle: async ({ state, params, json, body, effect }) => {
      const up = findUpload(state, params.id);
      const b = (await body()) ?? {};
      if (typeof b.sha256 !== "string") throw httpError(400, "bad_request", "sha256 is required");
      if (up.complete) {
        if (b.sha256.toLowerCase() !== up.sha256) throw httpError(422, "checksum_mismatch", "checksum does not match");
        return json(200, { id: up.id, size: up.size, sha256: up.sha256 });
      }
      const parts = partsOf(state, up.id);
      for (let n = 1; n <= up.partCount; n++) if (!parts.has(n)) throw httpError(422, "incomplete", `part ${n} is missing`);
      const all = Buffer.concat([...Array(up.partCount)].map((_, i) => parts.get(i + 1)));
      const sha = createHash("sha256").update(all).digest("hex");
      if (sha !== b.sha256.toLowerCase()) throw httpError(422, "checksum_mismatch", "checksum does not match the uploaded bytes");
      up.complete = true;
      up.sha256 = sha;
      (state.rt.uploadBytes ??= {})[up.id] = all;
      effect("upload-complete", up.id);
      json(200, { id: up.id, size: up.size, sha256: sha });
    },
  },
];
