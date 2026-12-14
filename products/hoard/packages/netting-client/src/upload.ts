// Resumable uploads: POST /uploads -> PUT /uploads/{id}/parts/{n} (5 MB parts, n from 1) -> POST /uploads/{id}/complete
// with the SHA-256 the client computes (Web Crypto). With a `key`, the upload id and confirmed parts are saved in
// storage so a later call (or a new client on the same storage) carries on from the last confirmed part. If the server
// answers 404/410 (or 422 incomplete/checksum_mismatch) for a known upload, it starts again from part 1 with a new
// upload id (at most MAX_UPLOAD_RESTARTS times). Progress saved under a `key` stays until forgetUpload (the outbox
// calls it when its item is confirmed; direct callers with a key call it themselves).
import { UploadCreated, UploadDone, UploadPart } from "@hoard/netting-api";
import type { Core } from "./core";
import { NettingError } from "./errors";
import type { Storage } from "./storage";

export const PART_SIZE = 5 * 1024 * 1024;
const PREFIX = "upload/";

export type UploadInput = { name: string; mime: string; data: Uint8Array };
export type UploadOptions = {
  /** Stable key: idempotency keys derive from it (`<key>:create`, `<key>:complete`) and progress is persisted. */
  key?: string;
  retries?: number;
  onProgress?(p: { confirmed: number; total: number }): void;
};
export type UploadResult = { uploadId: string; sha256: string; size: number };

type Progress = {
  uploadId: string;
  partSize: number;
  partCount: number;
  size: number;
  sha256: string;
  parts: number[];
  done: boolean;
  /** How many times the upload restarted because the server forgot it. */
  generation?: number;
};

/** What uploadFile needs from a client. */
export type UploadHost = { core: Core; storage: Storage };

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data as unknown as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Restarts allowed when the server has forgotten an upload (review r1): then the call fails with `upload_lost`. */
export const MAX_UPLOAD_RESTARTS = 2;

/** The server no longer knows this upload (expired, lost, restarted): start again with a new upload id. */
const isLost = (e: unknown) => {
  const x = e as { status?: number; code?: string } | null;
  return !!x && (x.status === 404 || x.status === 410 || (x.status === 422 && (x.code === "incomplete" || x.code === "checksum_mismatch")));
};

export async function runUpload(host: UploadHost, file: UploadInput, opts: UploadOptions = {}): Promise<UploadResult> {
  const { core, storage } = host;
  const size = file.data.byteLength;
  if (size === 0) throw new NettingError(0, "empty_file", "An empty file cannot be uploaded.");
  const retries = opts.retries ?? core.retries;
  const key = opts.key ?? core.newKey();
  const slot = opts.key ? PREFIX + opts.key : null;
  const sha256 = await sha256Hex(file.data);

  let p = slot ? ((await storage.get(slot)) as Progress | undefined) : undefined;
  let generation = typeof p?.generation === "number" ? p.generation : 0;
  if (p && (p.size !== size || p.sha256 !== sha256)) p = undefined; // a different file, or only a restart marker
  const save = async () => {
    if (slot && p) await storage.set(slot, { ...p, parts: [...p.parts] });
  };
  // Keys of the first generation stay `<key>:create|complete` (stable for replays); a restart gets `<key>:g<n>:...`.
  const gkey = (step: string) => (generation === 0 ? `${key}:${step}` : `${key}:g${generation}:${step}`);

  for (let restarts = 0; ; restarts++) {
    try {
      if (!p) {
        const created = await core.request({
          method: "POST",
          path: "/uploads",
          body: { name: file.name, mime: file.mime, size },
          idempotencyKey: gkey("create"),
          retries,
          schema: UploadCreated,
        });
        if (created.partCount !== Math.ceil(size / created.partSize)) {
          throw new NettingError(201, "bad_response", "Netting's part count does not fit the file size.");
        }
        p = { uploadId: created.id, partSize: created.partSize, partCount: created.partCount, size, sha256, parts: [], done: false, generation };
        await save();
      }
      const progress = p;
      const report = () => opts.onProgress?.({ confirmed: progress.parts.length, total: progress.partCount });
      if (!progress.done) {
        report();
        for (let n = 1; n <= progress.partCount; n++) {
          if (progress.parts.includes(n)) continue;
          const bytes = file.data.subarray((n - 1) * progress.partSize, Math.min(size, n * progress.partSize));
          await core.request({
            method: "PUT",
            path: `/uploads/${encodeURIComponent(progress.uploadId)}/parts/${n}`,
            body: bytes,
            headers: { "content-type": "application/octet-stream" },
            retries,
            schema: UploadPart,
          });
          progress.parts.push(n);
          progress.parts.sort((a, b) => a - b);
          await save();
          report();
        }
        const done = await core.request({
          method: "POST",
          path: `/uploads/${encodeURIComponent(progress.uploadId)}/complete`,
          body: { sha256 },
          idempotencyKey: gkey("complete"),
          retries,
          schema: UploadDone,
        });
        if (done.sha256 !== sha256) throw new NettingError(422, "checksum_mismatch", "The server's checksum did not match.");
        progress.done = true;
        await save();
      }
      return { uploadId: progress.uploadId, sha256, size };
    } catch (e) {
      if (!isLost(e) || !p) throw e;
      if (restarts >= MAX_UPLOAD_RESTARTS) throw new NettingError(0, "upload_lost", "Netting lost the upload again; try later.");
      // Drop the saved progress and start over from part 1 with a new upload id.
      generation += 1;
      p = undefined;
      if (slot) await storage.set(slot, { generation });
    }
  }
}

/** Forget the saved progress of a keyed upload (the outbox calls it once the item is confirmed). */
export const forgetUpload = (storage: Storage, key: string) => storage.delete(PREFIX + key);
