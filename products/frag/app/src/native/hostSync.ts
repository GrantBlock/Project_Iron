// T7: Frag's Shared threads in the main process (packages/scope: hostServer, store, client, sync). By Settings mode:
//   Frag host     the host server on the Settings port (default 3700), bound to hostBindAddress(the tailnet address)
//                 (127.0.0.1 in Run 1 unless a tailnet address is known, A), serving <save location>/Frag/Shared/ (the
//                 save location is the user-data folder in Run 1, A). The access password is kept only as its hash in
//                 <user data>/access.json (as Shatter). With no password the server does not start and the status says so.
//                 This PC's own Shared threads go straight into the store.
//   Connected PC  the sync client to http://<host>:<port> from Settings; the password is kept encrypted by the OS (Electron
//                 safeStorage) in <user data>/access-key.bin, and is never stored when the OS cannot encrypt.
// Either way a saved Shared thread goes into T6's queue (packages/scope share, drained by the sync) under its unique Shared
// id (`sharedId`, review round 1 item 1), with this PC's own shot references (localShots, localImagePath) and pictures left
// out and file paths as their last part only (item 11). The read cache and the outbox are in
// <user data>/Local/sync/<mode>-<host>-<port>/ (a change of host, port or mode starts a fresh one, item 4); the Shared
// threads closed on this PC are in <user data>/Local/sync/dismissed.json and never come back as tabs (item 2). Files are
// written atomically (item 5). Everything Electron and Node is passed in.
import { share, discard as discardQueued } from "../../../../../packages/scope";
import { writeFileAtomic } from "../../../../../packages/scope/atomic";
import { createClient, HostUnreachable, ScopeHttpError, type ScopeClient } from "../../../../../packages/scope/client";
import { createHostServer, hashPassword, hostBindAddress, type HostServer } from "../../../../../packages/scope/hostServer";
import type { SharedThread } from "../../../../../packages/scope/merge";
import { createSharedStore } from "../../../../../packages/scope/store";
import { baseName, createFileSyncStore, createSync, type Sync, type SyncStatus } from "../../../../../packages/scope/sync";
import type { FragSettings } from "./settings";
import type { Thread } from "./threads";

export const ACCESS_FILE = "access.json";
export const KEY_FILE = "access-key.bin";
export const NO_HOST_PASSWORD = "No access password is set, so the Frag host is not running. Set one in Settings → This computer.";
export const NO_CONNECTED_PASSWORD = "No access password is set for the Frag host. Type the host's password in Settings → This computer.";
export const NO_HOST_ADDRESS = "No Frag host address is set. Type it in Settings → This computer.";
export const CANNOT_ENCRYPT = "This computer cannot encrypt the access password, so Frag does not store it. Sign in to the computer's keyring, then set it again.";
export const PASSWORD_RULE = "The access password must be 8 to 256 characters, using only the letters, digits, spaces and symbols of a US keyboard (no accents or emoji). Type another one.";
export const DISMISSED_FILE = "dismissed.json";
const PRINTABLE_ASCII = /^[\x20-\x7E]{8,256}$/;

type Crypto = Pick<typeof import("node:crypto"), "randomBytes" | "scryptSync" | "timingSafeEqual" | "scrypt">;

export interface HostSyncFs {
  existsSync(p: string): boolean;
  mkdirSync(p: string, options: { recursive: true }): unknown;
  writeFileSync(p: string, data: string | Uint8Array, encoding?: "utf8"): void;
  renameSync(from: string, to: string): void;
  readFileSync(p: string, encoding: "utf8"): string;
  readFileSync(p: string): Uint8Array;
  readdirSync(p: string): string[];
  rmSync(p: string, options: { force: true }): void;
}

export interface HostSyncDeps {
  settings: () => FragSettings;
  http: Pick<typeof import("node:http"), "createServer">;
  crypto: Crypto;
  fs: HostSyncFs;
  path: { join(...parts: string[]): string };
  userData: () => string;
  /** This PC's name (os.hostname()). */
  pcName: () => string;
  /** Electron safeStorage. */
  secrets: { isEncryptionAvailable(): boolean; encryptString(text: string): Uint8Array; decryptString(data: Uint8Array): string; getSelectedStorageBackend?(): string };
  fetch?: typeof fetch;
  /** This PC's tailnet address when it is known (null in Run 1, A). */
  tailnetAddress?: () => string | null;
  pollMs?: number;
}

export interface HostSync {
  /** (Re)start for the saved Settings, only when the mode, port, host or password changed (or `force`). */
  apply(force?: boolean): Promise<void>;
  stop(): Promise<void>;
  status(): SyncStatus;
  list(): Thread[];
  onChange(listener: () => void): () => void;
  /** A thread threads.save wrote: a Shared one is queued for the host, a Local or closed one leaves the queue. */
  saved(thread: Thread): void;
  /** Set the access password of the saved mode (see above); then apply() again. */
  setPassword(password: unknown): Promise<{ set: boolean }>;
  /** The host server's bound port, or null (tests). */
  port(): number | null;
}

/** The id a thread has on the host: its unique Shared id when it has one. */
export const hostId = (t: Pick<Thread, "id" | "sharedId">) => t.sharedId ?? t.id;

/** The copy that goes to the host: under its Shared id, no localShots, no localImagePath, no documentRef, never closed, and file paths
 *  (shots[].path, messages' imagePath) as their last part only. */
export function hostCopy(t: Thread): Thread {
  // T9 review round 1: the document a thread belongs to (a file name, a page address) stays on this PC.
  const { localShots: _shots, closed: _closed, sharedId: _sid, documentRef: _doc, ...rest } = t;
  void _doc;
  void _shots;
  void _closed;
  void _sid;
  return {
    ...rest,
    id: hostId(t),
    shots: (t.shots ?? []).map((x) => ({ ...x, path: baseName(x.path) })),
    messages: t.messages.map(({ localImagePath: _p, ...m }) => (void _p, m.imagePath ? { ...m, imagePath: baseName(m.imagePath) } : m)),
  };
}

/** A folder name for a mode, host and port: letters, digits, . _ - only. */
const slug = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);

/** http://<host>:<port> (an IPv6 address in brackets; a typed http:// and trailing / are dropped, A). */
export function hostBaseUrl(host: string, port: number): string {
  const h = host.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  return `http://${h.includes(":") && !h.startsWith("[") ? `[${h}]` : h}:${port}`;
}

/** A client that is never reached: the reason is the status's detail. */
const absent = (why: string): Pick<ScopeClient, "list" | "push"> => ({
  list: async () => {
    throw new HostUnreachable(why);
  },
  push: async () => {
    throw new HostUnreachable(why);
  },
});

export function createHostSync(deps: HostSyncDeps): HostSync {
  const accessFile = () => deps.path.join(deps.userData(), ACCESS_FILE);
  const keyFile = () => deps.path.join(deps.userData(), KEY_FILE);
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of [...listeners]) {
      try {
        l();
      } catch {
        /* a listener's failure is its own */
      }
    }
  };
  let sync: Sync | null = null;
  let server: HostServer | null = null;
  let boundPort: number | null = null;
  /** The host's own problem (no password, the port is taken), shown instead of "connected". */
  let hostProblem: string | null = null;
  let applying: Promise<void> = Promise.resolve();
  /** What the running server or client was started for; apply() does nothing while it is the same. */
  let startedFor: string | null = null;
  const syncRoot = () => deps.path.join(deps.userData(), "Local", "sync");
  const dismissedFile = () => deps.path.join(syncRoot(), DISMISSED_FILE);
  const readDismissed = (): Set<string> => {
    try {
      if (!deps.fs.existsSync(dismissedFile())) return new Set();
      const v = JSON.parse(deps.fs.readFileSync(dismissedFile(), "utf8")) as unknown;
      return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    } catch {
      return new Set();
    }
  };
  const dismissed = readDismissed();
  const dismiss = (id: string) => {
    if (dismissed.has(id)) return;
    dismissed.add(id);
    try {
      deps.fs.mkdirSync(syncRoot(), { recursive: true });
      writeFileAtomic(deps.fs, dismissedFile(), `${JSON.stringify([...dismissed], null, 2)}\n`);
    } catch {
      /* kept in memory this session */
    }
  };
  const canEncrypt = () => {
    try {
      if (!deps.secrets.isEncryptionAvailable()) return false;
      // Linux without a keyring: Electron "encrypts" with a fixed key (basic_text), which is no protection (item 13).
      return deps.secrets.getSelectedStorageBackend?.() !== "basic_text";
    } catch {
      return false;
    }
  };

  const accessHash = (): string | null => {
    try {
      if (!deps.fs.existsSync(accessFile())) return null;
      const v = JSON.parse(deps.fs.readFileSync(accessFile(), "utf8")) as { hash?: unknown };
      return typeof v?.hash === "string" && v.hash.startsWith("scrypt$") ? v.hash : null;
    } catch {
      return null;
    }
  };
  const connectedKey = (): string | null => {
    try {
      if (!deps.fs.existsSync(keyFile()) || !canEncrypt()) return null;
      return deps.secrets.decryptString(deps.fs.readFileSync(keyFile())) || null;
    } catch {
      return null;
    }
  };

  const stopAll = async () => {
    const old = sync;
    sync = null;
    startedFor = null;
    if (old) await old.stop();
    const s = server;
    server = null;
    boundPort = null;
    if (s) await s.close().catch(() => undefined);
  };

  const configKey = () => {
    const st = deps.settings();
    const secret = st.mode === "host" ? (accessHash() ?? "") : (connectedKey() ?? "");
    return JSON.stringify([st.mode, st.port, st.mode === "host" ? "" : st.host.trim(), secret]);
  };
  const start = async (force: boolean) => {
    const key = configKey();
    if (!force && sync && startedFor === key) return;
    await stopAll();
    const settings = deps.settings();
    let client: Pick<ScopeClient, "list" | "push">;
    hostProblem = null;
    if (settings.mode === "host") {
      const store = createSharedStore({ fs: deps.fs, path: deps.path, root: deps.userData() });
      const hash = accessHash();
      if (!hash) hostProblem = NO_HOST_PASSWORD;
      else {
        const s = createHostServer({ http: deps.http, crypto: deps.crypto, store, accessHash: hash });
        try {
          boundPort = await s.listen(settings.port, hostBindAddress(deps.tailnetAddress?.() ?? null));
          server = s;
        } catch (e) {
          await s.close().catch(() => undefined);
          const why = e && typeof e === "object" && (e as { code?: string }).code === "EADDRINUSE" ? `port ${settings.port} is already in use on this PC` : e instanceof Error ? e.message : String(e);
          hostProblem = `The Frag host could not start: ${why}. Change the port in Settings → This computer, or close the program that uses it.`;
        }
      }
      // This PC is the host: its own Shared threads go straight into the store.
      client = {
        list: async () => store.list(),
        push: async (t: unknown) => {
          let merged: SharedThread;
          try {
            merged = store.put(t as SharedThread);
          } catch (e) {
            throw new ScopeHttpError(400, e instanceof Error ? e.message : String(e));
          }
          server?.publish(merged);
          return merged;
        },
      };
    } else {
      const key = connectedKey();
      if (!settings.host.trim()) client = absent(NO_HOST_ADDRESS);
      else if (!key) client = absent(NO_CONNECTED_PASSWORD);
      else client = createClient({ baseUrl: hostBaseUrl(settings.host, settings.port), password: key, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
    }
    const s = createSync({
      client,
      store: createFileSyncStore({ fs: deps.fs, path: deps.path, dir: deps.path.join(syncRoot(), slug(`${settings.mode}-${settings.mode === "host" ? "this-pc" : settings.host.trim()}-${settings.port}`)) }),
      pcName: deps.pcName,
      ...(deps.pollMs ? { pollMs: deps.pollMs } : {}),
    });
    s.onChange(notify);
    sync = s;
    startedFor = key;
    s.start();
    notify();
  };

  const status = (): SyncStatus => {
    const st = sync?.status() ?? { state: "idle" as const, queued: 0 };
    return hostProblem ? { ...st, state: "waiting", detail: `waiting for host: ${hostProblem}` } : st;
  };

  return {
    apply(force = false) {
      const run = () => start(force);
      applying = applying.then(run, run);
      return applying;
    },
    async stop() {
      await applying.catch(() => undefined);
      await stopAll();
    },
    status,
    list: () => (sync?.threads() ?? []).filter((t) => !dismissed.has(t.id)) as unknown as Thread[],
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    saved(thread) {
      if (!thread || typeof thread.id !== "string") return;
      const id = hostId(thread);
      if (thread.scope === "shared" && !thread.closed) {
        share(hostCopy(thread), { includeShots: true });
        sync?.nudge();
        return;
      }
      // A closed Shared tab never comes back from the host as a tab (item 2).
      if (thread.closed && thread.scope === "shared") dismiss(id);
      for (const x of new Set([thread.id, id])) {
        discardQueued(x);
        sync?.discard(x);
      }
    },
    async setPassword(value) {
      if (typeof value !== "string" || (value !== "" && !PRINTABLE_ASCII.test(value))) throw new Error(PASSWORD_RULE);
      const mode = deps.settings().mode;
      deps.fs.mkdirSync(deps.userData(), { recursive: true });
      if (mode === "host") {
        if (value === "") deps.fs.rmSync(accessFile(), { force: true });
        else writeFileAtomic(deps.fs, accessFile(), `${JSON.stringify({ hash: hashPassword(value, deps.crypto) }, null, 2)}\n`);
      } else if (value === "") deps.fs.rmSync(keyFile(), { force: true });
      else {
        if (!canEncrypt()) throw new Error(CANNOT_ENCRYPT);
        writeFileAtomic(deps.fs, keyFile(), deps.secrets.encryptString(value));
      }
      await this.apply(true);
      return { set: value !== "" };
    },
    port: () => boundPort,
  };
}
