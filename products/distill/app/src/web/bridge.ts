// SPDX-License-Identifier: AGPL-3.0-only
// T13: the web build's bridge. The desktop's main-process modules (src/native/ipc.ts: the Shared store over fetch, the T8 sync layer with its
// cache and queue, the libraries, AI through the host) run in the page itself, over the small file system of memfs.ts (IndexedDB `distill`),
// and this object answers as Electron's preload does (`window.distill`), so the page uses the same checked platform (createBridgePlatform).
// The token stays in memory: it is read per request (getToken) and is never written to IndexedDB, localStorage, a URL or a log.
import type { IpcMainInvokeEvent } from "electron";
import { registerIpc } from "../native/ipc";
import type { DistillBridge } from "../platform/desktop";
import { createMemFs, type MemFs } from "./memfs";
import { librariesFromListing, type WebLibrary } from "./libraries";

export const SETTINGS_DIR = "/distill";
/** Review r1: the bridge's members, pinned (what a script on the page can reach through it); `state().web.bridge` shows the real object's keys. */
export const WEB_BRIDGE_MEMBERS: readonly string[] = Object.freeze(["ai", "info", "ink", "libraries", "store", "sync", "watch"]);
const LISTING_FILE = `${SETTINGS_DIR}/web-libraries.json`;

export interface WebBridgeDeps {
  /** The Netting API base (with /v1). */
  host: string;
  /** The device token, read at every request; never kept. */
  getToken: () => Promise<string>;
  /** Libraries the host page gave; else the folders of the host's `Shared/`. */
  libraries?: WebLibrary[];
  pcName?: string;
  version?: string;
  /** (A) how often the host is probed and the queue drained. */
  syncIntervalMs?: number;
}

export interface WebBridge {
  bridge: DistillBridge;
  /** The bridge object's own keys, sorted. */
  members: string[];
  /** T16: transcription through the host module (src/native/transcribe.ts) run in the page; checked by the caller as the desktop's are. */
  transcribe: { status(): Promise<{ host: boolean; model: string | null }>; start(req: { library: string; path: string }): Promise<{ jobId: string }>; job(id: string): Promise<{ id: string; state: "queued" | "running" | "done" | "failed"; path: string; transcriptPath?: string }> };
  /** Resolves when IndexedDB is closed. */
  close(): Promise<void>;
}

/**
 * Review r1 should-fix 5: the one fetch of the web platform. Every request carries a signal that `close()` aborts, and after close no request
 * starts (it rejects as offline would).
 */
function abortableFetch(): { fetch: typeof fetch; close(): void } {
  const ac = new AbortController();
  const f = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (ac.signal.aborted) return Promise.reject(new DOMException("Distill was closed", "AbortError"));
    const signal = init?.signal ? AbortSignal.any([init.signal, ac.signal]) : ac.signal;
    return fetch(input, { ...init, signal });
  }) as typeof fetch;
  return { fetch: f, close: () => ac.abort() };
}

type Reply = { ok: true; value: unknown } | { ok: false; error: string };
type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<Reply>;

/** The libraries: the host page's, else the host's `Shared/` folders (the last listing is kept for an offline start, A). */
async function libraryList(deps: WebBridgeDeps, mem: MemFs, doFetch: typeof fetch): Promise<{ libs: WebLibrary[]; fresh: boolean }> {
  if (deps.libraries) return { libs: deps.libraries, fresh: true };
  const fs = mem.fs;
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 10_000);
    try {
      const res = await doFetch(`${deps.host}/files?scope=shared&path=Shared`, { headers: { Authorization: `Bearer ${await deps.getToken()}` }, signal: ac.signal, redirect: "manual" });
      if (!res.ok) throw new Error(`listing ${res.status}`);
      const body = (await res.json()) as { entries?: { name?: unknown; kind?: unknown }[] };
      const entries = (body.entries ?? []).filter((e): e is { name: string; kind: "file" | "dir" } => typeof e.name === "string" && (e.kind === "file" || e.kind === "dir"));
      const libs = librariesFromListing(entries);
      fs.mkdirSync(SETTINGS_DIR, { recursive: true });
      fs.writeFileSync(LISTING_FILE, JSON.stringify(libs));
      return { libs, fresh: true };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    try {
      const kept = JSON.parse(fs.readFileSync(LISTING_FILE, "utf8") as unknown as string) as WebLibrary[];
      return { libs: Array.isArray(kept) ? kept : [], fresh: false };
    } catch {
      return { libs: [], fresh: false };
    }
  }
}

export async function createWebBridge(deps: WebBridgeDeps): Promise<WebBridge> {
  const mem = await createMemFs();
  const fs = mem.fs;
  const net = abortableFetch();
  const writeLibraries = (libs: WebLibrary[]) => {
    fs.mkdirSync(SETTINGS_DIR, { recursive: true });
    fs.writeFileSync(`${SETTINGS_DIR}/libraries.json`, JSON.stringify({ version: 1, libraries: libs.map((l) => ({ id: l.id, name: l.name, root: l.root, scope: "shared", isObsidianVault: false })) }));
  };
  let listing = await libraryList(deps, mem, net.fetch);
  writeLibraries(listing.libs);
  // A listing that did not come from the host (offline, or a token the host refused) is asked again, at most every 3 s, when the page asks
  // for the libraries (a new token or the host coming back shows the libraries without a reload).
  let lastTry = Date.now();
  const relist = async () => {
    if (listing.fresh || destroyed || Date.now() - lastTry < 3000) return;
    lastTry = Date.now();
    const next = await libraryList(deps, mem, net.fetch);
    if (destroyed) return;
    if (next.fresh) {
      listing = next;
      writeLibraries(next.libs);
    }
  };

  const handlers = new Map<string, Handler>();
  const listeners = new Map<string, Set<(...a: unknown[]) => void>>();
  let destroyed = false;
  const destroyFns: (() => void)[] = [];
  const sender = {
    id: 1,
    isDestroyed: () => destroyed,
    send: (channel: string, ...args: unknown[]) => {
      for (const fn of listeners.get(channel) ?? []) fn(...args);
    },
    once: (ev: string, fn: () => void) => {
      if (ev === "destroyed") destroyFns.push(fn);
    },
  };
  const event = { sender, senderFrame: { url: "distill-web://app/" } } as unknown as IpcMainInvokeEvent;
  // The AI module reads `token` synchronously as it builds a request, so the last token asked for is held here, in memory only (never stored),
  // and cleared on close (review r1 should-fix 6). The Shared stores ask getToken at every request.
  let current = "";
  const netting = {
    url: deps.host,
    get token() {
      return current;
    },
    getToken: async () => (current = await deps.getToken()),
  };
  const ipc = registerIpc({
    ipcMain: { handle: (channel: string, fn: Handler) => void handlers.set(channel, fn) } as never,
    fs,
    settingsDir: SETTINGS_DIR,
    version: deps.version ?? "0.1.0",
    isAppUrl: (u) => u === "distill-web://app/",
    netting,
    agent: null,
    claude: null,
    credentials: null,
    pcName: deps.pcName ?? "web",
    syncIntervalMs: deps.syncIntervalMs ?? 2000,
    fetch: net.fetch,
  });

  const call = async (channel: string, ...args: unknown[]): Promise<unknown> => {
    if (destroyed) throw new Error("Distill was closed");
    const h = handlers.get(channel);
    if (!h) throw new Error(`invalid: ${channel} is not available on the web`);
    // The AI module reads the token synchronously: fetch a fresh one first.
    if (channel.startsWith("distill:ai:")) await netting.getToken();
    const reply = await h(event, ...args);
    if (!reply || reply.ok !== true) throw new Error(reply && typeof reply.error === "string" ? reply.error : "Distill did not answer");
    return reply.value;
  };
  const on = (channel: string, fn: (...a: unknown[]) => void) => {
    let set = listeners.get(channel);
    if (!set) listeners.set(channel, (set = new Set()));
    set.add(fn);
  };
  const subs = new Map<string, (e: { type: string; path: string }) => void>();
  const syncSubs = new Map<string, (s: unknown) => void>();
  let nextSub = 0;
  on("distill:watch-event", (id, e) => {
    const cb = subs.get(id as string);
    const x = e as { type?: unknown; path?: unknown } | null;
    if (cb && x && typeof x.type === "string" && typeof x.path === "string") cb({ type: x.type, path: x.path });
  });
  on("distill:sync-event", (id, s) => syncSubs.get(id as string)?.(s));

  const bridge = {
    info: () => call("distill:info"),
    libraries: async () => {
      await relist();
      return call("distill:libraries");
    },
    store: {
      list: (l: string, f: string) => call("distill:store:list", l, f),
      read: (l: string, p: string) => call("distill:store:read", l, p),
      create: (l: string, p: string, b: Uint8Array, o?: { origin?: "ai" }) => (o && o.origin !== undefined ? call("distill:store:create", l, p, b, { origin: o.origin }) : call("distill:store:create", l, p, b)),
      write: (l: string, p: string, b: Uint8Array, o: { baseRev: string; origin?: "ai" }) =>
        call("distill:store:write", l, p, b, o && o.origin !== undefined ? { baseRev: o.baseRev, origin: o.origin } : { baseRev: o && o.baseRev }),
      rename: (l: string, p: string, n: string) => call("distill:store:rename", l, p, n),
      mkdir: (l: string, p: string) => call("distill:store:mkdir", l, p),
      move: (l: string, p: string, to: string) => call("distill:store:move", l, p, to),
      delete: (l: string, p: string) => call("distill:store:delete", l, p),
      restore: (l: string, t: string) => call("distill:store:restore", l, t),
      listTrash: (l: string) => call("distill:store:listTrash", l),
      purge: (l: string, t: string) => call("distill:store:purge", l, t),
      transfer: (a: string, p: string, b: string, q: string) => call("distill:store:transfer", a, p, b, q),
      add: () => Promise.reject(new Error("not available on web")),
      remove: () => Promise.reject(new Error("not available on web")),
      pick: () => Promise.reject(new Error("not available on web")),
    },
    watch: (library: string, cb: (e: { type: string; path: string }) => void, onError?: (m: string) => void) => {
      const id = `w${++nextSub}`;
      subs.set(id, cb);
      call("distill:watch", library, id).catch((e: unknown) => {
        if (subs.delete(id) && onError) onError(e instanceof Error ? e.message : String(e));
      });
      return () => {
        if (!subs.delete(id)) return;
        call("distill:unwatch", id).catch(() => undefined);
      };
    },
    sync: {
      state: () => call("distill:sync:state"),
      onChange: (cb: (s: unknown) => void) => {
        const id = `s${++nextSub}`;
        syncSubs.set(id, cb);
        call("distill:sync:subscribe", id).catch(() => syncSubs.delete(id));
        return () => {
          if (!syncSubs.delete(id)) return;
          call("distill:sync:unsubscribe", id).catch(() => undefined);
        };
      },
      conflict: (l: string, p: string) => call("distill:sync:conflict", l, p),
      resolve: (l: string, p: string, r: unknown) => call("distill:sync:resolve", l, p, r),
    },
    ink: { version: 1 },
    ai: {
      status: () => call("distill:ai:status"),
      run: (req: unknown) => call("distill:ai:run", req),
    },
  };

  return {
    bridge: bridge as unknown as DistillBridge,
    members: Object.keys(bridge).sort(),
    transcribe: {
      status: async () => {
        try {
          const r = (await call("distill:transcribe:status")) as { host?: unknown; model?: unknown };
          return { host: r.host === true, model: typeof r.model === "string" ? r.model : null };
        } catch {
          return { host: false, model: null };
        }
      },
      start: async (req) => (await call("distill:transcribe:start", { library: req.library, path: req.path })) as { jobId: string },
      job: async (id) => (await call("distill:transcribe:job", id)) as { id: string; state: "queued" | "running" | "done" | "failed"; path: string; transcriptPath?: string },
    },
    async close() {
      if (destroyed) return;
      destroyed = true;
      net.close();
      current = "";
      for (const fn of destroyFns) fn();
      subs.clear();
      syncSubs.clear();
      ipc.closeAll();
      await mem.close();
    },
  };
}
