// @hoard/netting-client — Hoard's connection to Netting core (SPEC "Connection model" 2 and 5). No DOM: fetch,
// storage and the clock are passed in. See app/TEST-CONTRACT.md "H2 test contract" for the rules it keeps.
import { TranscribeAccepted, TranscribeJob } from "@hoard/netting-api";
import type { Client } from "./client";
import type { OutboxItem } from "./outbox";
import { runUpload, type UploadInput, type UploadOptions, type UploadResult } from "./upload";

export { createClient, type Client, type ClientOptions } from "./client";
export { backoffDelay, systemClock, BACKOFF_BASE_MS, BACKOFF_CAP_MS, type Clock } from "./backoff";
export { Cache, DEFAULT_MAX_BODY_BYTES, type Cached, type CacheEntry } from "./cache";
export { NettingError, isAuthError, isTransient, type ErrorCode } from "./errors";
export { createSseParser, type Events, type StreamState, type SubscribeOptions } from "./events";
export {
  Outbox, conflictCopyName, createConflictCopy, transcribeKey, uploadPath,
  type FlushResult, type MdSavePayload, type NotePayload, type OutboxItem, type OutboxKind, type OutboxPayload, type OutboxSettled, type Settled, type TranscribePayload,
} from "./outbox";
export { createMemoryStorage, type MemoryStorage, type Storage } from "./storage";
export { forgetUpload, MAX_UPLOAD_RESTARTS, PART_SIZE, sha256Hex, type UploadInput, type UploadOptions, type UploadResult } from "./upload";
export type { FetchLike, RequestOptions, Signal } from "./core";

/** Upload a file in resumable 5 MB parts; see upload.ts. With `key`, call forgetUpload(client.storage, key) once done. */
export function uploadFile(client: Client, file: UploadInput, opts?: UploadOptions): Promise<UploadResult> {
  return runUpload({ core: client.core, storage: client.storage }, file, opts);
}

/** H11 (Draft): queue `POST /transcribe { path }` in the outbox (kind `transcribe`, replayed with its idempotency key;
 *  offline it waits). With `now: true` it is sent at once instead (no outbox; the key still makes a retry safe). */
export function transcribe(client: Client, path: string, opts: { language?: string; idempotencyKey?: string; now: true }): Promise<{ jobId: string }>;
export function transcribe(client: Client, path: string, opts?: { language?: string; idempotencyKey?: string; now?: false }): Promise<OutboxItem>;
export function transcribe(client: Client, path: string, opts: { language?: string; idempotencyKey?: string; now?: boolean } = {}): Promise<unknown> {
  const body = { path, ...(opts.language ? { language: opts.language } : {}) };
  if (opts.now) return client.request({ method: "POST", path: "/transcribe", body, idempotencyKey: opts.idempotencyKey, schema: TranscribeAccepted });
  return client.outbox.enqueue("transcribe", body, opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : {});
}

/** H11 (Draft): GET /jobs/{jobId}, a transcription job's state (the fallback when `transcript.done` was missed). */
export const job = (client: Client, id: string) => client.request({ path: `/jobs/${encodeURIComponent(id)}`, schema: TranscribeJob });
