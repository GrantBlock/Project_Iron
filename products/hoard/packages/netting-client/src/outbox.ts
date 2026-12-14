// The outbox (SPEC Connection model 5): Frag notes, uploads, Markdown saves and clips, each with an idempotency key,
// persisted before enqueue resolves, sent in enqueue order, removed only after the server answers 2xx.
// flush() is one in-order pass that stops at the first failure; start() is the replay loop with backoff.
import { backoffDelay } from "./backoff";
import type { Core } from "./core";
import { isAuthError } from "./errors";
import type { Storage } from "./storage";
import { forgetUpload, runUpload } from "./upload";

export type OutboxKind = "note" | "upload" | "md-save" | "clip";
export type NotePayload = { sessionId: string; body: string; uploadIds?: string[] };
export type ClipPayload = { type: "text"; body: string };
export type MdSavePayload = { fileId: string; body: string; etag: string };
export type UploadPayload = { name: string; mime: string; data: Uint8Array; folder?: string };
export type OutboxPayload = NotePayload | ClipPayload | MdSavePayload | UploadPayload;

export type OutboxItem = {
  id: string;
  idempotencyKey: string;
  kind: OutboxKind;
  payload: OutboxPayload;
  attempts: number;
  state: "pending" | "sending";
  createdAt: number;
};
export type FlushResult = { sent: number; remaining: number; blocked: null | "network" | "auth" };

const PREFIX = "outbox/";
const pad = (n: number) => String(n).padStart(12, "0");
type Record_ = { seq: number; item: OutboxItem };

export class Outbox {
  private readonly core: Core;
  private readonly storage: Storage;
  private seq = 0;
  private count = 0;
  private readonly listeners = new Set<() => void>();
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

  get pendingCount() {
    return this.count;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private setCount(n: number) {
    if (n === this.count) return;
    this.count = n;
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
    this.setCount(rows.length);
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
    return (await this.load()).map((r) => ({ ...r.item, state: r.item.id === this.sending ? "sending" : "pending" }));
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
    for (const row of await this.load()) {
      // Another client may have sent and removed it meanwhile.
      if ((await this.storage.get(row.key)) === undefined) continue;
      this.sending = row.item.id;
      try {
        await this.send(row.item);
      } catch (e) {
        this.sending = null;
        const auth = isAuthError(e);
        if (!auth) await this.storage.set(row.key, { seq: row.seq, item: { ...row.item, attempts: row.item.attempts + 1 } });
        const remaining = (await this.load()).length;
        return { sent, remaining, blocked: auth ? "auth" : "network" };
      }
      this.sending = null;
      await this.storage.delete(row.key);
      if (row.item.kind === "upload") await forgetUpload(this.storage, row.item.idempotencyKey);
      sent++;
      this.setCount(Math.max(0, this.count - 1));
    }
    return { sent, remaining: (await this.load()).length, blocked: null };
  }

  private async send(item: OutboxItem): Promise<void> {
    const key = item.idempotencyKey;
    const core = this.core;
    switch (item.kind) {
      case "note": {
        const p = item.payload as NotePayload;
        await core.request({
          method: "POST",
          path: `/frag/sessions/${encodeURIComponent(p.sessionId)}/notes`,
          body: { body: p.body, uploadIds: p.uploadIds ?? [] },
          idempotencyKey: key,
          retries: 0,
        });
        return;
      }
      case "clip": {
        const p = item.payload as ClipPayload;
        await core.request({ method: "POST", path: "/jolt/clips", body: { type: p.type, body: p.body }, idempotencyKey: key, retries: 0 });
        return;
      }
      case "md-save": {
        const p = item.payload as MdSavePayload;
        await core.request({
          method: "PUT",
          path: `/jolt/files/${encodeURIComponent(p.fileId)}`,
          body: p.body,
          headers: { "content-type": "text/markdown; charset=utf-8", "if-match": p.etag },
          idempotencyKey: key,
          retries: 0,
        });
        return;
      }
      case "upload": {
        const p = item.payload as UploadPayload;
        const done = await runUpload({ core, storage: this.storage }, { name: p.name, mime: p.mime, data: p.data }, { key, retries: 0 });
        if (p.folder !== undefined) {
          await core.request({
            method: "POST",
            path: "/jolt/files",
            body: { folder: p.folder, name: p.name, uploadId: done.uploadId },
            idempotencyKey: `${key}:place`,
            retries: 0,
          });
        }
        return;
      }
    }
  }

  // ---- replay loop ----

  /** Flush now, then after each blocked pass wait backoffDelay(n) and flush again, until empty, stop() or auth. */
  start(): void {
    this.started = true;
    this.kick();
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
    if (this.loopRun) return;
    const gen = this.generation;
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
