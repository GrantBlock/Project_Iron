// Resumable uploads: POST /uploads -> PUT /uploads/{id}/parts/{n} (5 MB parts, n from 1) -> POST /uploads/{id}/complete
// with the SHA-256 the client computes (Web Crypto). With a `key`, the upload id and confirmed parts are saved in
// storage so a later call (or a new client on the same storage) carries on from the last confirmed part.
import { UploadCreated, UploadDone } from "@hoard/netting-api";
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
};

/** What uploadFile needs from a client. */
export type UploadHost = { core: Core; storage: Storage };

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data as unknown as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function runUpload(host: UploadHost, file: UploadInput, opts: UploadOptions = {}): Promise<UploadResult> {
  const { core, storage } = host;
  const size = file.data.byteLength;
  if (size === 0) throw new NettingError(0, "empty_file", "An empty file cannot be uploaded.");
  const retries = opts.retries ?? core.retries;
  const key = opts.key ?? core.newKey();
  const slot = opts.key ? PREFIX + opts.key : null;
  const sha256 = await sha256Hex(file.data);

  let p = slot ? ((await storage.get(slot)) as Progress | undefined) : undefined;
  if (p && (p.size !== size || p.sha256 !== sha256)) p = undefined; // a different file under the same key
  const save = async () => {
    if (slot && p) await storage.set(slot, { ...p, parts: [...p.parts] });
  };

  if (!p) {
    const created = await core.request({
      method: "POST",
      path: "/uploads",
      body: { name: file.name, mime: file.mime, size },
      idempotencyKey: `${key}:create`,
      retries,
      schema: UploadCreated,
    });
    p = { uploadId: created.id, partSize: created.partSize, partCount: created.partCount, size, sha256, parts: [], done: false };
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
      idempotencyKey: `${key}:complete`,
      retries,
      schema: UploadDone,
    });
    if (done.sha256 !== sha256) throw new NettingError(422, "checksum_mismatch", "The server's checksum did not match.");
    progress.done = true;
    await save();
  }
  return { uploadId: progress.uploadId, sha256, size };
}

/** Forget the saved progress of a keyed upload (the outbox calls it once the item is confirmed). */
export const forgetUpload = (storage: Storage, key: string) => storage.delete(PREFIX + key);
