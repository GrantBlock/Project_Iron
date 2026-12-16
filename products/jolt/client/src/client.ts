// SPDX-License-Identifier: Apache-2.0
// `createJoltClient`: how a host app (Collide, Shatter, Frag) talks to Jolt, always through the Netting Agent on this PC
// (loopback only). Runs in Node 18+, Electron and browsers: the global `fetch` and `crypto.randomUUID`, nothing else.
import type { ZodType } from "zod";
import { JoltError, JoltProtocolError, JoltUnavailable, errorFor } from "./errors";
import {
  ItemSchema,
  JoltEventSchema,
  ListResponseSchema,
  OkSchema,
  PickResultSchema,
  PinnedClipSchema,
  RegisterResponseSchema,
  isRefusedClip,
  type Clip,
  type Item,
  type JoltEvent,
  type PickResult,
  type PickSource,
  type PinnedClip,
  type Scope,
  type SourceApp,
} from "./schemas";

export const DEFAULT_PORT = 3800;
export const DEFAULT_RETRIES = 3;
export const DEFAULT_BACKOFF_MS = 200;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

export interface JoltClientOptions {
  /** The Agent's address; only loopback hosts. Default: http://127.0.0.1:<port>. */
  baseUrl?: string;
  /** The Agent's port when no baseUrl is given (default 3800). */
  port?: number;
  /** An app token from an earlier `register`. */
  token?: string;
  /** The host app, used as `hostApp` of pick and save. `register` sets it too. */
  app?: SourceApp;
  /** Default: the global fetch. */
  fetch?: typeof fetch;
  /** Retries after a failed connection (default 3, so up to 4 attempts). An HTTP answer is never retried. */
  retries?: number;
  /** The first wait before a retry (default 200 ms), doubled on each retry. */
  backoffMs?: number;
}

export interface Grant {
  scope: Scope;
  /** Shared: a Netting path ("/Inbox"); Local: an absolute folder on this PC. */
  folder: string;
}

export interface PickArgs {
  requestId?: string;
  hostApp?: SourceApp;
  purpose: string;
  accept: string[];
  sources: PickSource[];
  sessionRef?: string;
  /** Where Jolt's request tab opens: a Shared path (`/Snips`) or a This PC folder (`pc-1:/Documents`). Absent: the Shared root. */
  start?: string;
  /** Several files may be chosen (every one must be accepted). Default false. */
  multiple?: boolean;
}

export interface SaveArgs {
  requestId?: string;
  hostApp?: SourceApp;
  purpose: string;
  saveAs: { name: string; mime: string };
  accept?: string[];
  sources?: PickSource[];
  sessionRef?: string;
  /** Where Jolt's save tab opens: a Shared path (`/Snips`) or a This PC folder (`pc-1:/Documents`). Absent: Shared `/Inbox`. */
  start?: string;
}

export interface PutArgs {
  blob: Uint8Array | string;
  name: string;
  scope: Scope;
  folder?: string;
  sessionRef?: string;
}

export interface ListQuery {
  sourceApp?: SourceApp;
  sessionRef?: string;
  scope?: Scope;
  type?: "item" | "clip" | "pinned";
  limit?: number;
}

export interface SubscribeFilters {
  /** Event-type prefixes, e.g. ["clip.", "item."]; none: every type. */
  types?: string[];
  /** Narrows clip.captured to clips of this app. */
  sourceApp?: SourceApp;
}

export interface SubscribeOptions {
  onOpen?: () => void;
  onError?: (e: unknown) => void;
}

export interface JoltClient {
  readonly token: string | undefined;
  readonly app: SourceApp | undefined;
  register(appName: SourceApp, opts?: { grants?: Grant[] }): Promise<{ app: SourceApp; token: string }>;
  pick(req: PickArgs): Promise<PickResult>;
  /** `content` is required; a call without it rejects with JoltError and sends nothing. */
  save(req: SaveArgs, content?: Uint8Array | string): Promise<PickResult>;
  put(args: PutArgs): Promise<Item>;
  list(query: ListQuery): Promise<(Item | PinnedClip | Clip)[]>;
  subscribe(filters: SubscribeFilters, onEvent: (e: JoltEvent) => void, opts?: SubscribeOptions): () => void;
  pin(clipId: string, opts?: { label?: string; sessionRef?: string }): Promise<PinnedClip>;
  unpin(pinnedId: string): Promise<void>;
  open(args: { itemId: string }): Promise<void>;
}

/** The Agent address: `baseUrl`, else 127.0.0.1:<port>, else 127.0.0.1:3800. Throws for anything but a loopback host. */
export function agentBase(opts: Pick<JoltClientOptions, "baseUrl" | "port">): string {
  const raw = opts.baseUrl ?? `http://127.0.0.1:${opts.port ?? DEFAULT_PORT}`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new JoltError(`${raw} is not an address.`, "bad_address");
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !LOOPBACK.has(url.hostname) || url.username || url.password) {
    throw new JoltError(`The Netting Agent is only reached on this PC (127.0.0.1, localhost or [::1]), not ${url.host}.`, "bad_address");
  }
  return `${url.protocol}//${url.host}`;
}

/** Standard base64 of bytes, or of a string's UTF-8 bytes (no Buffer: it runs in browsers too). */
export function toBase64(content: Uint8Array | string): string {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createJoltClient(opts: JoltClientOptions = {}): JoltClient {
  const base = agentBase(opts);
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const retries = Math.max(0, opts.retries ?? DEFAULT_RETRIES);
  const backoffMs = Math.max(0, opts.backoffMs ?? DEFAULT_BACKOFF_MS);
  let token = opts.token;
  let app = opts.app;

  const headers = (json: boolean): Record<string, string> => ({
    accept: "application/json",
    ...(json ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  });

  /** One fetch, retried only when it rejects (no connection). */
  const send = async (path: string, init: RequestInit): Promise<Response> => {
    let wait = backoffMs;
    for (let attempt = 0; ; attempt++) {
      try {
        // The Agent never redirects: a redirect is refused, not followed (review r1).
        return await doFetch(base + path, { redirect: "error", ...init });
      } catch (e) {
        if (init.signal?.aborted) throw e;
        if (attempt >= retries) throw new JoltUnavailable(`The Netting Agent at ${base} did not answer. Is it running?`, "agent_unreachable");
        await sleep(wait);
        wait *= 2;
      }
    }
  };

  const call = async <T>(method: "GET" | "POST", path: string, body: unknown, schema: ZodType<T>): Promise<T> => {
    const res = await send(path, { method, headers: headers(body !== undefined), ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    let json: unknown;
    let isJson = true;
    try {
      json = JSON.parse(text);
    } catch {
      isJson = false;
    }
    if (!res.ok) {
      const e = isJson ? (json as { error?: { code?: unknown; message?: unknown } } | null)?.error : undefined;
      const code = typeof e?.code === "string" ? e.code : "error";
      const message = typeof e?.message === "string" ? e.message : text || `HTTP ${res.status}`;
      throw errorFor(res.status, code, message);
    }
    if (!isJson) throw new JoltProtocolError(`The Agent's answer to ${path} is not JSON.`, "protocol", res.status);
    const r = schema.safeParse(json);
    if (!r.success) throw new JoltProtocolError(`The Agent's answer to ${path} does not fit the contract: ${r.error.issues[0]?.message ?? "invalid"}.`, "protocol", res.status);
    return r.data;
  };

  const pickResult = (r: PickResult): PickResult => {
    if (r.items?.some((e) => e.kind === "clip" && isRefusedClip(e.clip))) throw new JoltProtocolError("The answer held a masked or blocked clip; it is never handed to a host app.", "clip_refused");
    return r;
  };

  const hostOf = (req: { hostApp?: SourceApp }): SourceApp => {
    const h = req.hostApp ?? app;
    if (!h) throw new JoltError("No host app: pass hostApp, the app option, or register first.", "no_host_app");
    return h;
  };
  const newId = () => globalThis.crypto.randomUUID();

  return {
    get token() {
      return token;
    },
    get app() {
      return app;
    },
    async register(appName, o) {
      const r = await call("POST", "/v1/apps/register", o?.grants !== undefined ? { app: appName, grants: o.grants } : { app: appName }, RegisterResponseSchema);
      token = r.token;
      app = r.app;
      return { app: r.app, token: r.token };
    },
    async pick(req) {
      const hostApp = hostOf(req);
      const body = {
        requestId: req.requestId ?? newId(),
        hostApp,
        purpose: req.purpose,
        mode: "pick" as const,
        accept: req.accept,
        sources: req.sources,
        multiple: req.multiple ?? false,
        ...(req.sessionRef !== undefined ? { sessionRef: req.sessionRef } : {}),
        ...(req.start !== undefined ? { start: req.start } : {}),
      };
      return pickResult(await call("POST", "/v1/jolt/pick", body, PickResultSchema));
    },
    async save(req, content) {
      if (!req || !req.saveAs || typeof req.saveAs.name !== "string") throw new JoltError("save needs saveAs {name, mime}.", "save_as_required");
      if (content === undefined || content === null) throw new JoltError("save needs the content to save.", "content_required");
      const hostApp = hostOf(req);
      const body = {
        requestId: req.requestId ?? newId(),
        hostApp,
        purpose: req.purpose,
        mode: "save" as const,
        accept: req.accept ?? [],
        sources: req.sources ?? [],
        multiple: false,
        ...(req.sessionRef !== undefined ? { sessionRef: req.sessionRef } : {}),
        ...(req.start !== undefined ? { start: req.start } : {}),
        saveAs: { name: req.saveAs.name, mime: req.saveAs.mime, blobRef: "inline" },
        contentBase64: toBase64(content),
      };
      return pickResult(await call("POST", "/v1/jolt/save", body, PickResultSchema));
    },
    put(args) {
      const body = {
        name: args.name,
        scope: args.scope,
        ...(args.folder !== undefined ? { folder: args.folder } : {}),
        ...(args.sessionRef !== undefined ? { sessionRef: args.sessionRef } : {}),
        contentBase64: toBase64(args.blob),
      };
      return call("POST", "/v1/jolt/put", body, ItemSchema);
    },
    async list(query) {
      const q = new URLSearchParams();
      for (const k of ["sourceApp", "sessionRef", "scope", "type", "limit"] as const) {
        const v = query[k];
        if (v !== undefined) q.set(k, String(v));
      }
      const qs = q.toString();
      const r = await call("GET", `/v1/jolt/list${qs ? `?${qs}` : ""}`, undefined, ListResponseSchema);
      if (r.items.some(isRefusedClip)) throw new JoltProtocolError("The list held a masked or blocked clip; it is never handed to a host app.", "clip_refused");
      return r.items;
    },
    subscribe(filters, onEvent, o = {}) {
      return subscribeEvents({ base, doFetch, token: () => token, backoffMs, filters, onEvent, opts: o });
    },
    pin(clipId, o = {}) {
      const body = { clipId, ...(o.label !== undefined ? { label: o.label } : {}), ...(o.sessionRef !== undefined ? { sessionRef: o.sessionRef } : {}) };
      return call("POST", "/v1/jolt/pin", body, PinnedClipSchema);
    },
    async unpin(pinnedId) {
      await call("POST", "/v1/jolt/unpin", { pinnedId }, OkSchema);
    },
    async open({ itemId }) {
      await call("POST", "/v1/jolt/open", { itemId }, OkSchema);
    },
  };
}

/** The Agent's /v1/events (SSE) for a host app: zod-checked events, filtered; reconnects after a drop until unsubscribed. */
function subscribeEvents(a: {
  base: string;
  doFetch: typeof fetch;
  token: () => string | undefined;
  backoffMs: number;
  filters: SubscribeFilters;
  onEvent: (e: JoltEvent) => void;
  opts: SubscribeOptions;
}): () => void {
  let closed = false;
  let ctl: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let wait = Math.max(a.backoffMs, 50);
  const types = a.filters.types;

  const wanted = (e: JoltEvent) => {
    if (types && types.length > 0 && !types.some((t) => e.type.startsWith(t))) return false;
    if (a.filters.sourceApp && e.type === "clip.captured" && e.clip.sourceApp !== a.filters.sourceApp) return false;
    return true;
  };
  const deliver = (frame: string) => {
    const line = frame.split("\n").find((l) => l.startsWith("data:"));
    if (!line) return;
    let data: unknown;
    try {
      data = JSON.parse(line.slice(5).trim());
    } catch {
      return;
    }
    const r = JoltEventSchema.safeParse(data);
    if (!r.success || !wanted(r.data)) return;
    try {
      a.onEvent(r.data);
    } catch {
      /* the host's own handler error never stops the stream */
    }
  };

  const run = async () => {
    if (closed) return;
    const c = new AbortController();
    ctl = c;
    try {
      const t = a.token();
      const res = await a.doFetch(`${a.base}/v1/events`, { headers: { accept: "text/event-stream", ...(t ? { authorization: `Bearer ${t}` } : {}) }, signal: c.signal });
      if (res.status === 401 || res.status === 403) {
        // Not allowed: retrying cannot help; the host hears it once and the subscription ends.
        closed = true;
        a.opts.onError?.(errorFor(res.status, res.status === 401 ? "unauthorized" : "forbidden", `The Agent's event stream answered ${res.status}.`));
        return;
      }
      if (!res.ok || !res.body) throw errorFor(res.status, "events", `The Agent's event stream answered ${res.status}.`);
      wait = Math.max(a.backoffMs, 50);
      a.opts.onOpen?.();
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (!closed) deliver(frame);
        }
      }
      if (!closed) a.opts.onError?.(new JoltUnavailable("The Agent's event stream closed.", "stream_closed"));
    } catch (e) {
      if (!closed) a.opts.onError?.(e);
    }
    if (ctl === c) ctl = null;
    if (!closed) {
      timer = setTimeout(() => {
        timer = null;
        void run();
      }, wait);
      wait = Math.min(wait * 2, 8000);
    }
  };
  void run();

  return () => {
    if (closed) return;
    closed = true;
    if (timer) clearTimeout(timer);
    timer = null;
    ctl?.abort();
    ctl = null;
  };
}
