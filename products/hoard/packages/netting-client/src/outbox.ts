// The outbox (SPEC Connection model 5): Frag notes, uploads, Markdown saves, clips and the device rename (H3, A), each with an idempotency key,
// persisted before enqueue resolves, sent in enqueue order, removed only after the server answers 2xx.
// flush() is one in-order pass that stops at the first transient failure; start() is the replay loop with backoff.
// Review r1 (Planner): an item the server refuses for good (a 4xx other than 401/403/408/425/429) is marked
// `rejected` (kept in storage with its code, counted in `rejectedCount`, skipped so the queue moves on); a 412 is
// rejected with `conflict: true`, except an md-save that knows its folder and name (H8): its 412 becomes the conflict
// copy `<base> (phone conflict).md` next to the file (POST /jolt/files, key `<key>:conflict`), nothing overwritten,
// and the item is done. Every answer is zod-checked: a 2xx without the expected shape counts as a transient failure
// and is retried.
import { Clip, Device, FileEntry, FileSaved, FragItem, Page, TranscribeAccepted } from "@hoard/netting-api";
import { backoffDelay } from "./backoff";
import type { Core } from "./core";
import { isAuthError, NettingError, RETRY_STATUS } from "./errors";
import type { Storage } from "./storage";
import { forgetUpload, runUpload, type UploadInput } from "./upload";

export type OutboxKind = "note" | "upload" | "md-save" | "clip" | "rename" | "transcribe";
/** H6: `photos` are uploaded first (keys `<item key>:p<n>`, resumable), then the note is posted with their ids.
 *  H11: `transcribe` lists the indexes in `photos` of audio clips; once the note is stored, one `transcribe` item per
 *  clip is queued (key `<note key>:t<n>`, path `/Frag/uploads/<uploadId>/<name>`), so transcription runs only after
 *  the note, once, also after a reconnect. */
export type NotePayload = { sessionId: string; body: string; uploadIds?: string[]; photos?: UploadInput[]; transcribe?: number[] };
/** H11: POST /transcribe { path } (Draft); replayed with its idempotency key, so Netting starts one job. */
export type TranscribePayload = { path: string; language?: string };
export type ClipPayload = { type: "text"; body: string };
/** `folder` and `name` (H8) let a 412 become the conflict copy; without them a 412 is rejected with `conflict: true`. */
export type MdSavePayload = { fileId: string; body: string; etag: string; folder?: string; name?: string };
/** PATCH /me { name } (Draft, ISSUES 14). */
export type RenamePayload = { name: string };
export type UploadPayload = { name: string; mime: string; data: Uint8Array; folder?: string };
export type OutboxPayload = NotePayload | ClipPayload | MdSavePayload | UploadPayload | RenamePayload | TranscribePayload;

export type OutboxItem = {
  id: string;
  idempotencyKey: string;
  kind: OutboxKind;
  payload: OutboxPayload;
  attempts: number;
  state: "pending" | "sending" | "rejected";
  createdAt: number;
  /** Set when rejected: the server's error code, and whether it was a stale-version conflict (412). */
  rejected?: { status: number; code: string; conflict: boolean };
};
/** What happened to an item that left the queue (or was rejected): `result` is the server's answer (FileSaved for an
 *  md-save, the conflict copy's FileEntry for `conflict`). */
/** H6 + H8: how an item ended, once: sent (with the server's parsed answer, e.g. the FragItem of a note, FileSaved of
 *  an md-save) or turned into the conflict copy (H8, `result` = the copy's FileEntry), or rejected for good. */
export type Settled =
  | { item: OutboxItem; ok: true; outcome: "sent" | "conflict"; result: unknown }
  | { item: OutboxItem; ok: false; outcome: "rejected"; rejected: NonNullable<OutboxItem["rejected"]>; result?: undefined };
export type OutboxSettled = Settled;
export type FlushResult = { sent: number; remaining: number; blocked: null | "network" | "auth" };

const PREFIX = "outbox/";

/** The name of a phone conflict copy (SPEC "Offline" conflicts): "notes.md" -> "notes (phone conflict).md". An
 *  existing suffix is not repeated, and a name already in `taken` (any case) moves on to "(phone conflict 2).md",
 *  "(phone conflict 3).md" ... (H8 r1, A). */
export function conflictCopyName(name: string, taken: Iterable<string> = []): string {
  const base = name.replace(/\.(md|markdown)$/i, "").replace(/ \(phone conflict(?: \d+)?\)$/i, "");
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  for (let n = 1; ; n++) {
    const candidate = `${base} (phone conflict${n === 1 ? "" : ` ${n}`}).md`;
    if (!used.has(candidate.toLowerCase()) || n > 999) return candidate;
  }
}

/** Make the conflict copy of `name` in `folder` with the phone's text: the folder is listed first so the copy gets a
 *  free "(phone conflict N)" name; the POST is idempotent (`key`), so a retry after a lost answer is the same copy. */
export async function createConflictCopy(core: Core, o: { folder: string; name: string; body: string; key: string }): Promise<FileEntry> {
  const q = new URLSearchParams({ path: o.folder, limit: "200" });
  const listed = await core.request({ path: `/jolt/shared?${q.toString()}`, schema: Page(FileEntry), retries: 0 });
  return core.request({
    method: "POST",
    path: "/jolt/files",
    body: { folder: o.folder, name: conflictCopyName(o.name, listed.items.map((f) => f.name)), body: o.body },
    idempotencyKey: o.key,
    retries: 0,
    schema: FileEntry,
  });
}
const copyTarget = (p: MdSavePayload) => typeof p.folder === "string" && !!p.folder && typeof p.name === "string" && !!p.name;
const pad = (n: number) => String(n).padStart(12, "0");
type Record_ = { seq: number; item: OutboxItem };

export class Outbox {
  private readonly core: Core;
  private readonly storage: Storage;
  private seq = 0;
  private count = 0;
  private rejectedN = 0;
  private readonly listeners = new Set<() => void>();
  private readonly settledListeners = new Set<(s: OutboxSettled) => void>();
  private inFlight: Promise<FlushResult> | null = null;
  private sending: string | null = null;
  // replay loop
  private started = false;
  private loopRun: Promise<void> | null = null;
  private generation = 0;
  private wakeStop: (() => void) | null = null;
  readonly ready: Promise<void>;

  constructor({ core, storage }: { core: Core; storage: Storage }) {
    this.core = core;
    this.storage = storage;
    this.ready = this.load().then(() => undefined);
  }

  /** Items still to send (rejected ones not included). */
  get pendingCount() {
    return this.count;
  }

  /** Items the server refused for good; kept for H8 and the UI to show or discard. */
  get rejectedCount() {
    return this.rejectedN;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Called when an item is sent, turned into a conflict copy, or rejected (H8 shows the result for the open file). */
  onSettled(fn: (s: OutboxSettled) => void): () => void {
    this.settledListeners.add(fn);
    return () => this.settledListeners.delete(fn);
  }

  private settle(s: OutboxSettled) {
    for (const fn of [...this.settledListeners]) {
      try {
        fn(s);
      } catch {
        // ignore listener errors
      }
    }
  }

  private setCount(n: number, rejected = this.rejectedN) {
    if (n === this.count && rejected === this.rejectedN) return;
    this.count = n;
    this.rejectedN = rejected;
    for (const fn of [...this.listeners]) {
      try {
        fn();
      } catch {
        // ignore listener errors
      }
    }
  }

  /** Reads the queue from storage (the source of truth: another client on the same storage may have changed it). */
  private async load(): Promise<Array<Record_ & { key: string }>> {
    const keys = await this.storage.keys(PREFIX);
    const rows: Array<Record_ & { key: string }> = [];
    for (const key of keys) {
      const r = (await this.storage.get(key)) as Record_ | undefined;
      if (r && r.item) rows.push({ ...r, key });
    }
    rows.sort((a, b) => a.seq - b.seq);
    this.seq = Math.max(this.seq, ...rows.map((r) => r.seq), 0);
    const rejected = rows.filter((r) => r.item.state === "rejected").length;
    this.setCount(rows.length - rejected, rejected);
    return rows;
  }

  async enqueue(kind: OutboxKind, payload: OutboxPayload, opts: { idempotencyKey?: string } = {}): Promise<OutboxItem> {
    await this.ready;
    const seq = ++this.seq;
    const item: OutboxItem = {
      id: this.core.newKey(),
      idempotencyKey: opts.idempotencyKey ?? this.core.newKey(),
      kind,
      payload,
      attempts: 0,
      state: "pending",
      createdAt: this.core.clock.now(),
    };
    await this.storage.set(PREFIX + pad(seq), { seq, item } satisfies Record_);
    this.setCount(this.count + 1);
    if (this.started) this.kick();
    return { ...item };
  }

  async list(): Promise<OutboxItem[]> {
    await this.ready;
    return (await this.load()).map((r) => ({
      ...r.item,
      state: r.item.state === "rejected" ? "rejected" : r.item.id === this.sending ? "sending" : "pending",
    }));
  }

  /** The md-save waiting for `fileId` (pending or being sent), if any (H8 r1: one queued save per file). */
  async queuedMdSave(fileId: string): Promise<OutboxItem | null> {
    const items = await this.list();
    return items.find((i) => i.kind === "md-save" && i.state !== "rejected" && (i.payload as MdSavePayload).fileId === fileId) ?? null;
  }

  /** Coalesce (H8 r1): give the queued md-save `id` a newer body. Same item id, idempotency key and base etag.
   *  Returns false when the item is gone, rejected or already on its way (the caller waits for it, then saves again). */
  async updateMdSave(id: string, body: string): Promise<boolean> {
    await this.ready;
    if (this.sending === id) return false;
    for (const row of await this.load()) {
      if (row.item.id !== id) continue;
      if (row.item.kind !== "md-save" || row.item.state === "rejected" || this.sending === id) return false;
      const payload = { ...(row.item.payload as MdSavePayload), body };
      await this.storage.set(row.key, { seq: row.seq, item: { ...row.item, payload } } satisfies Record_);
      return true;
    }
    return false;
  }

  /** Resolves when item `id` leaves the queue or is rejected (at once if it is not queued). */
  async settled(id: string): Promise<OutboxSettled | null> {
    let off = () => {};
    const done = new Promise<OutboxSettled>((resolve) => {
      off = this.onSettled((s) => s.item.id === id && resolve(s));
    });
    try {
      const still = (await this.list()).some((i) => i.id === id && i.state !== "rejected");
      return still ? await done : null;
    } finally {
      off();
    }
  }

  /** Remove a rejected item (the user discarded it). Pending items cannot be discarded here. */
  async discard(id: string): Promise<boolean> {
    for (const row of await this.load()) {
      if (row.item.id !== id || row.item.state !== "rejected") continue;
      await this.storage.delete(row.key);
      await forgetUploads(this.storage, row.item);
      await this.load();
      return true;
    }
    return false;
  }

  /** One in-order pass. Concurrent calls do not start a second pass: they wait for the running one. */
  flush(): Promise<FlushResult> {
    if (this.inFlight) {
      return this.inFlight.then((r) => ({ sent: 0, remaining: r.remaining, blocked: r.blocked }));
    }
    const run = this.pass().finally(() => {
      this.inFlight = null;
    });
    this.inFlight = run;
    return run;
  }

  private async pass(): Promise<FlushResult> {
    await this.ready;
    let sent = 0;
    const remaining = async () => (await this.load()).filter((r) => r.item.state !== "rejected").length;
    for (const listed of await this.load()) {
      if (listed.item.state === "rejected") continue;
      // Marked as sending before it is read again, so `updateMdSave` cannot change it after this point (H8 r1).
      this.sending = listed.item.id;
      // Another client may have sent and removed it meanwhile; a coalesced md-save has a newer body (H8 r1).
      const fresh = (await this.storage.get(listed.key)) as Record_ | undefined;
      if (fresh === undefined || !fresh.item || fresh.item.state === "rejected") {
        this.sending = null;
        continue;
      }
      const row = { ...listed, item: fresh.item };
      let result: unknown;
      let outcome: "sent" | "conflict" = "sent";
      try {
        try {
          result = await this.send(row.item);
        } catch (e) {
          // H8: a stale md-save becomes the conflict copy beside the file (the original is untouched).
          if (!isConflict(e) || row.item.kind !== "md-save" || !copyTarget(row.item.payload as MdSavePayload)) throw e;
          result = await this.conflictCopy(row.item);
          outcome = "conflict";
        }
      } catch (e) {
        this.sending = null;
        if (isAuthError(e)) return { sent, remaining: await remaining(), blocked: "auth" };
        const item = { ...row.item, attempts: row.item.attempts + 1 };
        if (isPermanent(e)) {
          const err = e as NettingError;
          const rejected = { status: err.status, code: String(err.code), conflict: err.status === 412 };
          const next: OutboxItem = { ...item, state: "rejected", rejected };
          await this.storage.set(row.key, { seq: row.seq, item: next });
          await this.load();
          this.settle({ item: { ...next }, ok: false, outcome: "rejected", rejected });
          continue;
        }
        await this.storage.set(row.key, { seq: row.seq, item });
        return { sent, remaining: await remaining(), blocked: "network" };
      }
      this.sending = null;
      // H11: the follow-up transcriptions are queued before the note leaves the queue (stable keys, so a replay after
      // a crash between the two steps starts no second job).
      if (row.item.kind === "note") await this.queueTranscriptions(row.item, result);
      await this.storage.delete(row.key);
      await forgetUploads(this.storage, row.item);
      sent++;
      this.setCount(Math.max(0, this.count - 1));
      this.settle({ item: { ...row.item }, ok: true, outcome, result });
    }
    return { sent, remaining: await remaining(), blocked: null };
  }

  private async queueTranscriptions(item: OutboxItem, result: unknown) {
    const p = item.payload as NotePayload;
    if (!p.transcribe?.length) return;
    const ids = (result as { attachments?: { id: string }[] } | null)?.attachments?.map((a) => a.id) ?? [];
    const pre = p.uploadIds?.length ?? 0;
    const queued = new Set((await this.load()).map((r) => r.item.idempotencyKey));
    for (const i of p.transcribe) {
      const photo = p.photos?.[i];
      const uploadId = ids[pre + i];
      if (!photo || !uploadId) continue;
      const key = transcribeKey(item.idempotencyKey, i);
      if (queued.has(key)) continue;
      await this.enqueue("transcribe", { path: uploadPath(uploadId, photo.name) } satisfies TranscribePayload, { idempotencyKey: key });
    }
  }

  /** POST /jolt/files { folder, name: "<base> (phone conflict).md", body } with the phone's text (idempotent: a
   *  replay after a lost answer gets the same copy, never a second one). */
  private conflictCopy(item: OutboxItem): Promise<FileEntry> {
    const p = item.payload as MdSavePayload;
    return createConflictCopy(this.core, { folder: p.folder!, name: p.name!, body: p.body, key: `${item.idempotencyKey}:conflict` });
  }

  private async send(item: OutboxItem): Promise<unknown> {
    const key = item.idempotencyKey;
    const core = this.core;
    switch (item.kind) {
      case "note": {
        const p = item.payload as NotePayload;
        const uploaded: string[] = [];
        for (const [i, photo] of (p.photos ?? []).entries()) {
          const done = await runUpload({ core, storage: this.storage }, photo, { key: photoKey(key, i), retries: 0 });
          uploaded.push(done.uploadId);
        }
        return core.request({
          method: "POST",
          path: `/frag/sessions/${encodeURIComponent(p.sessionId)}/notes`,
          body: { body: p.body, uploadIds: [...(p.uploadIds ?? []), ...uploaded] },
          idempotencyKey: key,
          retries: 0,
          schema: FragItem,
        });
      }
      case "clip": {
        const p = item.payload as ClipPayload;
        return core.request({ method: "POST", path: "/jolt/clips", body: { type: p.type, body: p.body }, idempotencyKey: key, retries: 0, schema: Clip });
      }
      case "transcribe": {
        const p = item.payload as TranscribePayload;
        return core.request({ method: "POST", path: "/transcribe", body: { path: p.path, ...(p.language ? { language: p.language } : {}) }, idempotencyKey: key, retries: 0, schema: TranscribeAccepted });
      }
      case "rename": {
        const p = item.payload as RenamePayload;
        return core.request({ method: "PATCH", path: "/me", body: { name: p.name }, idempotencyKey: key, retries: 0, schema: Device });
      }
      case "md-save": {
        const p = item.payload as MdSavePayload;
        return await core.request({
          method: "PUT",
          path: `/jolt/files/${encodeURIComponent(p.fileId)}`,
          body: p.body,
          headers: { "content-type": "text/markdown; charset=utf-8", "if-match": p.etag },
          idempotencyKey: key,
          retries: 0,
          schema: FileSaved,
        });
      }
      case "upload": {
        const p = item.payload as UploadPayload;
        const done = await runUpload({ core, storage: this.storage }, { name: p.name, mime: p.mime, data: p.data }, { key, retries: 0 });
        if (p.folder !== undefined) {
          return core.request({
            method: "POST",
            path: "/jolt/files",
            body: { folder: p.folder, name: p.name, uploadId: done.uploadId },
            idempotencyKey: `${key}:place`,
            retries: 0,
            schema: FileEntry,
          });
        }
        return done;
      }
    }
  }

  // ---- replay loop ----

  /** Flush now, then after each blocked pass wait backoffDelay(n) and flush again, until empty, stop() or auth. */
  start(): void {
    this.started = true;
    this.kick();
  }

  /** Try now (Netting answers again): ends a backoff sleep and flushes at once. */
  wake(): void {
    if (!this.started) return;
    this.stop();
    this.start();
  }

  stop(): void {
    this.started = false;
    this.generation++;
    this.wakeStop?.();
  }

  /** Resolves when the replay loop is not running. */
  idle(): Promise<void> {
    return this.loopRun ?? Promise.resolve();
  }

  private kick() {
    if (this.loopRun) {
      // A loop of an older generation is still unwinding after stop(): start the new one after it.
      if (this.loopGen !== this.generation) this.chainAfter(this.loopRun);
      return;
    }
    this.launch();
  }

  private loopGen = -1;
  private chained = false;

  private chainAfter(old: Promise<void>) {
    if (this.chained) return;
    this.chained = true;
    const next: Promise<void> = old.then(() => {
      this.chained = false;
      if (this.loopRun === next) this.loopRun = null;
      if (this.started) this.launch();
      return this.loopRun ?? undefined;
    });
    this.loopRun = next;
  }

  private launch() {
    const gen = this.generation;
    this.loopGen = gen;
    const stopped = new Promise<void>((r) => (this.wakeStop = r));
    const loop = async () => {
      let blocked = 0;
      while (this.started && gen === this.generation) {
        const r = await this.flush();
        if (!this.started || gen !== this.generation) return;
        if (r.blocked === "auth") return;
        if (r.blocked === null) {
          if (r.remaining === 0) return;
          blocked = 0;
          continue;
        }
        await Promise.race([this.core.clock.sleep(backoffDelay(blocked++, this.core.random)), stopped]);
      }
    };
    const run: Promise<void> = loop().finally(() => {
      if (this.loopRun === run) this.loopRun = null;
    });
    this.loopRun = run;
  }
}

/** H11: the path Netting core gives an uploaded file (A, TEST-CONTRACT "H11"): `/Frag/uploads/<uploadId>/<name>`. */
export const uploadPath = (uploadId: string, name: string) => `/Frag/uploads/${uploadId}/${name}`;
/** H11: the idempotency key of the transcription of a note's n-th attachment. */
export const transcribeKey = (noteKey: string, i: number) => `${noteKey}:t${i}`;
const isConflict = (e: unknown) => (e as { status?: number } | null)?.status === 412;

/** The upload key of a note's n-th photo (H6). */
const photoKey = (key: string, i: number) => `${key}:p${i}`;

/** Drop the saved upload progress of an item that is done or discarded. */
async function forgetUploads(storage: Storage, item: OutboxItem) {
  if (item.kind === "upload") await forgetUpload(storage, item.idempotencyKey);
  if (item.kind === "note") {
    const n = (item.payload as NotePayload).photos?.length ?? 0;
    for (let i = 0; i < n; i++) await forgetUpload(storage, photoKey(item.idempotencyKey, i));
  }
}

/** A 4xx the server will not change its mind about (not auth, not 408/425/429). bad_response (a 2xx with the wrong
 *  shape, e.g. a captive portal page) and network errors are transient. */
function isPermanent(e: unknown): boolean {
  const x = e as { status?: number; code?: string } | null;
  if (!x || typeof x.status !== "number" || x.code === "bad_response") return false;
  return x.status >= 400 && x.status < 500 && x.status !== 401 && x.status !== 403 && !RETRY_STATUS.has(x.status);
}
