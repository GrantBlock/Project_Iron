// SPDX-License-Identifier: AGPL-3.0-only
// Shared library adapter over the Netting contract (src/netting/contract.ts). fetch passed in; token read per call, never stored.
import type { z } from "zod";
import {
  CLIENT_HEADER,
  PC_HEADER,
  STALE_STATUS,
  changeEvent,
  conflictResponse,
  deleteResponse,
  listResponse,
  moveResponse,
  putResponse,
  readyEvent,
  trashResponse,
} from "../netting/contract";
import { dateStamp, isHiddenName, isHiddenPath, isUnsupportedName, normPath, renameTarget, trashOriginal, writable } from "./paths";
import { StoreError, type Entry, type Store, type StoreStatus, type WatchEvent, type Watcher } from "./types";
import { uploadDeadlineMs } from "../audio/model";

/** A copy with its own ArrayBuffer, which fetch accepts as a body. */
const toBody = (b: Uint8Array): ArrayBuffer => b.slice().buffer as ArrayBuffer;
const encodePath = (p: string) => p.split("/").map(encodeURIComponent).join("/");
/**
 * T8 review r1 should-fix 4: every request except the change feed gives up after 10 s, its body included, and reads as
 * offline (a half-open connection after a laptop wake or a tailnet change must not stall sync for minutes).
 */
export const REQUEST_TIMEOUT_MS = 10_000;

export function createSharedStore(deps: {
  library: { id: string; root: string };
  baseUrl: string | null;
  credentials: { get(): Promise<string | null> };
  fetch?: typeof fetch;
  now?: () => Date;
  /** T8: this PC's device name, sent on every request as X-Distill-PC (A). */
  pcName?: string;
}): Store {
  const root = deps.library.root.split("/").filter(Boolean).join("/");
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const now = deps.now ?? (() => new Date());
  const clientId = `distill-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const full = (rel: string) => (rel ? `${root}/${rel}` : root);
  /** A host path as a library-relative one, or null if it is outside the library or not a clean path (defence in depth). */
  const toRel = (hostPath: string): string | null => {
    if (hostPath === root) return "";
    if (!hostPath.startsWith(root + "/")) return null;
    try {
      return normPath(hostPath.slice(root.length + 1));
    } catch {
      return null;
    }
  };
  /**
   * A listed host path as a library-relative one (T4): like `toRel`, but a name `normPath` refuses (":" or a trailing dot
   * or space) is kept and flagged, so the sidebar can show it as unsupported. Traversal and empty parts are still dropped.
   */
  const toListed = (hostPath: string): { rel: string; unsupported: boolean } | null => {
    if (!hostPath.startsWith(root + "/")) return null;
    const parts = hostPath.slice(root.length + 1).split("/");
    if (parts.some((s) => !s || s === "." || s === ".." || s.includes("\\") || s.includes("\0"))) return null;
    return { rel: parts.join("/"), unsupported: parts.some(isUnsupportedName) };
  };
  const watchers = new Set<Watcher>();
  /** One request and the reading of its reply, aborted after REQUEST_TIMEOUT_MS: then StoreError "offline". */
  async function timed<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number = REQUEST_TIMEOUT_MS): Promise<T> {
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        ac.abort();
        reject(new StoreError("offline"));
      }, ms);
    });
    try {
      return await Promise.race([fn(ac.signal), expired]);
    } catch (e) {
      if (ac.signal.aborted) throw new StoreError("offline");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  async function call(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
    if (!deps.baseUrl) throw new StoreError("no-host");
    const token = await deps.credentials.get();
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    headers.set(CLIENT_HEADER, clientId);
    if (deps.pcName) headers.set(PC_HEADER, deps.pcName);
    let res: Response;
    try {
      res = await doFetch(deps.baseUrl + path, { ...init, headers, signal });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new StoreError("offline");
    }
    if (res.status === 401) throw new StoreError("unauthorized");
    return res;
  }
  async function parse<T extends z.ZodTypeAny>(res: Response, schema: T): Promise<z.infer<T>> {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new StoreError("invalid", "bad JSON from host");
    }
    const r = schema.safeParse(body);
    if (!r.success) throw new StoreError("invalid", "unexpected reply from host");
    return r.data;
  }
  const fail = (res: Response): never => {
    if (res.status === 404) throw new StoreError("not-found");
    if (res.status === STALE_STATUS) throw new StoreError("exists");
    if (res.status === 400) throw new StoreError("bad-path");
    throw new StoreError("invalid", `host answered ${res.status}`);
  };
  const postJson = (path: string, obj: unknown, signal: AbortSignal) =>
    call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(obj) }, signal);

  const store: Store = {
    async list(folder) {
      return timed(async (signal) => {
        const f = normPath(folder, true);
        const res = await call(`/files?scope=shared&path=${encodeURIComponent(full(f))}`, {}, signal);
        if (res.status === 404 && f === "") return [];
        if (!res.ok) fail(res);
        const { entries } = await parse(res, listResponse);
        const out: Entry[] = [];
        for (const e of entries) {
          if (isHiddenName(e.name)) continue;
          const l = toListed(e.path);
          if (!l) continue;
          out.push({ name: e.name, path: l.rel, kind: e.kind, ...(e.rev ? { rev: e.rev } : {}), ...(l.unsupported ? { unsupported: true as const } : {}) });
        }
        return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      });
    },
    async read(path) {
      return timed(async (signal) => {
        const p = normPath(path);
        const res = await call(`/files/${encodePath(full(p))}`, {}, signal);
        if (!res.ok) fail(res);
        const rev = (res.headers.get("etag") ?? "").replace(/^W\//, "").replace(/"/g, "");
        if (!rev) throw new StoreError("invalid", "no ETag from host"); // a later write would send If-Match: ""
        const pc = res.headers.get(PC_HEADER);
        return { bytes: new Uint8Array(await res.arrayBuffer()), rev, ...(pc ? { pc } : {}) };
      });
    },
    async create(path, bytes) {
      return timed(async (signal) => {
        const p = writable(path);
        const res = await call(`/files/${encodePath(full(p))}`, { method: "PUT", headers: { "If-None-Match": "*" }, body: toBody(bytes) }, signal);
        if (!res.ok) fail(res);
        return { rev: (await parse(res, putResponse)).rev };
        // T16 review r1 must-fix 2b: an audio upload gets a deadline that scales with its size; every other file keeps the 10 s (T8).
      }, /\.(m4a|webm|ogg)$/i.test(path) ? uploadDeadlineMs(bytes.length) : REQUEST_TIMEOUT_MS);
    },
    async write(path, bytes, opts) {
      return timed(async (signal) => {
        // T8: no write without a revision (If-Match), refused before any request.
        const baseRev = (opts as { baseRev?: unknown } | undefined)?.baseRev;
        if (typeof baseRev !== "string" || baseRev === "") throw new StoreError("invalid", "no revision for this write");
        const p = writable(path);
        const res = await call(`/files/${encodePath(full(p))}`, { method: "PUT", headers: { "If-Match": baseRev }, body: toBody(bytes) }, signal);
        if (res.status === STALE_STATUS) {
          const c = await parse(res, conflictResponse);
          return { ok: false, conflict: true, serverRev: c.rev, ...(c.pc ? { pc: c.pc } : {}) };
        }
        if (!res.ok) fail(res);
        return { ok: true, rev: (await parse(res, putResponse)).rev };
      });
    },
    async mkdir(path) {
      return timed(async (signal) => {
        const p = writable(path);
        const res = await postJson("/files/mkdir", { path: full(p) }, signal);
        if (!res.ok) fail(res);
      });
    },
    async move(path, to) {
      return timed(async (signal) => {
        const from = writable(path);
        const dest = writable(to);
        const res = await postJson("/files/move", { from: full(from), to: full(dest) }, signal);
        if (!res.ok) fail(res);
        const rel = toRel((await parse(res, moveResponse)).path);
        if (rel === null) throw new StoreError("invalid");
        return { path: rel };
      });
    },
    async rename(path, newName) {
      return store.move(path, renameTarget(path, newName));
    },
    async delete(path) {
      return timed(async (signal) => {
        const p = writable(path);
        const res = await call(`/files/${encodePath(full(p))}?root=${encodeURIComponent(root)}&date=${dateStamp(now())}`, { method: "DELETE" }, signal);
        if (!res.ok) fail(res);
        const rel = toRel((await parse(res, deleteResponse)).trashPath);
        if (rel === null) throw new StoreError("invalid");
        return { trashPath: rel };
      });
    },
    async restore(trashPath) {
      return timed(async (signal) => {
        const t = normPath(trashPath);
        writable(trashOriginal(t)); // checked here too, before the host is asked
        const res = await postJson("/files/restore", { root, trashPath: full(t) }, signal);
        if (!res.ok) fail(res);
        const rel = toRel((await parse(res, moveResponse)).path);
        if (rel === null) throw new StoreError("invalid");
        return { path: rel };
      });
    },
    async listTrash() {
      return timed(async (signal) => {
        const res = await call(`/trash?root=${encodeURIComponent(root)}`, {}, signal);
        if (!res.ok) fail(res);
        const { entries } = await parse(res, trashResponse);
        return entries.flatMap((e) => {
          const t = toRel(e.trashPath);
          const o = toRel(e.originalPath);
          return t !== null && o !== null ? [{ trashPath: t, originalPath: o, deletedAt: e.deletedAt }] : [];
        });
      });
    },
    async purge() {
      throw new StoreError("invalid", "purge is not available on Shared libraries yet");
    },
    async status(): Promise<StoreStatus> {
      if (!deps.baseUrl) return "no-host";
      try {
        await timed((signal) => call(`/files?scope=shared&path=${encodeURIComponent(root)}`, {}, signal));
        return "online";
      } catch (e) {
        // The host answered but refused the device token (or there is none): "sign in again", not offline (T4).
        if (e instanceof StoreError && e.code === "unauthorized") return "unauthorized";
        return "offline";
      }
    },
    watch(cb: (e: WatchEvent) => void): Watcher {
      if (!deps.baseUrl) return { ready: Promise.resolve(), close: () => undefined };
      let closed = false;
      let cursor: number | null = null;
      let ac: AbortController | null = null;
      let resolveReady: () => void = () => undefined;
      const ready = new Promise<void>((r) => (resolveReady = r));
      const handleBlock = (block: string) => {
        let ev = "message";
        let data = "";
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) ev = line.slice(6).trim();
          else if (line.startsWith("data:")) data += line.slice(5).trim();
        }
        if (!data) return;
        let obj: unknown;
        try {
          obj = JSON.parse(data);
        } catch {
          return;
        }
        if (ev === "ready") {
          const r = readyEvent.safeParse(obj);
          if (r.success && cursor === null) cursor = r.data.cursor;
          resolveReady();
          return;
        }
        const r = changeEvent.safeParse(obj);
        if (!r.success) return;
        cursor = Math.max(cursor ?? 0, r.data.cursor);
        if (r.data.client === clientId) return;
        // T16: the transcript file's own create event follows (or came first); this one only moves the cursor on.
        if (r.data.type === "transcript.done") return;
        const rel = toRel(r.data.path);
        if (!rel || isHiddenPath(rel)) return;
        cb({ type: r.data.type, path: rel, ...(r.data.rev ? { rev: r.data.rev } : {}), ...(r.data.pc ? { pc: r.data.pc } : {}) });
      };
      const loop = async () => {
        while (!closed) {
          ac = new AbortController();
          try {
            const since = cursor === null ? "" : String(cursor);
            const res = await call(`/changes?paths=${encodeURIComponent(root)}&since=${since}`, { headers: { Accept: "text/event-stream" } }, ac.signal);
            if (res.ok && res.body) {
              const reader = res.body.getReader();
              const dec = new TextDecoder();
              let buf = "";
              for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                buf += dec.decode(value, { stream: true });
                // SSE lines may end in CRLF, CR or LF; a CR at the end of a chunk waits for the next one (it may be CRLF).
                const cr = buf.endsWith("\r") ? "\r" : "";
                buf = buf.slice(0, buf.length - cr.length).replace(/\r\n?/g, "\n") + cr;
                let i: number;
                while ((i = buf.indexOf("\n\n")) >= 0) {
                  handleBlock(buf.slice(0, i));
                  buf = buf.slice(i + 2);
                }
              }
            }
          } catch {
            /* offline or aborted: retry below */
          }
          resolveReady();
          if (!closed) await new Promise((r) => setTimeout(r, 1000));
        }
      };
      void loop();
      const w: Watcher = {
        ready,
        close() {
          closed = true;
          ac?.abort();
          resolveReady();
          watchers.delete(w);
        },
      };
      watchers.add(w);
      return w;
    },
    async close() {
      for (const w of [...watchers]) w.close();
    },
  };
  return store;
}
