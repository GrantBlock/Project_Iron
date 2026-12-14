// @hoard/netting-client — Hoard's connection to Netting core (SPEC "Connection model" 2 and 5). No DOM: fetch,
// storage and the clock are passed in. See app/TEST-CONTRACT.md "H2 test contract" for the rules it keeps.
import type { Client } from "./client";
import { runUpload, type UploadInput, type UploadOptions, type UploadResult } from "./upload";

export { createClient, type Client, type ClientOptions } from "./client";
export { backoffDelay, systemClock, BACKOFF_BASE_MS, BACKOFF_CAP_MS, type Clock } from "./backoff";
export { Cache, DEFAULT_MAX_BODY_BYTES, type Cached, type CacheEntry } from "./cache";
export { NettingError, isAuthError, isTransient, type ErrorCode } from "./errors";
export { createSseParser, type Events, type StreamState, type SubscribeOptions } from "./events";
export { Outbox, conflictCopyName, createConflictCopy, type FlushResult, type MdSavePayload, type NotePayload, type OutboxItem, type OutboxKind, type OutboxPayload, type OutboxSettled, type Settled } from "./outbox";
export { createMemoryStorage, type MemoryStorage, type Storage } from "./storage";
export { forgetUpload, MAX_UPLOAD_RESTARTS, PART_SIZE, sha256Hex, type UploadInput, type UploadOptions, type UploadResult } from "./upload";
export type { FetchLike, RequestOptions, Signal } from "./core";

/** Upload a file in resumable 5 MB parts; see upload.ts. With `key`, call forgetUpload(client.storage, key) once done. */
export function uploadFile(client: Client, file: UploadInput, opts?: UploadOptions): Promise<UploadResult> {
  return runUpload({ core: client.core, storage: client.storage }, file, opts);
}
